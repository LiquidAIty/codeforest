// Entity: Agent Integration
// Relationship: Checks worktree identity, one-shot admission, restart recovery and strict separation of native turns.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {Coding,repositoryIdentity} from '../../server/coding.mjs';
import {Destination} from '../../server/provider.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('a worktree remembers an approved turn and rejects changed inputs without another dispatch',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-receipts-'));
  const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost','-c','commit.gpgsign=false',...args],{encoding:'utf8',windowsHide:true}).trim();
  git('init','-q','-b','main');
  fs.writeFileSync(path.join(root,'file.ts'),'export const n=1;');
  git('add','file.ts');git('commit','-qm','Start');
  fs.writeFileSync(path.join(root,'before.ts'),'// previous edit');
  const repositoryId=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
  const binding={root,repositoryId,identity:repositoryIdentity(root),write:true,managed:false,scopes:['coding.read','coding.submit','metadata.read','source.read']};
  let sends=0;
  class Native{
    async connect(saved){if(saved)assert.equal(saved,threadId);return {threadId};}
    async submit(){sends++;return turnId;}
  }
  const stateDir=path.join(root,'.git','codeforest',repositoryId);
  fs.mkdirSync(stateDir,{recursive:true});
  fs.writeFileSync(path.join(stateDir,'thread.json'),JSON.stringify({threadId,threadKind:'existing'}));
  const c=new Coding(binding,()=>{},Native);
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});});
  await c.connect();
  const a={repositoryId,coderId:'codex',threadId,requestId:randomUUID(),expectedBranch:'main',expectedHead:git('rev-parse','HEAD'),approved:true,prompt:'Read the fixture',files:['file.ts']};
  assert.throws(()=>c.submit({...a,approved:false}),/not_authorized/);
  assert.throws(()=>c.submit({...a,repositoryId:randomUUID()}),/target_mismatch/);
  assert.throws(()=>c.submit({...a,threadId:randomUUID()}),/target_mismatch/);
  assert.throws(()=>c.submit({...a,expectedHead:'0'.repeat(40)}),/stale_revision/);
  assert.equal(c.submit(a).state,'submitted');await flush();
  assert.equal((await c.status(a)).state,'accepted');
  assert.equal(c.submit(a).duplicate,true);
  assert.throws(()=>c.submit({...a,prompt:'Different'}),/request_conflict/);
  c.observe('turn/started',{turn:{id:turnId}});
  c.observe('item/completed',{turnId,item:{type:'agentMessage',text:'Real state boundary',phase:'final_answer'}});
  assert.equal((await c.status(a)).finalResponse,undefined);
  c.observe('turn/completed',{turn:{id:turnId,status:'completed'}});
  c.store.close();
  const resumed=new Coding(binding,()=>{},Native);
  await resumed.connect();
  assert.equal(resumed.store.list(threadId)[0].requestId,a.requestId);
  assert.equal(resumed.store.list(randomUUID()).length,0);
  const r=await resumed.status(a);
  assert.equal(r.finalResponse,'Real state boundary');assert.equal(r.prompt,a.prompt);
  assert.ok(r.created&&r.updated);assert.deepEqual(resumed.store.get(a.requestId).preexisting,['before.ts']);
  assert.equal(resumed.submit(a).duplicate,true);assert.equal(sends,1);
  assert.equal(r.approval,'approved');assert.ok(r.completedAt);
  const next={...a,requestId:randomUUID(),prompt:'An explicit follow-up'};
  assert.equal(resumed.offer(next).state,'waiting_for_approval');
  assert.equal(resumed.offer(next).duplicate,true);
  assert.equal(resumed.store.get(next.requestId).parentRequestId,a.requestId);
  resumed.store.close();
  const offline=new Coding(binding,()=>{},Native);
  assert.equal((await offline.status(a)).finalResponse,'Real state boundary');
  assert.equal(offline.store.pending(threadId).requestId,next.requestId);
  assert.throws(()=>offline.offer({...a,requestId:randomUUID()}),/not_authorized/);
  offline.decline(next.requestId);
  const declined=await offline.status(next);
  assert.equal(declined.approval,'declined');assert.equal(declined.failure,'declined_locally');
  assert.equal(declined.prompt,next.prompt);assert.ok(declined.completedAt);
  assert.equal(sends,1);
  offline.store.close();
  const d=new Destination(binding);d.coder.threadId=threadId;d.coder.connection='ready';
  await assert.rejects(d.invoke('read_source',{repositoryId,file:'../outside'}),/path_unavailable/);
  await assert.rejects(d.invoke('read_source',{repositoryId:randomUUID(),file:'file.ts'}),/invalid_arguments/);
  await assert.rejects(d.invoke('read_source',{repositoryId,file:'file.ts',repo:root}),/invalid_arguments/);
  assert.match((await d.invoke('read_source',{repositoryId,file:'file.ts'})).content,/const n/);
  assert.equal((await d.invoke('connected_coder',{repositoryId})).activity.available,true);
  binding.managed=true;
  await assert.rejects(d.invoke('submit_prompt',a),/tool_not_granted/);
  d.coder.store.close();
});
