// Entity: Change Review
// Relationship: Verifies completed native Goals publish frozen handoffs from actual Git and session evidence.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {ReviewHandoffs} from '../../server/review-handoffs.mjs';
import {recordTestEvidence} from '../../server/test-evidence.mjs';
import {goalFinalResponse,goalHeadAt,normalizeGoalView,publishGoalReviewHandoff} from '../../server/goal-review.mjs';

const connections=fs.mkdtempSync(path.join(os.tmpdir(),'cf-goal-review-connections-'));
process.env.CODEFOREST_CONNECTION_DIR=connections;
const {installDshBridge}=await import('../../integrations/dsh/src/dsh-bridge.ts');
after(()=>fs.rmSync(connections,{recursive:true,force:true}));

function repo(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-goal-review-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost',
    '-c','commit.gpgsign=false',...args],{encoding:'utf8',windowsHide:true}).trim();
  const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
  return {root,git,commit};
}
const goalRecords=(goal,response)=>[
  {event:{type:'goal/change',seq:10,time:goal.updatedAt,data:{operation:'complete',goal}}},
  ...(response?[{event:{type:'assistant/message',seq:11,time:goal.updatedAt+1,
    data:{message:{role:'assistant',content:[{type:'reasoning',text:'hidden'},{type:'text',text:response}]}}}}]:[]),
  {event:{type:'turn/end',seq:12,time:goal.updatedAt+2,data:{reason:{kind:'completed'}}}},
];

test('an already-completed Goal freezes its actual revision, commits, response and evidence, and names gaps',async t=>{
  const {root,git,commit}=repo(t),repositoryId=randomUUID();
  const baseHead=commit('Start');
  const baseSecond=Number(/@\{(\d+)\}/.exec(git('reflog','show','--date=unix','--format=%gd','HEAD'))?.[1]);
  assert.ok(Number.isFinite(baseSecond));
  assert.equal(goalHeadAt(root,baseSecond*1000+999),null,'a same-second reflog entry is an ambiguous boundary');
  assert.equal(goalHeadAt(root,(baseSecond+1)*1000)?.head,baseHead,'a strictly earlier second is safe');
  await delay(1100);
  const createdAt=Date.now();
  await delay(1100);
  const finalHead=commit('Finish native Goal');
  const finalSecond=Number(/@\{(\d+)\}/.exec(git('reflog','show','--date=unix','--format=%gd','HEAD'))?.[1]);
  assert.equal(goalHeadAt(root,finalSecond*1000+500),null,'a same-second entry makes the boundary ambiguous even with an earlier commit');
  await delay(1100);
  const updatedAt=Date.now();
  recordTestEvidence(root,repositoryId,{state:'completed',head:finalHead,branch:'main',paths:['focused.test.mjs'],
    summary:{total:2,passed:2,failed:0,skipped:0},cases:[],incomplete:false,
    completedAt:new Date(updatedAt+10).toISOString()});
  const goal={id:'goal-'+randomUUID(),revision:7,objective:'Finish the native Goal.',phase:'complete',
    roundsStarted:2,maxGoalRounds:9,createdAt,updatedAt};
  const projected=normalizeGoalView({goal:{...goal,roundsStarted:undefined,createdAt:undefined,updatedAt:undefined},
    roundsStarted:2,maxGoalRounds:9,createdAt,updatedAt});
  assert.equal(projected.createdAt,createdAt);
  assert.equal(projected.updatedAt,updatedAt);
  assert.equal(projected.roundsStarted,2);
  const extracted=goalFinalResponse(goalRecords(goal,'The Goal is finished.'),goal);
  assert.deepEqual({text:extracted.text,seq:extracted.seq,completionSeq:extracted.completionSeq},
    {text:'The Goal is finished.',seq:11,completionSeq:10});
  const handoff=publishGoalReviewHandoff({root,repositoryId,sessionId:'session-goal-review',
    sessionTitle:'Finish native Goal',goal,response:extracted.text});
  const id=goal.id.slice(5);
  assert.equal(handoff.id,id);
  assert.equal(handoff.origin,'native_goal');
  assert.equal(handoff.requestId,null);
  assert.equal(handoff.goal.id,goal.id);
  assert.equal(handoff.goal.revision,7);
  assert.equal(handoff.goal.phase,'complete');
  assert.equal(handoff.goal.createdAt,createdAt);
  assert.equal(handoff.goal.updatedAt,updatedAt);
  assert.equal(handoff.baseline.head,baseHead);
  assert.equal(handoff.final.head,finalHead);
  assert.equal(handoff.final.headChanged,true);
  assert.equal(handoff.finalResponse,'The Goal is finished.');
  assert.equal(handoff.verification.state,'recorded');
  assert.equal(handoff.verification.headMatches,true);
  assert.equal(handoff.verification.head,finalHead);
  assert.equal(handoff.verification.summary.passed,2);
  assert.equal(handoff.verification.recordedAfterGoalCompletion,true);
  assert.equal(handoff.missingEvidence.includes('test_evidence'),false);
  assert.equal(handoff.missingEvidence.includes('goal_baseline_commit'),false);
  assert.equal(handoff.missingEvidence.includes('goal_final_commit'),false);
  assert.equal(handoff.missingEvidence.includes('goal_final_response'),false);
  assert.equal(handoff.missingEvidence.includes('goal_scope'),true);
  const store=new ReviewHandoffs(root,repositoryId);
  assert.equal(store.get(id).finalResponse,'The Goal is finished.');
  assert.equal(store.findCompletedGoal(goal.id,7).id,id);
  assert.equal(publishGoalReviewHandoff({root,repositoryId,sessionId:'session-goal-review',goal,
    response:'Rewritten after freeze'}).finalResponse,'The Goal is finished.');

  await delay(1100);
  const secondCreatedAt=Date.now();
  await delay(1100);
  const secondFinal=commit('Unverified change');
  await delay(1100);
  const secondUpdatedAt=Date.now();
  const secondGoal={...goal,id:'goal-'+randomUUID(),revision:1,objective:'Another native Goal.',
    createdAt:secondCreatedAt,updatedAt:secondUpdatedAt};
  const missing=publishGoalReviewHandoff({root,repositoryId,sessionId:'session-goal-review',goal:secondGoal,response:null});
  assert.equal(missing.baseline.head,finalHead);
  assert.equal(missing.final.head,secondFinal);
  assert.equal(missing.finalResponse,null);
  assert.equal(missing.verification.state,'not_recorded');
  assert.equal(missing.verification.reason,'no_matching_test_run');
  assert.equal(missing.missingEvidence.includes('test_evidence'),true);
  assert.equal(missing.missingEvidence.includes('goal_final_response'),true);
});

