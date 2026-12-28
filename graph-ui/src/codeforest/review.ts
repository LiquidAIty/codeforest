// Entity: Change Review
// Relationship: Summarizes reported activity and compares proposed paths with an optional Git baseline.
import {useEffect,useState} from 'react';
import {apiGet,enc,type GitStatus,type GitEntry,type Proposal} from './api';
import type {LiveWorkSnapshot} from './CliView';

/** Activity is reported evidence; a hook event does not prove a successful write. */
export function observedReview(work:LiveWorkSnapshot|null|undefined,inspected:Iterable<string>){
  const reads=new Set(inspected),edits=new Set<string>();
  for(const entry of work?.commands||[]){
    if(entry.state!=='complete')continue;
    for(const file of entry.files||[]){
      if(entry.fileEffect==='read')reads.add(file);
      if(entry.fileEffect==='edit')edits.add(file);
    }
  }
  return {reads:[...reads],edits:[...edits]};
}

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
    else if(own.some(item=>item.status==='passed'))statuses[file]='passed';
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
