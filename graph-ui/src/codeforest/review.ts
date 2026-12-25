// Entity: Change Review
// Relationship: Matches proposed paths across renames and retrieves the worktree comparison against the chosen commit.
import {useEffect,useState} from 'react';
import {apiGet,enc,type GitStatus,type GitEntry,type Proposal} from './api';

export function compareFiles(plan:Proposal|null,entries:GitEntry[]){
  const names=new Map(entries.filter(e=>e.from).map(e=>[e.from!,e.path]));
  const planned=new Set(plan?.files.map(f=>names.get(f)||f));
  const changes=new Map(entries.map(e=>[e.path,e]));
  const changed=[...changes.keys()];
  const matched=changed.filter(f=>planned.has(f));
  const unexpected=plan?changed.filter(f=>!planned.has(f)):[];
  const unchanged=[...planned].filter(f=>!changes.has(f));
  return {planned,changes,changed,matched,unexpected,unchanged};
}

export function useComparison(git:GitStatus|null,baseline:string):{status?:GitStatus|null;error?:string}{
  const [snapshot,setSnapshot]=useState<{git:GitStatus;base:string;status?:GitStatus;error?:string}>();
  useEffect(()=>{
    if(!git||baseline==='HEAD'||baseline===git.head)return;
    let live=true;
    apiGet<GitStatus>('/api/codeforest/git/review?base='+enc(baseline))
      .then(status=>{if(live)setSnapshot({git,base:baseline,status});})
      .catch(e=>{if(live)setSnapshot({git,base:baseline,error:e.message});});
    return ()=>{live=false;};
  },[git,baseline]);
  if(!git||baseline==='HEAD'||baseline===git.head)return {status:git};
  return snapshot?.base===baseline&&snapshot.git===git?snapshot:{status:null};
}
