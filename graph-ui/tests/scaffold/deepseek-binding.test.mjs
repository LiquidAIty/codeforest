// Entity: Agent Integration
// Relationship: Verifies DeepSeek discovery is pinned to the expiring CodeForest surface for the verified repository and keeps old receipts readable after a switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cf-dsh-binding-'));
const connections=path.join(temp,'connections');
fs.mkdirSync(connections,{recursive:true});
process.env.CODEFOREST_CONNECTION_DIR=connections;
fs.writeFileSync(path.join(connections,'dsh-bridge.json'),JSON.stringify({version:1,port:1,token:'x'.repeat(40),pid:1}));
const {DeepSeekCoder,rememberOpenDshSurface}=await import('../../server/deepseek-coder.mjs');
const {ReviewHandoffs}=await import('../../server/review-handoffs.mjs');
const {recordTestEvidence}=await import('../../server/test-evidence.mjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-dsh-repo-'));
execFileSync('git',['init','-q',root],{windowsHide:true});
const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost','-c','commit.gpgsign=false',...args],{encoding:'utf8',windowsHide:true}).trim();
fs.writeFileSync(path.join(root,'file.ts'),'export const n=1;\n');
git('add','file.ts');git('commit','-qm','Start');
const baseHead=git('rev-parse','HEAD');
const realRoot=fs.realpathSync.native(root);
const repositoryId=randomUUID();
const sessionA=randomUUID().replace(/^/,'session-');
const sessionB=randomUUID().replace(/^/,'session-');
const tokenA='a'.repeat(32),tokenB='b'.repeat(32);
const sessions=[
  {sessionId:sessionA,cwd:realRoot,running:false,agentAvailable:true,projections:{values:{title:'First open session',modelSelection:{lastUsed:{model:'model-a'}},goal:{goal:{phase:'active'}}}}},
  {sessionId:sessionB,cwd:realRoot,running:false,agentAvailable:true,projections:{values:{title:'Second open session',modelSelection:{lastUsed:{model:'model-b'}}}}},
];
const states={[sessionA]:{},[sessionB]:{}};
const calls=[];
const events=new Map();
globalThis.fetch=async(url,options={})=>{
  const target=new URL(url),route=target.pathname,id=target.searchParams.get('sessionId');
  calls.push({route,method:options.method||'GET',id,body:options.body});
  const value=route==='/sessions'?{items:sessions}:
    route==='/state'?{running:false,queue:[],pendingInput:[]}:
    route==='/events'?{records:events.get(id)||[]}:
    route==='/projections'?{values:states[id]||{}}:
    route==='/prompt'?{accepted:true}:
    route==='/goal'?{ok:true,action:'created',goal:{id:'goal-fixture',revision:1,phase:'active'}}:{};
  return {ok:true,json:async()=>value};
};
class Store{
  constructor(){this.jobs=new Map();}
  get(id){return this.jobs.get(id);}
  list(threadId,offset=0){return [...this.jobs.values()].filter(job=>job.threadId===threadId).slice(offset);}
  reserve(job){this.jobs.set(job.requestId,job);return job;}
  update(job){this.jobs.set(job.requestId,job);return job;}
}
test('DeepSeek binds only to the open CodeForest surface for this repository and keeps old receipts readable after a switch',async()=>{
  const coder=new DeepSeekCoder({root:realRoot,label:'Fixture',repositoryId,write:true,managed:false},new Store());
  try{
    const none=await coder.discover();
    assert.equal(none.state,'unavailable');
    assert.equal(none.reason,'open_codeforest_in_session');
    assert.deepEqual(none.candidates.map(c=>c.sessionId),[sessionA,sessionB]);
    assert.equal(none.candidates.every(c=>c.title&&c.model),true);
    assert.equal(calls.some(call=>call.route==='/create'),false);

    rememberOpenDshSurface(realRoot,tokenA,sessionA);
    const first=await coder.discover();
    assert.equal(first.state,'ready');
    assert.equal(first.threadId,sessionA);
    assert.equal(first.title,'First open session');
    assert.equal(first.nativeGoal,true);
    assert.equal(first.candidates.find(c=>c.sessionId===sessionA).connected,true);

    const requestId=randomUUID();
    const job={repositoryId,coderId:'deepseek',threadId:sessionA,requestId,approved:true,prompt:'Read the fixture',
      expectedHead:baseHead,expectedBranch:'main',files:['file.ts'],tests:['file.test.ts']};
    const submitted=await coder.submit(job,'test-sender');
    assert.equal(submitted.state,'running');
    assert.equal(JSON.parse(calls.filter(call=>call.route==='/prompt').at(-1).body).sessionId,sessionA);

    rememberOpenDshSurface(realRoot,tokenA,sessionB);
    const second=await coder.discover();
    assert.equal(second.state,'ready');
    assert.equal(second.threadId,sessionB);
    assert.equal(second.goal,null);
    const goal=await coder.authorGoal({repositoryId,coderId:'deepseek',threadId:sessionB,
      objective:'Finish the fixture without a request receipt',maxGoalRounds:3,approved:true});
    assert.equal(goal.action,'created');
    assert.equal(goal.threadId,sessionB);
    assert.equal(goal.goal.id,'goal-fixture');
    const goalCall=JSON.parse(calls.filter(call=>call.route==='/goal').at(-1).body);
    assert.equal(goalCall.sessionId,sessionB);
    assert.equal(goalCall.objective,'Finish the fixture without a request receipt');
    assert.equal(goalCall.maxGoalRounds,3);
    assert.equal('requestId' in goalCall,false);
    await assert.rejects(coder.authorGoal({repositoryId,coderId:'deepseek',threadId:sessionA,
      objective:'Wrong session',approved:true}),/target_mismatch/);
    assert.equal(calls.filter(call=>call.route==='/goal').length,1);

    fs.writeFileSync(path.join(root,'file.ts'),'export const n=2;\n');
    git('add','file.ts');git('commit','-qm','DeepSeek work');
    const finalHead=git('rev-parse','HEAD');
    states[sessionA]={title:'First open session',goal:{goal:{id:'goal-live',revision:2,objective:'Finish the fixture',phase:'complete',roundsStarted:1,maxGoalRounds:3}}};
    recordTestEvidence(realRoot,repositoryId,{state:'completed',head:finalHead,branch:'main',paths:['file.test.ts'],
      summary:{total:2,passed:2,failed:0,skipped:0},cases:[],incomplete:false,completedAt:new Date().toISOString()});
    events.set(sessionA,[
      {seq:1,event:{type:'user/message',data:{content:[{type:'text',text:'[CodeForest request '+requestId+']\n\nRead the fixture'}]}}},
      {seq:2,event:{type:'assistant/message',data:{message:{content:[{type:'text',text:'Old session final answer'}]}}}},
    ]);
    const completed=await coder.status({...job,requestId});
    assert.equal(completed.state,'completed');
    assert.equal(completed.threadId,sessionA);
    assert.equal(completed.finalResponse,'Old session final answer');
    const handoff=new ReviewHandoffs(realRoot,repositoryId).get(requestId);
    assert.equal(handoff.requestId,requestId);
    assert.equal(handoff.goal.id,'goal-live');
    assert.equal(handoff.goal.revision,2);
    assert.equal(handoff.goal.phase,'complete');
    assert.equal(handoff.baseline.head,baseHead);
    assert.equal(handoff.final.head,finalHead);
    assert.equal(handoff.final.headChanged,true);
    assert.deepEqual(handoff.scope.files,['file.ts']);
    assert.deepEqual(handoff.scope.tests,['file.test.ts']);
    assert.equal(handoff.verification.state,'recorded');
    assert.equal(handoff.verification.summary.passed,2);
    assert.equal(handoff.finalResponse,'Old session final answer');
    const cancelled=await coder.cancel({...job,approved:true});
    assert.equal(cancelled.state,'completed');
    assert.equal(calls.filter(call=>call.route==='/cancel').length,0);

    await assert.rejects(coder.submit({...job,requestId:randomUUID(),prompt:'Wrong session'}),/target_mismatch/);
    assert.equal(calls.filter(call=>call.route==='/prompt').length,1);

    rememberOpenDshSurface(realRoot,tokenB,sessionA);
    const ambiguous=await coder.discover();
    assert.equal(ambiguous.state,'unavailable');
    assert.equal(ambiguous.reason,'multiple_open_sessions');
    assert.equal(calls.some(call=>call.route==='/create'),false);
  }finally{
    delete globalThis.fetch;
    fs.rmSync(temp,{recursive:true,force:true});
    fs.rmSync(root,{recursive:true,force:true});
  }
});
