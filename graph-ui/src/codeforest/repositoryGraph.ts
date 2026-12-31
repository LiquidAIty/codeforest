// Entity: CodeGraph
// Relationship: Resolves file identities and links the correct Markdown page to each feature.
// Entity: Relationship Exploration
// Relationship: Combines directional CodeGraph records into weighted file dependencies while keeping symbol ownership.
import { buildGraph, fileNodeId, entityNodeId, link, type FileType, type GraphLink } from './graphModel';
import type { EntityBundle, EntitySummary, TestEntry, GitEntry } from './api';
import type { GraphData, GraphNode as SymbolNode, GraphEdge } from '../codegraph-galaxy/types';

export type Entry={file:string;title?:string;header?:'missing'|'malformed'|'review';kind:'file'|'test'|'doc'|'wiki'|'skill'|'config';lines?:number};
export type Inventory={
  repo:string;inventory:Entry[];excluded:Record<string,number>;unresolved:number;indexAvailable?:boolean;
  bundle:EntityBundle;tests:TestEntry[];summaries:EntitySummary[];
  documents:Array<{file:string;kind?:string;title?:string;entities:string[];links:{kind:string;target:string;lines:number[]}[]}>;
};
export type NativeGraph=GraphData & {repo:string;project:string;elevationPairs?: Array<[string,string]>;
  riverEvidence?: Array<[string,string,'CALLS'|'IMPORTS']>};
