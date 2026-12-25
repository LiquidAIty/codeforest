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

export type RecordedReview={
  state?:string;outcome?:string;paths?:string[];summary?:{total:number;passed:number;failed:number;skipped:number}|null;
  cases?:Array<{file?:string;name?:string;status?:string}>;incomplete?:boolean;completedAt?:string|null;
  reason?:string;head?:string|null;branch?:string|null;recordedAfterGoalCompletion?:boolean;
};
/** Test-file states from a frozen handoff, used only where no live state supersedes them. */
export function recordedTestStatuses(verification:RecordedReview|null|undefined):Record<string,'passed'|'failed'|'incomplete'|'untested'>{
  if(!verification||verification.state!=='recorded')return {};
  const paths=Array.isArray(verification.paths)?verification.paths:[];
  const cases=Array.isArray(verification.cases)?verification.cases:[];
  const statuses:Record<string,'passed'|'failed'|'incomplete'|'untested'>={};
  for(const file of paths){
    const own=cases.filter(item=>item?.file===file);
    if(own.some(item=>item.status==='failed'))statuses[file]='failed';
    else if(verification.incomplete)statuses[file]='incomplete';
    else if(own.length&&own.every(item=>item.status==='passed'||item.status==='skipped'))statuses[file]='passed';
    else if(verification.outcome==='completed'&&Number(verification.summary?.failed)===0&&Number(verification.summary?.passed)>0)statuses[file]='passed';
    else statuses[file]='untested';
  }
  return statuses;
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
