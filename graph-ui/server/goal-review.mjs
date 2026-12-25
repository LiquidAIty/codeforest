// Entity: Change Review
// Relationship: Freezes a completed native Goal, its actual revisions and response into the existing review handoff store.
import {execFileSync} from 'node:child_process';
import {ReviewHandoffs} from './review-handoffs.mjs';
import {recordedTestEvidence} from './test-evidence.mjs';

const goalUuid=/^goal-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const sha=/^[a-f0-9]{40,64}$/i;

/** Goal projections wrap the snapshot (`goal.goal`) while live Goal views are flat. */
export function normalizeGoalView(value){
  if(!value||typeof value!=='object')return null;
  const base=value.goal&&typeof value.goal==='object'?value.goal:value;
  if(typeof base.id!=='string'||!Number.isSafeInteger(base.revision)||typeof base.phase!=='string')return null;
  const roundsStarted=Number(value.roundsStarted??base.roundsStarted??0);
  const createdAt=Number(value.createdAt??base.createdAt);
  const updatedAt=Number(value.updatedAt??base.updatedAt);
  const maxGoalRounds=Number(value.maxGoalRounds??base.maxGoalRounds);
  return {id:base.id,revision:base.revision,objective:typeof base.objective==='string'?base.objective:'',phase:base.phase,
    roundsStarted:Number.isFinite(roundsStarted)?roundsStarted:0,
    ...(Number.isFinite(maxGoalRounds)?{maxGoalRounds}:{}),
    ...(Number.isFinite(createdAt)?{createdAt}:{}),
    ...(Number.isFinite(updatedAt)?{updatedAt}:{}),
    ...(typeof value.activation==='string'?{activation:value.activation}:{})};
}

function git(root,args){
  try{
    return execFileSync('git',['-C',root,...args],{encoding:'utf8',timeout:8000,maxBuffer:4*1024*1024,
      windowsHide:true,stdio:['ignore','pipe','pipe']}).replace(/\r\n/g,'\n');
  }catch{return '';}
}
/** A Goal id is `goal-<uuid>`; its UUID is also the stable handoff id. */
export function goalReviewId(goal){
  const match=goalUuid.exec(String(goal?.id||''));
  if(!match)throw Error('invalid_goal_id');
  return match[1].toLowerCase();
}
function branchAt(root,head){
  const rows=git(root,['for-each-ref','--points-at',head,'--format=%(refname:short)','refs/heads']).split('\n').filter(Boolean);
  if(!rows.length)return null;
  const current=git(root,['branch','--show-current']).trim();
  return rows.includes(current)?current:rows[0];
}
/** The commit currently checked out, captured synchronously at the event boundary. */
export function goalHeadNow(root){
  const head=git(root,['rev-parse','--verify','HEAD']).trim();
  if(!sha.test(head))return null;
  return {head,branch:git(root,['branch','--show-current']).trim()||null,source:'working tree at Goal completion'};
}
/**
 * The last HEAD recorded at or before a native Goal timestamp, from Git's own reflog.
 * This lets an already-completed Goal keep the commits that actually surrounded it,
 * even when publication happens later and the branch has moved on.
 */
export function goalHeadAt(root,timestampMs){
  if(!Number.isFinite(timestampMs))return null;
  const goalSecond=Math.floor(timestampMs/1000);
  let best=null,boundary=false;
  for(const line of git(root,['reflog','show','--date=unix','--format=%H %gd','HEAD']).split('\n')){
    const match=/^([a-f0-9]{40,64}) HEAD@\{(\d+)\}$/i.exec(line.trim());
    if(!match)continue;
    const at=Number(match[2]);
    // Reflog dates have only second resolution. Any same-second entry makes the whole boundary ambiguous,
    // even when an earlier entry also exists; falling back to it could name the wrong commit.
    if(at===goalSecond)boundary=true;
    if(at>=goalSecond||(best&&at<=best.at))continue;
    best={head:match[1],at};
  }
  if(boundary||!best)return null;
  return {head:best.head,branch:branchAt(root,best.head),at:new Date(best.at*1000).toISOString(),source:'git reflog strictly before Goal timestamp'};
}
function contentText(content){
  return Array.isArray(content)?content.filter(part=>part?.type==='text'&&typeof part.text==='string')
    .map(part=>part.text).join('\n').trim():'';
}
/** The final assistant text after this exact Goal-complete mutation, before its turn ended. */
export function goalFinalResponse(records,goal){
  const events=(records||[]).map(record=>record?.event||record).filter(event=>event&&typeof event==='object');
  const completion=events.find(event=>event.type==='goal/change'&&event.data?.operation==='complete'&&
    event.data?.goal?.id===goal?.id&&event.data.goal.revision===goal?.revision);
  if(!completion||!Number.isSafeInteger(completion.seq))return null;
  const from=completion.seq;
  const endEvent=events.find(event=>event.type==='turn/end'&&event.seq>from);
  if(!endEvent||!Number.isSafeInteger(endEvent.seq))return null;
  const end=endEvent.seq;
  let candidates=events.filter(event=>event.seq>from&&event.seq<end&&event.type==='assistant/message')
    .map(event=>({seq:event.seq,text:contentText(event.data?.message?.content)})).filter(event=>event.text);
  if(!candidates.length){
    let turnStart=null;
    for(const event of events){if(event.seq>from)break;if(event.type==='turn/start'&&event.seq<from)turnStart=event.seq;}
    if(turnStart!==null)candidates=events.filter(event=>event.seq>turnStart&&event.seq<from&&event.type==='assistant/message')
      .map(event=>({seq:event.seq,text:contentText(event.data?.message?.content)})).filter(event=>event.text);
  }
  const last=candidates.at(-1);
  return last?{text:last.text,seq:last.seq,completionSeq:completion.seq}:null;
}