test('a missing matching completion event never attributes an unrelated response',()=>{
  const goal={id:'goal-'+randomUUID(),revision:2};
  const records=[
    {event:{type:'assistant/message',seq:1,data:{message:{role:'assistant',content:[{type:'text',text:'Unrelated earlier answer'}]}}}},
    {event:{type:'turn/end',seq:2,data:{reason:{kind:'completed'}}}},
  ];
  assert.equal(goalFinalResponse(records,goal),null);
  const other={event:{type:'goal/change',seq:3,data:{operation:'complete',goal:{...goal,id:'goal-'+randomUUID()}}}};
  assert.equal(goalFinalResponse([...records,other,{event:{type:'assistant/message',seq:4,data:{message:{content:[{type:'text',text:'Wrong Goal'}]}}}}],goal),null);
  const complete=goalRecords({...goal,updatedAt:Date.now()},'Potentially incomplete history')[0];
  assert.equal(goalFinalResponse([complete,{event:{type:'assistant/message',seq:11,data:{message:{content:[{type:'text',text:'No turn boundary'}]}}}}],goal),null);
});

test('a native goal/changed completion waits for the final response, then publishes without polling',async t=>{
  const {root,git,commit}=repo(t),repositoryId=randomUUID(),sessionId='session-automatic-goal-review';
  fs.writeFileSync(path.join(connections,'repositories.json'),JSON.stringify([
    {repositoryId,root,enabled:true},
  ]));
  const baseHead=commit('Starting point');
  const listeners=new Map(),effects=[];
  let records=[],running=true;
  const sc={
    list:async()=>({items:[]}),
    projections:async()=>({values:{title:'Automatic Goal review'}}),
    events:async()=>({records}),
    state:async()=>({running}),
  };
  const ctx={
    sessionController:sc,
    workingDirectory:{get:()=>root},
    goals:{},
    on(name,listener){
      const list=listeners.get(name)||[];list.push(listener);listeners.set(name,list);
      return ()=>{const current=listeners.get(name)||[];const at=current.indexOf(listener);if(at>=0)current.splice(at,1);};
    },
    effect(fn){effects.push(fn());return ()=>{};},
  };
  const emit=(name,payload)=>{for(const listener of listeners.get(name)||[])listener(payload);};
  installDshBridge(ctx);
  t.after(()=>{for(const cleanup of effects)if(typeof cleanup==='function')cleanup();});
  const id='goal-'+randomUUID(),createdAt=Date.now();
  const goal={id,revision:1,objective:'Automatic native Goal.',phase:'active',roundsStarted:0,maxGoalRounds:4,createdAt,updatedAt:createdAt};
  emit('goal/changed',{agent:{id:sessionId,session:{header:{cwd:root}}},change:{operation:'create',goal}});
  await delay(1100);
  const finalHead=commit('Automatic native Goal result');
  const updatedAt=Date.now();
  recordTestEvidence(root,repositoryId,{state:'completed',head:finalHead,branch:'main',paths:['native-goal.test.mjs'],
    summary:{total:1,passed:1,failed:0,skipped:0},cases:[],incomplete:false,completedAt:new Date(updatedAt+1).toISOString()});
  const completed={...goal,phase:'complete',updatedAt};
  records=goalRecords(completed,'Final response for review.');
  emit('goal/changed',{agent:{id:sessionId,session:{header:{cwd:root}}},change:{operation:'complete',goal:completed}});
  const store=new ReviewHandoffs(root,repositoryId);
  await delay(80);
  assert.equal(store.get(id.slice(5)),null,'the final response is not published before the turn is idle');
  running=false;
  emit('agent/status',{agent:{id:sessionId},status:'idle'});
  const deadline=Date.now()+4000;
  while(!store.get(id.slice(5))&&Date.now()<deadline)await delay(20);
  const handoff=store.get(id.slice(5));
  assert.ok(handoff,'the idle event publishes the completed native Goal');
  assert.equal(handoff.baseline.head,baseHead);
  assert.equal(handoff.final.head,finalHead);
  assert.equal(handoff.goal.revision,1);
  assert.equal(handoff.finalResponse,'Final response for review.');
  assert.equal(handoff.verification.state,'recorded');
  assert.equal(handoff.origin,'native_goal');
});

