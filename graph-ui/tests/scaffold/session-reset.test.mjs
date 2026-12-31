// Entity: Agent Integration
// Relationship: Verifies start_codeforest_session drops every CodeForest session record for one repository and leaves other repositories intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cf-session-reset-'));
const connections=path.join(temp,'connections');
fs.mkdirSync(connections,{recursive:true});
process.env.CODEFOREST_CONNECTION_DIR=connections;
const {register,Destination}=await import('../../server/provider.mjs');
const {ReviewHandoffs}=await import('../../server/review-handoffs.mjs');
const {recordTestEvidence,listTestEvidence}=await import('../../server/test-evidence.mjs');
const {publishWorkspaceActivity,getWorkspaceActivity,clearWorkspaceActivity}=await import('../../server/workspace-activity.mjs');
const {callCodeForestTool,codeForestTools}=await import('../../server/codeforest-api.mjs');
const {stateRoot}=await import('../../server/coding.mjs');

function repo(prefix){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  return root;
}
function seed(root,repositoryId,requestId,threadId){
  const handoff={version:1,id:requestId,repositoryId,coderId:'deepseek',requestId,threadId,
    baseline:{head:'a'.repeat(40),branch:'main'},final:{head:'b'.repeat(40),branch:'main'},
    finalResponse:'Old answer',completedAt:'2026-12-25T10:00:00.000Z'};
  new ReviewHandoffs(root,repositoryId).create(handoff);
  recordTestEvidence(root,repositoryId,{state:'completed',head:'b'.repeat(40),branch:'main',paths:['old.test.ts'],
    summary:{total:1,passed:1,failed:0,skipped:0},cases:[],incomplete:false,completedAt:'2026-12-25T11:00:00.000Z'});
  publishWorkspaceActivity(root,{id:threadId,label:'Old coder'},{available:true,commands:[
    {id:'old-tool',name:'read_file',command:'read old.ts',state:'complete',startedAt:1,endedAt:2,output:'ok'}],
    messages:[{id:'old-message',kind:'user',title:'Old request',text:'Old request',at:1}],active:0});
}

test('the provider reset drops receipts, review handoffs, test evidence and in-memory session state',async t=>{
  const root=repo('cf-reset-provider-');
  const binding=register(root,'Reset provider fixture','development');
  const destination=new Destination(binding);
  t.after(()=>{try{destination.close();}catch{}fs.rmSync(root,{recursive:true,force:true});});
  const requestId=randomUUID(),threadId='session-old';
  destination.store.reserve({repositoryId:binding.repositoryId,coderId:'deepseek',threadId,requestId,state:'completed',prompt:'Old request'});
  destination.store.update({...destination.store.get(requestId),finalResponse:'Old answer'});
  destination.store.recordTest(requestId,{state:'completed',summary:{total:1,passed:1,failed:0,skipped:0}},true);
  seed(root,binding.repositoryId,requestId,threadId);
  const directory=stateRoot(root,binding.repositoryId);
  fs.writeFileSync(path.join(directory,'thread.json'),'{"threadId":"old"}');
  destination.tests.set(requestId,{state:'completed'});
  destination.deepseek.current={requestId};
  destination.deepseek.sessionId=threadId;

  const result=await destination.local('reset');
  assert.equal(result.repositoryId,binding.repositoryId);
  assert.equal(result.cleared.requests,1);
  assert.equal(result.cleared.verification,1);
  assert.equal(result.cleared.reviews,1);
  assert.equal(result.cleared.testEvidence,1);
  assert.equal(result.cleared.otherFiles,3);
  assert.equal(destination.store.list(threadId).length,0);
  assert.equal(destination.store.latestTest(),null);
  assert.equal(new ReviewHandoffs(root,binding.repositoryId).latest(),null);
  assert.deepEqual(listTestEvidence(root,binding.repositoryId),[]);
  assert.equal(fs.existsSync(path.join(directory,'thread.json')),false);
  assert.equal(fs.existsSync(path.join(directory,'reviews')),false);
  assert.equal(destination.tests.size,0);
  assert.equal(destination.deepseek.current,null);
  assert.equal(destination.deepseek.sessionId,null);
  assert.equal(fs.existsSync(path.join(directory,'requests.sqlite')),true);
});

test('start_codeforest_session is an MCP tool that drops all session data for one repository only',async t=>{
  const root=repo('cf-reset-mcp-'),other=repo('cf-reset-other-');
  const binding=register(root,'Reset MCP fixture','development');
  const otherBinding=register(other,'Other fixture','development');
  const requestId=randomUUID(),otherRequestId=randomUUID();
  const destination=new Destination(binding);
  const otherDestination=new Destination(otherBinding);
  t.after(()=>{
    try{destination.close();}catch{}
    try{otherDestination.close();}catch{}
    fs.rmSync(root,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true});
  });
  destination.store.reserve({repositoryId:binding.repositoryId,coderId:'deepseek',threadId:'session-old',requestId,state:'completed',prompt:'Old request'});
  seed(root,binding.repositoryId,requestId,'session-old');
  otherDestination.store.reserve({repositoryId:otherBinding.repositoryId,coderId:'deepseek',threadId:'session-other',requestId:otherRequestId,state:'completed',prompt:'Other request'});
  seed(other,otherBinding.repositoryId,otherRequestId,'session-other');

  const entry=codeForestTools.find(([name])=>name==='start_codeforest_session');
  assert.ok(entry,'the shared MCP catalog exposes start_codeforest_session');
  assert.match(entry[1],/Start a new CodeForest session/);
  assert.match(entry[1],/new coder calls this first/);
  assert.deepEqual(Object.keys(entry[2]),['repo']);

  const result=await callCodeForestTool('start_codeforest_session',{repo:root});
  assert.equal(result.repositoryId,binding.repositoryId);
  assert.equal(result.started,true);
  assert.equal(result.cleared.requests,1);
  assert.equal(result.cleared.reviews,1);
  assert.equal(result.cleared.testEvidence,1);
  assert.equal(result.cleared.activitySources,1);
  assert.equal(getWorkspaceActivity(root),null);
  assert.equal(destination.store.list('session-old').length,0);
  assert.equal(new ReviewHandoffs(root,binding.repositoryId).latest(),null);
  assert.deepEqual(listTestEvidence(root,binding.repositoryId),[]);

  assert.equal(otherDestination.store.list('session-other').length,1);
  assert.equal(new ReviewHandoffs(other,otherBinding.repositoryId).latest().id,otherRequestId);
  assert.equal(listTestEvidence(other,otherBinding.repositoryId).length,1);
  assert.equal(getWorkspaceActivity(other).commands.length,1);
  assert.equal(clearWorkspaceActivity(other),1);
  assert.equal(getWorkspaceActivity(other),null);
});

test.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
