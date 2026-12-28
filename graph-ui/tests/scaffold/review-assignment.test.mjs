// Entity: Change Review
// Relationship: Verifies Codex can pick up a completed DeepSeek review handoff through the portable CodeForest MCP route.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cf-review-pickup-'));
const connections=path.join(temp,'connections'),root=path.join(temp,'repo');
fs.mkdirSync(connections,{recursive:true});fs.mkdirSync(root);
execFileSync('git',['init','-q',root],{windowsHide:true});
fs.writeFileSync(path.join(root,'readme.txt'),'fixture\n');
execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost','-c','commit.gpgsign=false',
  'add','readme.txt'],{windowsHide:true});
execFileSync('git',['-C',root,'-c','user.name=Fixtures','-c','user.email=fixture@localhost','-c','commit.gpgsign=false',
  'commit','-qm','Start'],{windowsHide:true});
const actualHead=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();
process.env.CODEFOREST_CONNECTION_DIR=connections;
const {ReviewHandoffs}=await import('../../server/review-handoffs.mjs');
const {listTestEvidence}=await import('../../server/test-evidence.mjs');
const {codeForestApi,callCodeForestTool}=await import('../../server/codeforest-api.mjs');
const {Destination}=await import('../../server/provider.mjs');
const {repositoryIdentity}=await import('../../server/coding.mjs');
const {recordSavedPath}=await import('../../server/knowledge.mjs');
const repositoryId=randomUUID(),requestId=randomUUID();
fs.writeFileSync(path.join(connections,'repositories.json'),JSON.stringify([
  {repositoryId,root:fs.realpathSync.native(root),enabled:true,write:true,managed:false,scopes:[],tokenFile:''},
]));
new ReviewHandoffs(root,repositoryId).create({version:1,id:requestId,repositoryId,coderId:'deepseek',requestId,
  threadId:'session-fixture',goal:{id:'goal-fixture',revision:2,objective:'Review the fixture',phase:'complete'},
  prompt:'Finish the fixture',finalResponse:'Done',baseline:{head:'a'.repeat(40),branch:'main'},
  final:{head:'b'.repeat(40),branch:'main',headChanged:true},scope:{files:['file.ts'],tests:['file.test.ts'],preserve:[]},
  verification:{state:'not_recorded',reason:'no_matching_test_run'},completedAt:'2026-12-25T11:00:00.000Z'});

test('review_assignment is a read-only MCP read and returns the latest frozen handoff',async t=>{
  let middleware=()=>{};
  const server=http.createServer((req,res)=>middleware(req,res,()=>{res.statusCode=404;res.end('not found');}));
  codeForestApi().configureServer({httpServer:server,middlewares:{use(handler){middleware=handler;}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const base='http://127.0.0.1:'+server.address().port;
  const rpc=async(method,params)=>(await (await fetch(base+'/api/codeforest/mcp',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json()).result;
  const listed=await rpc('tools/list',{});
  const tool=listed.tools.find(entry=>entry.name==='review_assignment');
  assert.deepEqual(tool.annotations,{readOnlyHint:true,destructiveHint:false});
  const result=await rpc('tools/call',{name:'review_assignment',arguments:{repo:root}});
  assert.equal(result.isError,undefined);
  const value=JSON.parse(result.content[0].text);
  assert.equal(value.available,true);
  assert.equal(value.assignment.id,requestId);
  assert.equal(value.assignment.goal.revision,2);
  assert.equal(value.assignment.baseline.head,'a'.repeat(40));
  assert.equal(value.assignment.final.head,'b'.repeat(40));
  assert.deepEqual(value.assignment.findings,[]);
  const publisher=listed.tools.find(entry=>entry.name==='publish_review_findings');
  assert.deepEqual(publisher.annotations,{readOnlyHint:false,destructiveHint:false});
  assert.equal(publisher.inputSchema.properties.findings.type,'array');
  const published=await rpc('tools/call',{name:'publish_review_findings',arguments:{repo:root,assignmentId:requestId,
    reviewer:'independent-reviewer',summary:'Two actionable findings',findings:[
      {severity:'P1',title:'First finding',summary:'Fix the first issue',file:'file.ts',line:8},
      {severity:'P2',title:'Second finding',summary:'Check the second issue'},
    ]}});
  assert.equal(published.isError,undefined);
  const publishedValue=JSON.parse(published.content[0].text);
  assert.equal(publishedValue.published,true);
  assert.equal(publishedValue.findings.length,2);
  const reread=JSON.parse((await rpc('tools/call',{name:'review_assignment',arguments:{repo:root,assignmentId:requestId}})).content[0].text);
  assert.equal(reread.assignment.findings[0].title,'First finding');
  assert.equal(reread.assignment.findings[1].severity,'P2');
  assert.equal(reread.assignment.findingsSummary,'Two actionable findings');
  const unknown=await rpc('tools/call',{name:'publish_review_findings',arguments:{repo:root,assignmentId:randomUUID(),findings:[{title:'Unknown assignment'}]}});
  assert.equal(unknown.isError,true);assert.match(unknown.content[0].text,/assignment_not_found/);
  const binding={repositoryId,root:fs.realpathSync.native(root),label:'Fixture',enabled:true,
    identity:repositoryIdentity(root),scopes:['metadata.read','coding.read'],write:true,managed:false};
  const destination=new Destination(binding);
  try{
    const connected=await destination.invoke('connected_coder',{repositoryId});
    assert.equal(connected.reviewAssignment.id,requestId);
    assert.equal(connected.reviewAssignment.findings[0].title,'First finding');
    assert.equal(connected.reviewAssignment.findingsReviewer,'independent-reviewer');
    const local=await destination.localState();
    assert.equal(local.review.findings[1].title,'Second finding');
  }finally{destination.close();}
  const missing=await rpc('tools/call',{name:'review_assignment',arguments:{repo:root,assignmentId:randomUUID()}});
  assert.equal(JSON.parse(missing.content[0].text).available,false);
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'review-fixture',type:'module',scripts:{test:'node --test'}}));
  fs.writeFileSync(path.join(root,'sample.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('fixture',()=>assert.equal(1,1));\n");
  recordSavedPath(root,'sample.test.mjs');
  const ran=await callCodeForestTool('run_tests',{repo:root,paths:['sample.test.mjs'],timeoutMs:30000});
  assert.equal(ran.summary.failed,0);
  const evidence=listTestEvidence(root,repositoryId);
  assert.equal(evidence[0].state,'completed');
  assert.equal(evidence[0].paths[0],'sample.test.mjs');
  assert.equal(evidence[0].head,null);
});