test('startup reconciliation publishes an existing completed Goal from its projection wrapper',async t=>{
  const {root,git,commit}=repo(t),repositoryId=randomUUID(),sessionId='session-reconciled-goal-review';
  fs.writeFileSync(path.join(connections,'repositories.json'),JSON.stringify([
    {repositoryId,root,enabled:true},
  ]));
  const baseHead=commit('Before the old Goal');
  await delay(1100);
  const createdAt=Date.now();
  await delay(1100);
  const finalHead=commit('After the old Goal');
  await delay(1100);
  const updatedAt=Date.now();
  recordTestEvidence(root,repositoryId,{state:'completed',head:finalHead,branch:'main',paths:['old-goal.test.mjs'],
    summary:{total:1,passed:1,failed:0,skipped:0},cases:[],incomplete:false,completedAt:new Date(updatedAt+3).toISOString()});
  const id='goal-'+randomUUID(),finished={id,revision:3,objective:'Old completed Goal.',phase:'complete',
    roundsStarted:0,maxGoalRounds:12};
  let records=goalRecords(finished,null),running=true;
  const effects=[],listeners=new Map();
  const sc={
    list:async()=>({items:[{sessionId,cwd:root,running,projections:{values:{title:'Old Goal session',
      goal:{goal:finished,roundsStarted:0,createdAt,updatedAt}}}}]}),
    projections:async()=>({values:{title:'Old Goal session'}}),
    events:async()=>({records}),
    state:async()=>({running}),
  };
  const emit=(name,payload)=>{for(const listener of listeners.get(name)||[])listener(payload);};
  installDshBridge({sessionController:sc,workingDirectory:{get:()=>root},goals:{},
    on(name,listener){const list=listeners.get(name)||[];list.push(listener);listeners.set(name,list);return ()=>{};},
    effect(fn){effects.push(fn());return ()=>{};}});
  t.after(()=>{for(const cleanup of effects)if(typeof cleanup==='function')cleanup();});
  const store=new ReviewHandoffs(root,repositoryId);
  await delay(150);
  assert.equal(store.get(id.slice(5)),null,'a completed projection is not frozen while its turn is still running');
  running=false;
  records=goalRecords(finished,'Existing Goal final response.');
  emit('agent/status',{agent:{id:sessionId},status:'idle'});
  const deadline=Date.now()+4000;
  while(!store.get(id.slice(5))&&Date.now()<deadline)await delay(20);
  const handoff=store.get(id.slice(5));
  assert.ok(handoff,'the idle event completes reconciliation of the already-completed Goal');
  assert.equal(handoff.goal.revision,3);
  assert.equal(handoff.goal.createdAt,createdAt);
  assert.equal(handoff.goal.updatedAt,updatedAt);
  assert.equal(handoff.baseline.head,baseHead);
  assert.equal(handoff.final.head,finalHead);
  assert.equal(handoff.finalResponse,'Existing Goal final response.');
  assert.equal(handoff.verification.state,'recorded');
});

