// Entity: Change Review
// Relationship: Verifies immutable review handoffs are private, listable and never overwritten after completion.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ReviewHandoffs} from '../../server/review-handoffs.mjs';
import {listTestEvidence,recordedTestEvidence,recordTestEvidence} from '../../server/test-evidence.mjs';

test('review handoffs keep the first frozen baseline and return the newest completed handoff',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-review-handoff-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const repositoryId=randomUUID(),store=new ReviewHandoffs(root,repositoryId);
  const first=randomUUID(),second=randomUUID();
  const make=(id,completedAt)=>({version:1,id,repositoryId,coderId:'deepseek',requestId:id,threadId:'session-fixture',
    baseline:{head:'a'.repeat(40),branch:'main'},final:{head:'b'.repeat(40),branch:'main'},
    finalResponse:'answer',completedAt});
  store.create(make(first,'2026-12-25T10:00:00.000Z'));
  assert.equal(store.create({...make(first,'2026-12-25T12:00:00.000Z'),finalResponse:'rewritten'}).finalResponse,'answer');
  store.create(make(second,'2026-12-25T11:00:00.000Z'));
  assert.equal(store.latest().id,second);
  assert.deepEqual(store.list().map(entry=>entry.id),[second,first]);
  assert.equal(store.get(first).baseline.head,'a'.repeat(40));
  assert.throws(()=>store.get('../outside'),/invalid_review/);
  const file=path.join(root,'.git','codeforest',repositoryId,'reviews',first+'.json');
  assert.equal(fs.lstatSync(file).isFile(),true);
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).id,first);
});

test('normal test evidence records the tested revision, paths and latest outcome',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-test-evidence-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const repositoryId=randomUUID(),old='a'.repeat(40),current='b'.repeat(40);
  recordTestEvidence(root,repositoryId,{state:'completed',head:old,branch:'main',paths:['old.test.ts'],
    summary:{total:1,passed:1,failed:0,skipped:0},cases:[],incomplete:false,completedAt:'2026-12-25T10:00:00.000Z'});
  recordTestEvidence(root,repositoryId,{state:'completed',head:current,branch:'main',paths:['new.test.ts'],
    summary:{total:2,passed:1,failed:1,skipped:0},cases:[{file:'new.test.ts',name:'fails',status:'failed'}],incomplete:false,completedAt:'2026-12-25T11:00:00.000Z'});
  assert.equal(listTestEvidence(root,repositoryId).length,2);
  const matching=recordedTestEvidence(root,repositoryId,current);
  assert.equal(matching.head,current);
  assert.deepEqual(matching.paths,['new.test.ts']);
  assert.equal(matching.summary.failed,1);
  recordTestEvidence(root,repositoryId,{state:'failed',head:current,branch:'main',paths:['new.test.ts'],completedAt:'2026-12-25T12:00:00.000Z'});
  assert.equal(recordedTestEvidence(root,repositoryId,current).state,'failed');
});
