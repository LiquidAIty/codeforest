// Entity: Agent Integration
// Relationship: Verifies CodeForest negotiates sandboxed, unattended Codex turns and persists command issues independently of the final answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {CodexSession} from '../../server/codex-session.mjs';
import {Coding,repositoryIdentity} from '../../server/coding.mjs';

const root=process.cwd();
for(const write of [true,false])for(const resume of [true,false]){
  test((resume?'resume ':'start ')+(write?'workspace-write':'read-only')+' keeps the sandbox and never asks for commands',async()=>{
    const session=new CodexSession(root,()=>{});
    const id=randomUUID(),calls=[];
    session.call=async(method,params)=>{
      calls.push({method,params});
      if(method==='turn/start')return {turn:{id:'turn'}};
      return {thread:{id,cwd:root},modelProvider:'openai',approvalPolicy:'never',
        sandbox:{type:write?'workspaceWrite':'readOnly'}};
    };
    await session.bindThread(resume?id:null,write);
    await session.submit('Approved task');
    assert.deepEqual(calls.map(c=>c.method),[...(resume?['thread/read','thread/resume']:['thread/start']),'turn/start']);
    const options=calls.at(-2).params;
    assert.equal(options.cwd,root);
    assert.equal(options.approvalPolicy,'never');
    assert.equal(options.sandbox,write?'workspace-write':'read-only');
    assert.match(options.developerInstructions,/Continue independent/);
    assert.equal(calls.at(-1).params.approvalPolicy,'never');
    assert.equal(calls.at(-1).params.threadId,id);
    assert.equal(calls.at(-1).params.sandboxPolicy.type,write?'workspaceWrite':'readOnly');
    await session.submit('What changed?',true);
    assert.deepEqual(calls.at(-1).params.sandboxPolicy,{type:'readOnly',networkAccess:false});
    await session.submit('Approved task');
    assert.equal(calls.at(-1).params.input[0].text,'Approved task');
  });
}

test('refuses changed approval policy, wrong sandbox and active native threads',async()=>{
  const s=new CodexSession(root,()=>{}),id=randomUUID();
  const response={thread:{id,cwd:root},modelProvider:'openai',sandbox:{type:'workspaceWrite'},approvalPolicy:'on-request'};
  s.call=async()=>response;
  await assert.rejects(s.bindThread(null,true),/unsupported_approval_policy/);
  response.approvalPolicy='never';response.sandbox.type='dangerFullAccess';
  await assert.rejects(s.bindThread(null,true),/unsupported_permission_profile/);
  response.thread.status={type:'active'};
  await assert.rejects(s.bindThread(id,true),/thread_busy/);
  assert.equal(s.threadId,undefined);
});

test('does not automatically answer a native permission request',()=>{
  const messages=[],observations=[];
  const session=new CodexSession(root,(event,p)=>observations.push([event,p.turnId]));
  session.threadId='test';session.send=m=>messages.push(m);
  session.handle({id:7,method:'item/commandExecution/requestApproval',params:{threadId:'test',turnId:'turn'}});
  assert.deepEqual(observations,[['permission','turn']]);
  assert.deepEqual(messages,[]);
});

test('unsupported MCP form requests return method unavailable without a fabricated user decision',()=>{
  const messages=[],observations=[];
  const session=new CodexSession(root,event=>observations.push(event));
  session.threadId='test';session.send=m=>messages.push(m);
  session.handle({id:9,method:'mcpServer/elicitation/request',params:{threadId:'test',turnId:'turn',mode:'form'}});
  assert.equal(messages.length,1);assert.equal(messages[0].id,9);
  assert.equal(messages[0].error.code,-32601);assert.equal(messages[0].result,undefined);
  assert.deepEqual(observations,[]);
});

test('task still requires admission and command issues survive later success and an offline reopen',async()=>{
  const folder=mkdtempSync(path.join(os.tmpdir(),'cf-policy-'));
  execFileSync('git',['init','-q',folder],{windowsHide:true});
  const repositoryId=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
  const binding={root:folder,repositoryId,identity:repositoryIdentity(folder),write:true,managed:false};
  let turns=0;
  class Transport{
    async connect(){return {threadId,permission:'workspaceWrite'};}
    async submit(){turns++;return turnId;}
  }
  const c=new Coding(binding,()=>{},Transport);await c.connect();
  const a={repositoryId,threadId,requestId:randomUUID(),approved:true,prompt:'Inspect the sample',expectedHead:'a'.repeat(40),expectedBranch:'main'};
  assert.throws(()=>c.offer({...a,approved:false}),/not_authorized/);
  assert.equal(c.offer(a).approval,'pending');
  assert.equal(c.offer(a).duplicate,true);assert.equal(turns,0);
  const baseline={head:a.expectedHead,branch:'main',entries:[]};
  c.submit(a,true,baseline);assert.equal(turns,1);
  assert.throws(()=>c.submit(a,true,baseline),/stale_request/);
  c.observe('turn/started',{turn:{id:turnId}});
  const event=(id,status,exitCode)=>c.observe('item/completed',{turnId:id,item:{type:'commandExecution',status,exitCode,command:'private command',aggregatedOutput:'private output'}});
  event('different','failed',8);event(turnId,'declined',null);event(turnId,'failed',1);event(turnId,'completed',0);
  c.observe('item/completed',{turnId,item:{type:'agentMessage',phase:'final_answer',text:'Reported the blocker and completed independent checks.'}});
  c.observe('turn/completed',{turn:{id:turnId,status:'completed'}});
  await new Promise(done=>setImmediate(done));
  c.store.close();
  const offline=new Coding(binding);
  const r=await offline.status(a);
  assert.equal(offline.connection,'disconnected');assert.equal(r.approval,'approved');
  assert.equal(r.state,'completed');assert.match(r.finalResponse,/blocker/);
  assert.deepEqual(r.commandIssues,{failed:1,declined:1,lastExitCode:1});
  assert.deepEqual(offline.store.list(threadId)[0].commandIssues,r.commandIssues);
  assert.doesNotMatch(JSON.stringify(offline.store.get(a.requestId)),/private (command|output)/);
  assert.equal(offline.offer(a).duplicate,true);assert.equal(turns,1);
  offline.store.close();
});