/**
 * Build and atomically publish the one review handoff for a completed native Goal.
 * Existing storage and record shape stay authoritative; absent facts are labelled, never invented.
 */
export function publishGoalReviewHandoff({root,repositoryId,sessionId,sessionTitle=null,goal,response=null,
  baseline=null,final=null,requestId=null}){
  goal=normalizeGoalView(goal)||goal;
  if(!goal||goal.phase!=='complete')throw Error('goal_not_complete');
  const id=goalReviewId(goal);
  const reviews=new ReviewHandoffs(root,repositoryId);
  const existing=reviews.get(id)||reviews.findCompletedGoal(goal.id,goal.revision);
  if(existing)return existing;
  const createdAtMs=Number(goal.createdAt),completedAtMs=Number(goal.updatedAt);
  const start=baseline?.head?baseline:(Number.isFinite(createdAtMs)?goalHeadAt(root,createdAtMs):null);
  const end=final?.head?final:(Number.isFinite(completedAtMs)?goalHeadAt(root,completedAtMs):null);
  const evidence=end?.head?recordedTestEvidence(root,repositoryId,end.head):null;
  const createdAt=Number.isFinite(createdAtMs)?new Date(createdAtMs).toISOString():null;
  const completedAt=Number.isFinite(completedAtMs)?new Date(completedAtMs).toISOString():new Date().toISOString();
  const missingEvidence=[];
  if(!start?.head)missingEvidence.push('goal_baseline_commit');
  if(!end?.head)missingEvidence.push('goal_final_commit');
  if(typeof response!=='string'||!response.trim())missingEvidence.push('goal_final_response');
  if(!evidence)missingEvidence.push('test_evidence');
  missingEvidence.push('goal_scope');
  const verification=evidence?{
    state:'recorded',outcome:evidence.state,headMatches:true,head:evidence.head,branch:evidence.branch||null,
    paths:evidence.paths||[],summary:evidence.summary||null,cases:evidence.cases||[],incomplete:!!evidence.incomplete,
    completedAt:evidence.completedAt||null,
    ...(evidence.completedAt&&Date.parse(evidence.completedAt)>Date.parse(completedAt)?{recordedAfterGoalCompletion:true}:{}),
  }:{state:'not_recorded',reason:'no_matching_test_run'};
  const handoff={
    version:1,id,repositoryId,coderId:'deepseek',origin:'native_goal',requestId,
    threadId:sessionId,sessionTitle:sessionTitle||null,
    goal:{id:goal.id,revision:goal.revision,objective:goal.objective,phase:goal.phase,
      roundsStarted:Number.isFinite(Number(goal.roundsStarted))?Number(goal.roundsStarted):0,
      ...(Number.isFinite(Number(goal.maxGoalRounds))?{maxGoalRounds:Number(goal.maxGoalRounds)}:{}),
      ...(Number.isFinite(createdAtMs)?{createdAt:createdAtMs}:{}),
      ...(Number.isFinite(completedAtMs)?{updatedAt:completedAtMs}:{})},
    prompt:goal.objective,finalResponse:typeof response==='string'&&response.trim()?response:null,
    baseline:{head:start?.head||null,branch:start?.branch||null,source:start?.source||null,
      ...(start?.at?{observedAt:start.at}:{})},
    final:{head:end?.head||null,branch:end?.branch||null,
      headChanged:start?.head&&end?.head?start.head!==end.head:null,source:end?.source||null,
      ...(end?.at?{observedAt:end.at}:{})},
    scope:{files:[],tests:[],preserve:[],state:'not_recorded',reason:'native_goal_has_no_structured_scope'},
    verification,missingEvidence,createdAt,completedAt,
  };
  return reviews.create(handoff);
}
