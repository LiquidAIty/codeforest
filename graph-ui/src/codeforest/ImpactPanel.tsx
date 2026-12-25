// Entity: Verification Impact
// Relationship: Explains dependency paths, depth counts, affected Entities and associated test files.
import type {GraphNode} from './graphModel';
import type {Neighborhood,Bounds,pathTo} from './relationships';
import type {VerificationState} from './verification';

export default function ImpactPanel({range,byId,states,path,failures,select,depth,onTests,bounds}:{
  range:NonNullable<Neighborhood>;byId:Map<string,GraphNode>;states:Record<string,VerificationState>;
  path:ReturnType<typeof pathTo>;failures:Set<string>;select:(id:string)=>void;depth:(n:number)=>void;onTests:()=>void;bounds:Bounds
}){
  const walk=range.impact!;
  const implementations=[...range.implementations];
  const cases=[...range.tests].filter(id=>failures.has(byId.get(id)?.file||''));
  const consumers=implementations.filter(id=>!range.anchors.has(id)&&!range.direct.has(id));
  const count=(s:VerificationState)=>implementations.filter(id=>(states[id]||'untested')===s).length;
  const file=(id:string)=><button type="button" className="dg-inline-button cf-path" key={id}
    onClick={()=>select(id)}>{byId.get(id)?.file||byId.get(id)?.name}</button>;
  return <div className="cf-impact">
    <div>Impact {bounds[0]}–{bounds[1]??'All'} · {implementations.length} implementations · {range.entities.size} Entities</div>
    <div className="cf-counts">{cases.length} failing test files · {range.direct.size} directly linked · {consumers.length} possible consumers</div>
    {path.length>0&&<details open><summary>Why this file · {path.length} steps</summary>
      {file(path[0].from)}
      {path.map(s=><div key={s.to}><small title={s.evidence}>{byId.get(s.from)?.kind==='test'?'→':'←'} {s.via}</small>{file(s.to)}</div>)}
    </details>}
    <details><summary>Evidence and depths · max {walk.max}</summary>
      <div>Passing {count('passed')} · incomplete {count('incomplete')} · stale {count('stale')} · unverified {count('untested')}</div>
      <small>Potential impact follows consumers. Only failing tests are confirmed failures.</small>
      {cases.map(file)}
      <div className="cf-flags">{[...walk.levels].map(([d,n])=><button key={d} className="dg-inline-button" onClick={()=>depth(d)}>Depth {d} · {n}</button>)}</div>
      <div>{[...range.entities].sort().join(' · ')}</div>
      <details><summary>Direct associations</summary>{[...range.direct].map(file)}</details>
      <details><summary>Potential consumers</summary>{consumers.map(file)}</details>
    </details>
    <button className="dg-inline-button" onClick={onTests}>Affected tests · {range.tests.size}</button>
  </div>;
}
