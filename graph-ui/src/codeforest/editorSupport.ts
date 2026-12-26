// Entity: Source Editing
// Relationship: Loads Monaco locally and registers worktree-scoped completions, definitions and diagnostics.
// Entity: CodeGraph
// Relationship: Offers authored feature names and header templates while marking incomplete comment pairs.
import type * as Monaco from 'monaco-editor';
import type {Projection} from './repositoryGraph';
import {apiGet,apiUrl,enc,workspaceHost} from './api';
import {MONACO_SYNTAX as C} from './editorPalette';
export type Engine=typeof Monaco;
export type TextFile={file:string;content:string;revision:string;encoding:string;bom:boolean};
export type BufferState={model:Monaco.editor.ITextModel;file:TextFile;dirty:boolean};
export type Context={
  root:string;view:string;projection:Projection;open:(file:string,line?:number,end?:number)=>void;
  buffers:Map<string,BufferState>;refreshed:(newFile?:string)=>void;dirty:()=>void;
};
const base='/api/codeforest/editor';
export function readFile(file:string,signal?:AbortSignal){return apiGet<TextFile>(base+'?file='+enc(file),signal);}
export async function post<T>(view:string,data:object){
  const r=await fetch(apiUrl(base),{method:'POST',headers:{'content-type':'application/json','x-codeforest-view':view},body:JSON.stringify(data)});
  const result=await r.json();if(!r.ok)throw Error(result.error||'Editor request failed.');
  return result as T;
}
let engine:Promise<Engine>|undefined;
function asset(name:string){return new URL(base+'/'+name,workspaceHost()?.editorOrigin||window.__CODEFOREST_API_BASE__||location.origin).href;}
let previousEnvironment:typeof self.MonacoEnvironment;
const codeForestEnvironment={getWorker:(_module:string,label:string)=>{
  const name=['typescript','javascript'].includes(label)?'typescript':['json','css','html'].includes(label)?label:'editor';
  const url=asset(name+'.js');
  if(new URL(url).origin===location.origin)return new Worker(url,{type:'module'});
  const src=URL.createObjectURL(new Blob(['import '+JSON.stringify(url)],{type:'text/javascript'}));
  const worker=new Worker(src,{type:'module'});URL.revokeObjectURL(src);return worker;
}};
export function releaseHostedMonaco(){
  if(workspaceHost()&&self.MonacoEnvironment===codeForestEnvironment)self.MonacoEnvironment=previousEnvironment;
}
export async function monaco(host:HTMLElement){
  const scope=host.getRootNode() as Document|ShadowRoot;
  if(!scope.querySelector('link[data-editor-style]')){
    const link=document.createElement('link');link.rel='stylesheet';link.href=asset('main.css');link.dataset.editorStyle='';
    (scope instanceof Document?scope.head:scope).appendChild(link);
  }
  if(self.MonacoEnvironment!==codeForestEnvironment){
    if(workspaceHost())previousEnvironment=self.MonacoEnvironment;
    self.MonacoEnvironment=codeForestEnvironment;
  }
  if(!engine){
    engine=(import(/* @vite-ignore */ asset('main.js')) as Promise<Engine>).then(m=>{
      const ts=m.typescript;
      for(const d of [ts.typescriptDefaults,ts.javascriptDefaults]){
        d.setCompilerOptions({allowJs:true,allowNonTsExtensions:true,noEmit:true,target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext,
          moduleResolution:ts.ModuleResolutionKind.NodeJs,jsx:ts.JsxEmit.Preserve,esModuleInterop:true,skipLibCheck:true});
        d.setEagerModelSync(true);
      }
      m.editor.defineTheme('forest-glass',{base:'vs-dark',inherit:true,rules:[
        {token:'comment',foreground:C.comment,fontStyle:'italic'}, {token:'keyword',foreground:C.keyword}, {token:'string',foreground:C.string},
        {token:'type',foreground:C.type}, {token:'number',foreground:C.number}, {token:'variable',foreground:C.variable},
        {token:'delimiter',foreground:C.delimiter}, {token:'operator',foreground:C.operator}],
        colors:{'editor.background':'#0B0E12B8','editor.foreground':'#'+C.variable,'editorGutter.background':'#00000000',
          'editorLineNumber.foreground':'#557C67','editorLineNumber.activeForeground':'#'+C.variable,'editor.lineHighlightBackground':'#A6E6C10A',
          'editor.selectionBackground':'#A6E6C142','editor.inactiveSelectionBackground':'#A6E6C11F','editorCursor.foreground':'#'+C.variable,
          'editorWidget.background':'#07130d','editorSuggestWidget.background':'#07130d','editorIndentGuide.background1':'#254b39'}});
      return m;
    }).catch(e=>{engine=undefined;throw e;});
  }
  return engine;
}
export const language=(file:string)=>({
  ts:'typescript',tsx:'typescript',mts:'typescript',cts:'typescript',js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',
  py:'python',pyi:'python',md:'markdown',mdx:'markdown',markdown:'markdown',json:'json',jsonc:'json',css:'css',html:'html',
  php:'php',xml:'xml',sql:'sql',go:'go',rs:'rust',java:'java',sh:'shell',ps1:'powershell',yaml:'yaml',yml:'yaml',cpp:'cpp',c:'c',
} as Record<string,string>)[file.split('.').at(-1)?.toLowerCase()||'']||'plaintext';
export function resolveLink(from:string,link:string){
  if(!link||/^(?:[a-z]+:|\/\/)/i.test(link))return '';
  const stack=link.startsWith('/')?[]:from.split('/').slice(0,-1);
  try{
    for(const part of decodeURIComponent(link.split(/[?#]/)[0]).replaceAll('\\','/').split('/')){
      if(!part||part==='.')continue;
      if(part==='..'){if(!stack.length)return '';stack.pop();}else stack.push(part);
    }
  }catch{return '';}
  return stack.join('/');
}
function relative(from:string,to:string){
  const a=from.split('/').slice(0,-1),b=to.split('/');
  while(a.length&&a[0]===b[0]){a.shift();b.shift();}
  return (a.length?'../'.repeat(a.length):'./')+b.join('/');
}
type PyResult={available:boolean;error?:{message:string;line:number;column:number};
  items:Array<{name:string;type?:string;file:string;line:number;column:number;doc?:string;index?:number;parameters?:string[]}>};
export function intelligence(m:Engine,ctx:Context,b:BufferState,report:(v:string)=>void){
  const model=b.model,file=b.file.file,lang=model.getLanguageId(),p=ctx.projection;
  const all=[...p.byPath.keys()];
  const disposables:Monaco.IDisposable[]=[];
  const pathOf=(uri:Monaco.Uri)=>uri.path.split('/').slice(2).join('/');
  const uri=(name:string)=>model.uri.with({path:'/workspace/'+name});
  const resolve=(f:string)=>[f,f+'.ts',f+'.tsx',f+'.js',f+'/index.ts',f+'/index.tsx',f.replace(/\.js$/,'.ts')].find(n=>p.byPath.has(n));
  const near=new Set(p.byId.get('file:'+file)?.entities);
  for(const l of p.related.get('file:'+file)||[]){
    const other=p.byId.get(l.source==='file:'+file?l.target:l.source);
    for(const e of other?.entities||[])near.add(e);
  }
  let disposed=false;
  const ts=lang==='typescript'||lang==='javascript';
  if(ts){
    const found=new Set<string>();
    for(const match of model.getValue().matchAll(/(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["'](\.[^"']+)["']/g)){
      const name=resolve(resolveLink(file,match[1]));
      if(name&&name!==file)found.add(name);
    }
    const defaults=lang==='typescript'?m.typescript.typescriptDefaults:m.typescript.javascriptDefaults;
    void Promise.allSettled([...found].slice(0,20).map(async name=>{
      const data=await readFile(name);
      if(!disposed&&!ctx.buffers.has(name)&&data.content.length<300000)disposables.push(defaults.addExtraLib(data.content,uri(name).toString()));
    }));
    report('TypeScript service · local imports');
  }else report(lang==='python'?'Checking Jedi…':lang==='markdown'?'Markdown · repository links':lang+' · syntax');
  const python=(operation:string,pos:Monaco.IPosition={lineNumber:1,column:1})=>workspaceHost()
    ?Promise.resolve({available:false,items:[]} as PyResult)
    :post<PyResult>(ctx.view,{action:'python',operation,file,text:model.getValue(),line:pos.lineNumber,column:pos.column})
      .catch(()=>({available:false,items:[]} as PyResult));
  const locationFor=(v:PyResult['items'][number])=>({uri:uri(v.file),range:new m.Range(v.line,v.column,v.line,v.column+v.name.length)});
  if(lang==='python'){
    disposables.push(m.languages.registerHoverProvider(lang,{async provideHover(md,pos){
      if(md!==model)return;
      const n=(await python('hover',pos)).items[0];
      return n?.doc?{contents:[{value:n.doc}]}:undefined;
    }}),m.languages.registerSignatureHelpProvider(lang,{signatureHelpTriggerCharacters:['(',','],async provideSignatureHelp(md,pos){
      if(md!==model)return;
      const results=await python('signature',pos);if(!results.items.length)return;
      return {dispose(){},value:{activeSignature:0,activeParameter:results.items[0].index||0,
        signatures:results.items.map(n=>({label:n.name,parameters:(n.parameters||[]).map(label=>({label}))}))}};
    }}),m.languages.registerReferenceProvider(lang,{async provideReferences(md,pos){
      if(md!==model)return [];
      return (await python('references',pos)).items.map(locationFor);
    }}));
  }
  disposables.push(m.editor.registerEditorOpener({openCodeEditor(_source,resource,loc){
    const target=pathOf(resource);
    if(!p.byPath.has(target))return false;
    ctx.open(target,loc&&('startLineNumber' in loc?loc.startLineNumber:loc.lineNumber));return true;
  }}));
  const byName=new Map<string,Array<{file:string;line:number}>>();
  for(const [name,nodes] of p.byFile)for(const n of nodes){
    if(!n.start_line||n.label==='File'||n.label==='Module')continue;
    const list=byName.get(n.name)||[];list.push({file:name,line:n.start_line});byName.set(n.name,list);
  }
  disposables.push(m.languages.registerDefinitionProvider(lang,{async provideDefinition(md,pos){
    if(md!==model)return;
    const line=md.getLineContent(pos.lineNumber);
    const target=[...line.matchAll(/["'](\.[^"']+)["']/g)].find(x=>x.index<=pos.column&&pos.column<=x.index+x[0].length);
    if(target){const name=resolve(resolveLink(file,target[1]));if(name)return {uri:uri(name),range:new m.Range(1,1,1,1)};}
    if(ts)return;
    if(lang==='python'){const result=await python('definition',pos);if(result.items.length)return result.items.map(locationFor);}
    const candidates=byName.get(md.getWordAtPosition(pos)?.word||'');
    if(candidates?.length===1){const n=candidates[0];return {uri:uri(n.file),range:new m.Range(n.line,1,n.line,1)};}
  }}));
  const entities=new Set(p.bundle.entities.map(e=>e.name));
  for(const d of p.byPath.values())if(d.file.startsWith('docs/entities/')&&d.title&&!/\/index\.md$/i.test(d.file))entities.add(d.title);
  const provider:Monaco.languages.CompletionItemProvider={triggerCharacters:[':', ' ', '.', '/', '(', '"',"'"],
    async provideCompletionItems(md,pos){
      if(md!==model)return;
      const prefix=md.getLineContent(pos.lineNumber).slice(0,pos.column-1);
      const pair=/^\s*(?:\/\/|#|\*)\s*(Entity|Relationship):\s*(.*)$/i.exec(prefix);
      const link=/(?:\]\(|(?:from\s*|import\s*|require\s*\(\s*)['"])([^)'"]*)$/.exec(prefix);
      const word=md.getWordUntilPosition(pos);
      const start=pair?pos.column-pair[2].length:link?pos.column-link[1].length:word.startColumn;
      const range=new m.Range(pos.lineNumber,start,pos.lineNumber,pos.column);
      const suggestions:Monaco.languages.CompletionItem[]=[];
      const add=(label:string,detail:string,text=label,rank='2',kind=m.languages.CompletionItemKind.Text)=>
        suggestions.push({label,detail,insertText:text,sortText:rank+label,range,kind});
      if(pair&&pair[1].toLowerCase()==='entity'){
        for(const name of entities)add(name,near.has(name)?'Existing membership or neighbor':'Repository Entity',name,near.has(name)?'0':'1');
      }else if(pair){
        const owner=pos.lineNumber>1?md.getLineContent(pos.lineNumber-1).split('Entity:')[1]?.trim():'';
        for(const rel of p.byId.get('file:'+file)?.relationships||[])if(rel.entity===owner)add(rel.relationship,'Current authored responsibility');
        add('Describe this file','Template · explain the responsibility for '+(owner||'this Entity'),'Provides ', '1');
      }else if(link){
        for(const path of all.filter(f=>f!==file&&relative(file,f).toLowerCase().includes(link[1].toLowerCase())).slice(0,160))
          add(relative(file,path),'Repository path',relative(file,path),'1',m.languages.CompletionItemKind.File);
      }else{
        if(pos.lineNumber<100&&/^\s*(?:\/\/|#)\s*(?:e|en|ent|enti|entity)?$/i.test(prefix))
          add('Entity:','CodeGraph pair','Entity: ${1:Feature}\n'+(lang==='python'?'# ':'// ')+'Relationship: ${2:Responsibility.}','0');
        if(suggestions.length)suggestions[0].insertTextRules=m.languages.CompletionItemInsertTextRule.InsertAsSnippet;
        if(lang==='python'&&(word.word||prefix.endsWith('.')||prefix.trim()==='')){
          const result=await python('complete',pos);
          for(const v of result.items)add(v.name,'Jedi · '+v.type,v.name,'0');
        }
        if(word.word.length>=3)for(const [name,matches] of byName){
          if(suggestions.length>160)break;
      if(name.startsWith(word.word)&&matches.length===1)add(name,'Code Based Memory · '+matches[0].file,name,'8');
        }
      }
      return {suggestions};
    }};
  disposables.push(m.languages.registerCompletionItemProvider(lang,provider));
  let timer=0;
  async function validate(){
    const version=model.getVersionId(),errors:Monaco.editor.IMarkerData[]=[];
    const issue=(line:number,message:string)=>errors.push({severity:m.MarkerSeverity.Warning,message,
      startLineNumber:line,startColumn:1,endLineNumber:line,endColumn:model.getLineMaxColumn(line)});
    if(lang!=='markdown')for(let i=1;i<=Math.min(100,model.getLineCount());i++){
      const text=model.getLineContent(i);
      if(/^\s*(?:\/\/|#|\*)\s*Entity:/.test(text)){
        if(!text.split('Entity:')[1].trim()||i===model.getLineCount()||!/^\s*(?:\/\/|#|\*)\s*Relationship:\s*\S/.test(model.getLineContent(i+1)))
          issue(i,'Give the feature a name and put its Relationship on the next line.');
      }else if(/^\s*(?:\/\/|#|\*)\s*Relationship:/.test(text)&&(i===1||!model.getLineContent(i-1).includes('Entity:')))issue(i,'Missing preceding Entity.');
    }
    if(lang==='python'){
      const result=await python('syntax');
      if(disposed||version!==model.getVersionId())return;
      report(result.available?'Jedi · static Python':'Python · syntax only');
      if(result.error)issue(Math.max(1,Math.min(model.getLineCount(),result.error.line)),result.error.message);
    }
    if(!disposed)m.editor.setModelMarkers(model,'CodeGraph',errors);
  }
  const schedule=()=>{clearTimeout(timer);timer=window.setTimeout(()=>void validate(),500);};
  disposables.push(model.onDidChangeContent(schedule));schedule();
  return ()=>{disposed=true;clearTimeout(timer);for(const d of disposables)d.dispose();};
}
