// Entity: Agent Integration
// Relationship: Verifies the provider has one DeepSeek coder, no Codex session takeover, and keeps durable receipts under the worktree.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cf-provider-'));
const connections=path.join(temp,'connections');
fs.mkdirSync(connections,{recursive:true});
process.env.CODEFOREST_CONNECTION_DIR=connections;
const {repositoryIdentity}=await import('../../server/coding.mjs');
const {Destination,contract,register}=await import('../../server/provider.mjs');
const {Receipts}=await import('../../server/receipts.mjs');
const {recordSavedPath}=await import('../../server/knowledge.mjs');
const {callCodeForestTool}=await import('../../server/codeforest-api.mjs');
const {listTestEvidence}=await import('../../server/test-evidence.mjs');

test('the provider exposes only the DeepSeek coder and rejects retired Codex message controls',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-receipts-'));
  const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost','-c','commit.gpgsign=false',...args],{encoding:'utf8',windowsHide:true}).trim();
  git('init','-q','-b','main');
  fs.writeFileSync(path.join(root,'file.ts'),'export const n=1;');
  recordSavedPath(root,'file.ts');
  git('add','file.ts');git('commit','-qm','Start');
  const repositoryId=randomUUID();
  const scopes=[...new Set(Object.values(contract).flatMap(entry=>entry.scope))];
  const binding={root,repositoryId,identity:repositoryIdentity(root),write:true,managed:false,scopes};
  const d=new Destination(binding);
  t.after(()=>{try{d.close();}catch{}fs.rmSync(root,{recursive:true,force:true});});
  await assert.rejects(d.invoke('read_source',{repositoryId,file:'../outside'}),/path_unavailable/);
  assert.match((await d.invoke('read_source',{repositoryId,file:'file.ts'})).content,/const n/);
  const connected=await d.invoke('connected_coder',{repositoryId});
  assert.deepEqual(connected.coders.map(coder=>coder.coderId),['deepseek']);
  assert.equal(connected.coders[0].reason,'dsh_bridge_unavailable');
  assert.equal(connected.reviewAssignment,null);
  assert.deepEqual(contract.submit_prompt.inputSchema.properties.coderId.enum,['deepseek']);
  await assert.rejects(d.invoke('submit_prompt',{repositoryId,coderId:'codex',threadId:'old',requestId:randomUUID(),
    expectedHead:'a'.repeat(40),expectedBranch:'main',prompt:'No takeover',approved:true}),/invalid_arguments/);
  await assert.rejects(d.invoke('submit_prompt',{repositoryId,coderId:'deepseek',threadId:'session-fixture',requestId:randomUUID(),
    expectedHead:'a'.repeat(40),expectedBranch:'main',prompt:'Read only?',approved:true,mode:'message'}),/read_only_message_unsupported/);
  await assert.rejects(d.local('threads'),/unsupported_action/);
});

test('receipts persist across a reopened store and stay scoped to their thread',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-store-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const repositoryId=randomUUID(),threadId=randomUUID(),requestId=randomUUID();
  const dir=path.join(root,'.git','codeforest',repositoryId);
  fs.mkdirSync(dir,{recursive:true});
  const first=new Receipts(dir);
  first.reserve({repositoryId,coderId:'deepseek',threadId,requestId,state:'submitted',prompt:'Read the fixture',files:['file.ts'],tests:[]});
  first.update({...first.get(requestId),state:'completed',finalResponse:'Real answer'});
  first.close();
  const reopened=new Receipts(dir);
  assert.equal(reopened.list(threadId)[0].requestId,requestId);
  assert.equal(reopened.list(threadId)[0].coderId,'deepseek');
  assert.equal(reopened.list(randomUUID()).length,0);
  assert.equal(reopened.get(requestId).finalResponse,'Real answer');
  reopened.close();
});

test('an explicitly granted non-Git folder supports connector reads without broadening its grant',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-plain-grant-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'plain.ts'),'export const value = 7;\n');
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({scripts:{test:'node --test'}}));
  fs.writeFileSync(path.join(root,'plain.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('plain',()=>assert.equal(7,7));\n");
  recordSavedPath(root,'plain.ts');
  recordSavedPath(root,'plain.test.mjs');
  const binding=register(root,'Plain folder','inspect');
  assert.equal(binding.write,false);
  const destination=new Destination(binding);
  try{
    assert.match((await destination.invoke('read_source',{repositoryId:binding.repositoryId,file:'plain.ts'})).content,/value = 7/);
    await assert.rejects(destination.invoke('read_source',{repositoryId:binding.repositoryId,file:'../outside.ts'}),/path_unavailable/);
    const parentTestContext=process.env.NODE_TEST_CONTEXT;delete process.env.NODE_TEST_CONTEXT;
    let result;
    try{result=await callCodeForestTool('run_tests',{repo:root,paths:['plain.test.mjs'],timeoutMs:30000});}
    finally{if(parentTestContext!==undefined)process.env.NODE_TEST_CONTEXT=parentTestContext;}
    assert.equal(result.summary.failed,0);
    const evidence=listTestEvidence(root,binding.repositoryId)[0];
    assert.equal(evidence.summary.passed,1,JSON.stringify(result));assert.equal(evidence.head,null);
    const review=await callCodeForestTool('review_change',{repo:root});
    assert.equal(review.recordedTests[0].summary.passed,1);
    assert.equal(fs.existsSync(path.join(root,'.git')),false);
  }finally{destination.close();}
});