test('startup reconciliation keeps a completed Goal pending while session state is unknown',async t=>{
  const {root,commit}=repo(t),repositoryId=randomUUID(),sessionId='session-unknown-state-goal-review';
  fs.writeFileSync(path.join(connections,'repositories.json'),JSON.stringify([{repositoryId,root,enabled:true}]));
  const finalHead=commit('Completed before reconciliation');
  await delay(1100);
  const updatedAt=Date.now(),createdAt=updatedAt-5000;
  const id='goal-'+randomUUID(),finished={id,revision:4,objective:'Unknown state must not freeze.',phase:'complete',
    roundsStarted:0,maxGoalRounds:8,createdAt,updatedAt};
  const records=goalRecords(finished,'Final response after idle confirmation.');
  let stateMode='error',stateCalls=0;
  const effects=[];
  const sc={
    list:async()=>({items:[{sessionId,cwd:root,projections:{values:{title:'Unknown state session',
      goal:{goal:finished,roundsStarted:0,createdAt,updatedAt}}}}]}),
    projections:async()=>({values:{title:'Unknown state session'}}),
    events:async()=>({records}),
    state:async()=>{
      stateCalls++;
      if(stateMode==='error')throw Error('state lookup timed out');
      if(stateMode==='unknown')return {};
      return {running:false};
    },
  };
  installDshBridge({sessionController:sc,workingDirectory:{get:()=>root},goals:{},
    on(){return ()=>{};},effect(fn){effects.push(fn());return ()=>{};}});
  t.after(()=>{for(const cleanup of effects)if(typeof cleanup==='function')cleanup();});
  const store=new ReviewHandoffs(root,repositoryId);
  await delay(300);
  assert.equal(store.get(id.slice(5)),null,'a failed state lookup must not be treated as idle');
  assert.ok(stateCalls>=1,'the publisher attempted the state lookup');
  stateMode='unknown';
  await delay(1700);
  assert.equal(store.get(id.slice(5)),null,'a malformed state result is also not idle');
  stateMode='idle';
  const deadline=Date.now()+4000;
  while(!store.get(id.slice(5))&&Date.now()<deadline)await delay(20);
  const handoff=store.get(id.slice(5));
  assert.ok(handoff,'the retry publishes only after idle is confirmed');
  assert.equal(handoff.finalResponse,'Final response after idle confirmation.');
  assert.ok(stateCalls>=3,'unknown state was retried before confirmation');
  assert.equal(handoff.final.head,finalHead);
});
