// Entity: Change Review
// Relationship: Reports missing and malformed pairs and returns neighboring evidence for changed, checked or repository-wide source files.
// Entity: CodeGraph
// Relationship: Validates adjacent header pairs and presents nearby evidence for a coding agent to review.
export function inspectHeader(text,file) {
  const pairs=[],issues=[];
  let pending='',block=false,docstring='';
  for(const [i,raw] of text.replace(/^\uFEFF/,'').split(/\r?\n/).entries()){
    const trimmed=raw.trim();
    if(!i&&trimmed.startsWith('#!'))continue;
    // Python permits a module docstring ahead of the first import.
    if(docstring){if(trimmed.includes(docstring))docstring='';continue;}
    if(/\.pyi?$/i.test(file)){
      if(/^from __future__ import [\w, ]+$/.test(trimmed))continue;
      const start=/^[rub]*("""|''')/i.exec(trimmed);
      if(start){
        if(!trimmed.slice(start[0].length).includes(start[1]))docstring=start[1];
        continue;
      }
    }
    if(/^['"]use (strict|client|server)['"];?$/.test(trimmed))continue;
    if(!block&&trimmed&&!/^(?:\/\/|#|\/\*)/.test(trimmed))break;
    if(trimmed.startsWith('/*'))block=true;
    const line=trimmed.replace(/^(?:\/\*\*?|\*|\/\/|#)\s?/,'').replace(/\s*\*\/$/,'').trim();
    const entity=/^Entity:\s*(.*)$/.exec(line);
    const relationship=/^Relationship:\s*(.*)$/.exec(line);
    if(pending){
      if(relationship?.[1]){
        if(pairs.some(p=>p.entity===pending))issues.push('Repeated Entity at line '+i);
        pairs.push({entity:pending,relationship:relationship[1],file});
      }else issues.push('Missing adjacent Relationship after line '+i);
    }else if(relationship)issues.push('Relationship without Entity at line '+(i+1));
    pending=entity?.[1]||'';
    if(entity&&!pending)issues.push('Empty Entity at line '+(i+1));
    if(trimmed.includes('*/'))block=false;
  }
  if(pending)issues.push('Missing Relationship for '+pending);
  return {pairs,issues,status:issues.length?'malformed':pairs.length?'review':'missing'};
}

export function scanCodeGraph(k,git,args={},layout){
  const changes=new Map(git.entries.map(e=>[e.path,e]));
  const scope=args.file?'file':args.scope||'changed';
  if(!['file','selected','changed','all','uncategorized'].includes(scope))throw Error('Invalid scan scope.');
  const prefix=String(args.prefix||'').replaceAll('\\','/').replace(/^\.?\//,'');
  const candidates=k.inventory.filter(e=>e.header&&e.file.startsWith(prefix));
  const selected=new Set(args.files||[]);
  const rows=candidates.filter(e=>scope==='selected'?selected.has(e.file):scope==='file'?e.file===args.file:scope==='changed'?changes.has(e.file):scope==='uncategorized'?e.header!=='review':true);
  const offset=Math.max(0,Number(args.offset)||0),limit=Math.max(1,Math.min(100,Number(args.limit)||25));
  const page=rows.slice(offset,offset+limit);
  const neighbors=new Map(page.map(e=>[e.file,new Map()]));
  function add(file,other,via){
    const group=neighbors.get(file);
    if(!group||!other||file===other||!k.files.has(other)||group.size>=10)return;
    const record=k.files.get(other);
    if(!group.has(other))group.set(other,{file:other,via,pairs:record.relationships.slice(0,4)});
  }
  for(const test of k.tests.values())for(const f of test.linkedFiles||[]){
    add(f,test.file,'Imported by test');add(test.file,f,'Test import');
  }
  if(layout){
    const paths=new Map(layout.nodes.map(n=>[n.id,n.file_path?.replaceAll('\\','/')]));
    for(const edge of layout.edges){
      if(!['IMPORTS','CALLS','INHERITS','IMPLEMENTS','DEPENDS_ON','TESTS_FILE'].includes(edge.type))continue;
      const a=paths.get(edge.source),b=paths.get(edge.target);
      add(a,b,'Outgoing '+edge.type);add(b,a,'Incoming '+edge.type);
    }
  }
  return {scope,offset,total:rows.length,more:rows.length>offset+limit,eligible:candidates.length,
    missingPages:(k.entities||[]).filter(e=>!e.page).map(e=>e.name),
    orphanPages:[...k.docs.values()].filter(d=>d.file.startsWith('docs/entities/')&&!d.file.endsWith('/index.md')&&!(k.entities||[]).some(e=>e.page===d.file)).map(d=>d.file),
    crossover:rows.filter(e=>(k.files.get(e.file)?.relationships.length||0)>1).length,
    missing:candidates.filter(e=>e.header==='missing').length,malformed:candidates.filter(e=>e.header==='malformed').length,
    gitChanges:git.total,excludedChanges:git.excluded,structure:layout?'Loaded CodeGraph file references':'Use search_cbm and read_source for additional evidence',
    guidance:'Review current code, callers and tests. Reuse a stable feature only when the file contributes to it. Write one adjacent Entity: and Relationship: pair per responsibility before imports. Check the matching docs/entities page. Neighbors are context, never automatic membership.',
    files:page.map(e=>({file:e.file,status:e.header,git:changes.get(e.file)?.code,issues:k.files.get(e.file)?.issues,
      pairs:k.files.get(e.file)?.relationships,neighbors:[...neighbors.get(e.file).values()],
      docs:[...k.docs.values()].filter(d=>d.links?.some(l=>l.target===e.file)).map(d=>d.file).slice(0,5)}))};
}