test('trust is opt-in for one identity, repository and thread and cannot promote an older offer',async()=>{
  const folder=mkdtempSync(path.join(os.tmpdir(),'cf-trust-'));
  execFileSync('git',['init','-q',folder],{windowsHide:true});
  const repositoryId=randomUUID(),threadId=randomUUID();
  const binding={root:folder,repositoryId,identity:repositoryIdentity(folder),write:true,managed:false};
  const scope={account:'sample',connector:'client-a',grant:'99'};
  const sent=[];
  class Transport{
    async connect(id){return {threadId:id||threadId,permission:'workspaceWrite'};}
    async submit(input,message){sent.push({input,message});return randomUUID();}
    async bindThread(id){return {threadId:id,permission:'workspaceWrite'};}
  }
  const c=new Coding(binding,()=>{},Transport);await c.connect();
  const a={repositoryId,threadId,requestId:randomUUID(),approved:true,mode:'message',prompt:'What changed?',expectedHead:'a'.repeat(40),expectedBranch:'main'};
  const baseline={head:a.expectedHead,branch:'main',entries:[]};
  assert.equal(c.trusted(scope),false);
  assert.equal(c.offer(a).approval,'pending');c.setTrust(scope);
  assert.equal(c.offer(a).duplicate,true);assert.equal(c.store.pending(threadId).requestId,a.requestId);
  assert.throws(()=>c.submit(a,false,baseline,scope),/execution_not_authorized/);
  assert.equal(sent.length,0);c.decline(a.requestId);c.store.close();
  const next=new Coding(binding,()=>{},Transport);await next.connect();
  assert(next.trusted(scope));
  for(const different of [{account:'another'},{connector:'other'},{grant:'100'}]){
    assert.equal(next.trusted({...scope,...different}),false);
    assert.throws(()=>next.submit({...a,requestId:randomUUID()},false,baseline,{...scope,...different}),/not_authorized/);
  }
  assert.throws(()=>next.submit({...a,mode:'task'},false,baseline,scope),/not_authorized/);
  assert.throws(()=>next.submit({...a,files:['unapproved']},false,baseline,scope),/not_authorized/);
  assert.throws(()=>next.submit({...a,repositoryId:randomUUID()},false,baseline,scope),/target_mismatch/);
  const b={...a,requestId:randomUUID()};
  assert.equal(next.submit(b,false,baseline,scope).approval,'trusted');
  assert.equal(next.offer(b).duplicate,true);assert.equal(sent.length,1);assert(sent[0].message);
  await assert.rejects(next.selectThread(randomUUID()),/thread_busy/);
  await new Promise(done=>setImmediate(done));
  const turnId=next.current.turnId;
  next.observe('item/completed',{turnId,item:{type:'agentMessage',phase:'final_answer',text:'Fixture reply'}});
  next.observe('turn/completed',{turn:{id:turnId,status:'completed'}});
  next.setTrust(null);assert.equal(next.trusted(scope),false);
  next.setTrust(scope);await next.selectThread(randomUUID());assert.equal(next.trusted(scope),false);
  assert.equal(next.store.get(b.requestId).finalResponse,'Fixture reply');
  assert.equal(next.store.get(a.requestId).approval,'declined');
  next.store.close();
});
test('a saved session that cannot resume is never silently replaced',async()=>{
  const folder=mkdtempSync(path.join(os.tmpdir(),'cf-missing-'));
  execFileSync('git',['init','-q',folder],{windowsHide:true});
  const b={root:folder,repositoryId:randomUUID(),identity:repositoryIdentity(folder),write:true,managed:false};
  const id=randomUUID(),seen=[];
  class Transport{async connect(saved){seen.push(saved);if(saved)throw Error('empty_thread_unavailable');return {threadId:id};}}
  const first=new Coding(b,()=>{},Transport);await first.connect();first.store.close();
  const next=new Coding(b,()=>{},Transport);await assert.rejects(next.connect(),/empty_thread_unavailable/);
  assert.deepEqual(seen,[undefined,id]);assert.equal(next.threadId,id);next.store.close();
});
