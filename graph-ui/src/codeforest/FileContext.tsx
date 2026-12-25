// Entity: CodeGraph
// Relationship: Places Entity membership and directional code relationships before the selected file's editor and tests.
import type {EntityBundle} from './api';
import {testNodeId,type CodeForest,type GraphNode} from './graphModel';
import type {GraphRailEvent} from './useSignals';

export default function FileContext({node,graph,bundle,rail,onSelectNode,onSelectEntity}:{
  node:GraphNode;graph:CodeForest;bundle:EntityBundle;rail:GraphRailEvent[];
  onSelectNode:(id:string)=>void;onSelectEntity:(name:string)=>void;
}){
  const entities=node.entities||[];
  const relations=node.relationships||[];
  const facts=rail.flatMap(event=>event.files||[]).filter(file=>file.file===node.file);
  const imports=graph.links.filter(link=>link.kind==='import'&&(link.source===node.id||link.target===node.id));
  const exports=[...new Set(facts.flatMap(file=>file.exports.map(item=>item.name)))];
  const tests=bundle.tests.filter(test=>test.file===node.file||test.linkedFiles?.includes(node.file||''));
  const methods=[...new Set(facts.flatMap(file=>file.tests.map(test=>test.name)))];
  const nameOf=(id:string)=>graph.nodes.find(item=>item.id===id)?.name||id.replace(/^file:/,'');
  return <section className="cf-file-context" aria-label="Selected file context" data-testid="codeforest-file-context">
    <div className="cf-context-group">
      <h3>Entity / Category membership</h3>
      {entities.length?entities.map((name,index)=><div key={name} className="cf-context-row">
        <button type="button" className="cf-context-chip" onClick={()=>onSelectEntity(name)}>{name}</button>
        <span>{relations.find(item=>item.entity===name)?.relationship||relations[index]?.relationship||node.relationship||''}</span>
      </div>):<small>No authored Entity membership.</small>}
    </div>
    <div className="cf-context-group">
      <h3>Imports &amp; exports</h3>
      {imports.length?imports.map(link=>{
        const outgoing=link.source===node.id;
        const other=outgoing?link.target:link.source;
        return <button type="button" key={link.id} className="cf-context-arrow" onClick={()=>onSelectNode(other)}>
          <b>{outgoing?'imports →':'imported by ←'}</b> {nameOf(other)}
          <small>{link.evidence?.[0]||link.hover_label}</small>
        </button>;
      }):<small>No verified source import is recorded for this file yet.</small>}
      {exports.length>0&&<div className="cf-context-exports"><b>exports:</b> {exports.map(name=><code key={name}>{name}</code>)}</div>}
    </div>
    <div className="cf-context-group">
      <h3>Related tests</h3>
      {tests.length?tests.map(test=><div key={test.file} className="cf-context-test">
        <button type="button" className="cf-context-chip" onClick={()=>onSelectNode(testNodeId(test.file))}>{test.file.split('/').at(-1)}</button>
        {test.file===node.file&&methods.length>0&&<small>{methods.join(' · ')}</small>}
      </div>):<small>No test file is associated with this file yet.</small>}
    </div>
  </section>;
}