type Dep=NonNullable<EntityBundle['structural']>['edges'][number];
export const normalize=(path:string)=>path.replaceAll('\\','/').replace(/^\.\//,'');
export const fileType=(entry:Entry):FileType=>{
  if(entry.kind==='test')return 'Test';
  if(entry.kind==='skill')return 'Skill';
  if(entry.kind==='wiki')return 'Wiki';
  if(entry.kind==='doc')return 'Markdown';
  if(entry.kind==='config')return 'Config';
  if(/\.css$/i.test(entry.file))return 'CSS';
  if(/\.html?$/i.test(entry.file))return 'HTML';
  if(/\.json$/i.test(entry.file))return 'JSON';
  if(/\.mdx?$/i.test(entry.file))return 'Markdown';
  if(/\.pyi?$/i.test(entry.file))return 'Python';
  if(/\.tsx$/i.test(entry.file))return 'TSX';
  if(/\.[cm]?ts$/i.test(entry.file))return 'TypeScript';
  if(/\.[cm]?jsx?$/i.test(entry.file))return 'JavaScript';
  return 'Other';
};

export function projectFiles(input:Inventory, native:NativeGraph|null, missing:GitEntry[]=[]){
  if(native&&normalize(input.repo)!==normalize(native.repo))throw Error('Repository mismatch');
  const byPath=new Map(input.inventory.map(f=>[f.file,f]));
  for(const d of input.documents){const entry=byPath.get(d.file);if(entry&&d.title)byPath.set(d.file,{...entry,title:d.title});}
  const windows=/^[a-z]:/i.test(input.repo);
  const canonical=new Map(input.inventory.map(f=>[windows?f.file.toLowerCase():f.file,f.file]));
  const resolve=(p:string)=>canonical.get(windows?normalize(p).toLowerCase():normalize(p));
  const curated=new Set([...input.bundle.code,...input.bundle.docs,...input.bundle.tests].map(f=>f.file));
  const codes=new Map(input.bundle.code.map(c=>[c.file,c]));
  const tests=new Map(input.tests.map(t=>[t.file,t]));
  const docs=new Map(input.bundle.docs.map(d=>[d.file,d]));
  for(const entry of missing)if(!byPath.has(entry.path))byPath.set(entry.path,{file:entry.path,kind:'file'});
  const graphBundle:EntityBundle={...input.bundle,code:[],tests:[],docs:[]};
  for(const entry of byPath.values()){
    const file=entry.file;
    if(entry.kind==='test')graphBundle.tests.push(tests.get(file)||{file});
    else if(['wiki','doc','skill'].includes(entry.kind))graphBundle.docs.push(docs.get(file)||{file,kind:entry.kind==='skill'?'skill':'doc',entities:[]});
    else graphBundle.code.push(codes.get(file)||{file,entities:[]});
  }

  const byNative=new Map<number,SymbolNode>();
  const owner=new Map<number,string>();
  const byFile=new Map<string,SymbolNode[]>();
  const attach=(id:number,file:string)=>{
    owner.set(id,file);
    const group=byFile.get(file)||[];
    group.push(byNative.get(id)!);byFile.set(file,group);
  };
  for(const n of native?.nodes||[]){
    byNative.set(n.id,n);
    const file=n.file_path&&resolve(n.file_path);
    if(file)attach(n.id,file);
  }
  // Only attach pathless details by one unambiguous explicit owning edge.
  const implied=new Map<number,Set<string>>();
  for(const e of native?.edges||[]){
    if(!['DEFINES','DEFINES_METHOD','HANDLES','CONTAINS_FILE'].includes(e.type))continue;
    const source=e.type==='CONTAINS_FILE'?e.target:e.source;
    const target=e.type==='CONTAINS_FILE'?e.source:e.target;
    const file=owner.get(source);
    if(file&&byNative.has(target)&&!owner.has(target)){
      const choices=implied.get(target)||new Set<string>(); choices.add(file);implied.set(target,choices);
    }
  }
  for(const [id,choices] of implied)if(choices.size===1)attach(id,[...choices][0]);
  const deps=new Map<string,Dep>();
  const edgeKeys=new Set<string>();
  const edges:GraphEdge[]=[];
  const adjacent=new Map<string,Set<string>>();
  const incoming=new Map<string,number>(),outgoing=new Map<string,number>();
  const neighbor=(a:string,b:string)=>{
    const group=adjacent.get(a)||new Set<string>();group.add(b);adjacent.set(a,group);
  };
  for(const edge of native?.edges||[]){
    const a=owner.get(edge.source),b=owner.get(edge.target);
    if(!a||!b)continue;
    const identity=[edge.source,edge.type,edge.target].join(':');
    if(edgeKeys.has(identity))continue;
    edgeKeys.add(identity);edges.push(edge);
    if(a===b)continue;
    const from=byNative.get(edge.source)!,to=byNative.get(edge.target)!;
    const consumes=edge.type==='USAGE'&&to.status==='exported';
    if(!consumes&&!['CALLS','IMPORTS','DEPENDS_ON','HTTP_CALLS','INHERITS','IMPLEMENTS','CALL_REFERENCE'].includes(edge.type))continue;
    const pair=a+'\0'+b;
    let dep=deps.get(pair);
    if(!dep){dep={source:a,target:b,kind:edge.type,calls:0,imports:0,additional:0,count:0,evidence:[]};deps.set(pair,dep);}
    const count=Math.max(1,edge.count||1);
    if(edge.type==='CALLS')dep.calls+=count;
    else if(edge.type==='IMPORTS')dep.imports+=count;
    else dep.additional=(dep.additional||0)+count;
    dep.count+=count;
    const types=dep.nativeTypes??=[];
    if(!types.includes(edge.type))types.push(edge.type);
    dep.evidence!.push(edge.type+' · '+from.name+(from.start_line?' L'+from.start_line:'')+' → '+to.name+(to.start_line?' L'+to.start_line:'')+(consumes?' · exported':''));
    neighbor(a,b);neighbor(b,a);
    incoming.set(b,(incoming.get(b)||0)+count);
    outgoing.set(a,(outgoing.get(a)||0)+count);
  }
  const max=(m:Map<string,number>)=>Math.max(1,...m.values());
  const peakIn=max(incoming),peakOut=max(outgoing),peakNeighbors=Math.max(1,...[...adjacent.values()].map(s=>s.size));
  const peakLines=Math.max(1,...[...byPath.values()].map(f=>f.lines||0));
  const norm=(v:number,peak:number)=>Math.log1p(v)/Math.log1p(peak);
  const metrics:NonNullable<NonNullable<EntityBundle['structural']>['metrics']>={};
  for(const {file,lines=0} of byPath.values()){
    const inc=incoming.get(file)||0,out=outgoing.get(file)||0,degree=adjacent.get(file)?.size||0;
    const normalized={incoming:norm(inc,peakIn),outgoing:norm(out,peakOut),centrality:norm(degree,peakNeighbors),lines:norm(lines,peakLines)};
    metrics[file]={incoming:inc,outgoing:out,uniqueNeighbours:degree,centrality:degree/peakNeighbors,lines,normalized,
      mass:.4*normalized.incoming+.25*normalized.outgoing+.25*normalized.centrality+.1*normalized.lines};
  }
  graphBundle.structural={project:native?.project||'',edges:[...deps.values()],metrics};
  const graph=buildGraph(graphBundle);
  // The Entity's Markdown page and its architectural hub occupy one position.
  const pageIds=new Map<string,string>();
  for(const entry of input.summaries)if(entry.page&&byPath.has(entry.page)){
    const alias=entityNodeId(entry.name);
    pageIds.set(alias,fileNodeId(entry.page));
  }
  const pages=new Set(pageIds.values());
  graph.nodes=graph.nodes.filter(n=>!pages.has(n.id));
  for(const n of graph.nodes)if(pageIds.has(n.id)){
    n.id=pageIds.get(n.id)!; n.file=n.id.slice('file:'.length); n.entities=[n.name];
  }
  graph.links=graph.links.filter(e=>{
    e.source=pageIds.get(e.source)||e.source;
    e.target=pageIds.get(e.target)||e.target;
    return e.source!==e.target;
  });
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  for(const [alias,id] of pageIds)byId.set(alias,byId.get(id)!);
  for(const n of graph.nodes)if(n.file){
    const entry=byPath.get(n.file)!;
    n.curated=curated.has(n.file);n.indexed=byFile.has(n.file);
    n.fileType=fileType(entry);
    if(n.kind==='file' && n.fileType!=='TypeScript')n.etype=n.fileType;
    if(n.fileType==='Wiki')n.etype='Wiki';
  }
  const dir=(p:string)=>p.slice(0,Math.max(0,p.lastIndexOf('/')));
  const readmes=new Map<string,string>();
  const references=new Set<string>();
  const pairLinks=new Map(graph.links.map(l=>[l.source+'\0'+l.target,l]));
  const related=new Map<string,GraphLink[]>();
  const relate=(l:GraphLink)=>{
    for(const id of [l.source,l.target]){const links=related.get(id)||[];links.push(l);related.set(id,links);}
  };
  for(const doc of input.documents){
    if(/(^|\/)readme(?:\.mdx?|\.rst|\.txt)?$/i.test(doc.file))readmes.set(dir(doc.file),doc.file);
    for(const ref of doc.links){
      const target=resolve(ref.target);
      if(!target||target===doc.file)continue;
      const id=doc.file+'\0'+target;
      const description=ref.kind+' reference · '+doc.file+' L'+ref.lines.join(', ');
      const existing=pairLinks.get(fileNodeId(doc.file)+'\0'+fileNodeId(target));
      if(existing){(existing.evidence??=[]).push(description);references.add(id);continue;}
      if(references.has(id)){
        graph.links.find(l=>l.kind==='reference'&&l.source===fileNodeId(doc.file)&&l.target===fileNodeId(target))?.evidence?.push(description);
        continue;
      }
      const edge=link('reference',fileNodeId(doc.file),fileNodeId(target),description);
      edge.category='Documentation';edge.evidence=[description];edge.material_color='#e5c78a';edge.spring_strength=.004+.002*Math.log1p(ref.lines.length);
      graph.links.push(edge);references.add(id);
    }
  }
  // A README explains its local directory, not every file in the repository.
  for(const f of byPath.values()){
    if(curated.has(f.file)||['doc','wiki','skill'].includes(f.kind))continue;
    let folder=dir(f.file);
    while(folder&&!readmes.has(folder))folder=dir(folder);
    const readme=folder&&readmes.get(folder);
    if(!readme||references.has(readme+'\0'+f.file))continue;
    const l=link('folder',fileNodeId(readme),fileNodeId(f.file),'Folder context · '+folder);
    l.directional_arrow_length=0;l.category='Folder context';l.material_color='#7494af';
    l.evidence=['Nearest README under '+folder+' · shared directory only'];graph.links.push(l);
  }
  for(const l of graph.links){
    l.category??=l.kind==='covers'?'Test imports':l.kind==='test'?'Test association':'Authored';
    if(l.kind==='structural'||l.kind==='import'){
      const degree=Math.max(1,adjacent.get(byId.get(l.source)?.file||'')?.size||1,adjacent.get(byId.get(l.target)?.file||'')?.size||1);
      l.spring_strength/=Math.max(1,Math.sqrt(degree/12));
    }
    relate(l);
  }
  const resolvePair=(a:string,b:string):[string,string]|undefined=>{
    const source=resolve(a), target=resolve(b);
    if (!source || !target) return;
    const from=fileNodeId(source), to=fileNodeId(target);
    if(from!==to&&byId.has(from)&&byId.has(to))return [from,to];
  };
  const elevationPairs = (native?.elevationPairs || []).flatMap(([a,b])=>{
    const pair=resolvePair(a,b);
    return pair?[pair]:[];
  });
  const riverEvidence = (native?.riverEvidence || []).flatMap(([a,b,kind]):Array<[string,string,'CALLS'|'IMPORTS']>=>{
    const pair=resolvePair(a,b);
    return pair?[[...pair,kind]]:[];
  });
  return {graph,byId,byFile,byNative,owner,edges,related,curated,bundle:graphBundle,elevationPairs,riverEvidence,
    unmatched:[...curated].filter(p=>!byFile.has(p)),byPath};
}
export type Projection=ReturnType<typeof projectFiles>;
export type Detail={id:number;file:string;node:SymbolNode};
export type Lens={details:Detail[];edges:GraphEdge[];available:number};
export function lensDetails(p:Projection, files:Set<string>, types:Set<string>, relations:Set<string>,
  density:number, target?:number):Lens {
  const details:Detail[]=[];
  let available=0;
  const ids=new Set<number>();
  for(const file of files){
    const raw=p.byFile.get(file)||[];
    let shown=0;
    for(const n of raw){
      if(n.label==='File'){ids.add(n.id);continue;}
      if(!types.has(n.label))continue;
      available++;
      if(shown++>=density&&n.id!==target)continue;
      ids.add(n.id);details.push({id:n.id,file,node:n});
    }
  }
  const edges=p.edges.filter(e=>relations.has(e.type)&&ids.has(e.source)&&ids.has(e.target));
  return {details,edges,available};
}
