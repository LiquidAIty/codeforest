// Entity: Agent Integration
// Relationship: Verifies loopback host origins and the shared MCP catalog consumed by Codex and DeepSeek Harness.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {codeForestApi} from '../../server/codeforest-api.mjs';

async function start(t){
  let middleware=()=>{};
  const server=http.createServer((req,res)=>middleware(req,res,()=>{
    res.statusCode=404;
    res.end('not found');
  }));
  codeForestApi().configureServer({
    httpServer:server,
    middlewares:{use(handler){middleware=handler;}},
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('accepts the native Harness desktop origin and keeps the standalone browser origin',async t=>{
  const base=await start(t);
  for(const origin of ['dsh-app://app',base]){
    const response=await fetch(base+'/api/codeforest/health',{headers:{Origin:origin}});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('access-control-allow-origin'),origin);
  }
  const preflight=await fetch(base+'/api/codeforest/editor',{
    method:'OPTIONS',
    headers:{Origin:'dsh-app://app','Access-Control-Request-Method':'POST'},
  });
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),'dsh-app://app');
});

test('rejects unrelated origins without reflecting them',async t=>{
  const base=await start(t);
  const response=await fetch(base+'/api/codeforest/health',{headers:{Origin:'https://example.invalid'}});
  assert.equal(response.status,403);
  assert.equal(response.headers.get('access-control-allow-origin'),null);
  assert.deepEqual(await response.json(),{error:'Unrecognized workspace origin'});
});

test('both host routes advertise read tools, graph effects and test execution accurately',async t=>{
  const base=await start(t);
  for(const prefix of ['codeforest','deepgraph']){
    const response=await fetch(`${base}/api/${prefix}/mcp`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'}),
    });
    assert.equal(response.status,200);
    const {result}=await response.json();
    const hints=Object.fromEntries(result.tools.map(tool=>[tool.name,tool.annotations]));
    assert.equal(Object.values(hints).every(value=>typeof value?.readOnlyHint==='boolean'&&typeof value.destructiveHint==='boolean'),true);
    for(const name of ['get_selection','git_diff','get_file_context']){
      assert.deepEqual(hints[name],{readOnlyHint:true,destructiveHint:false});
    }
    for(const name of ['search_cbm','read_source']){
      assert.deepEqual(hints[name],{readOnlyHint:false,destructiveHint:false});
    }
    for(const name of ['focus_files','run_tests']){
      assert.deepEqual(hints[name],{readOnlyHint:false,destructiveHint:true});
    }
  }
});

test('local Codex hook events feed Activity without allowing a browser origin',async t=>{
  const base=await start(t);
  const repo=realpathSync(execFileSync('git',['-C',process.cwd(),'rev-parse','--show-toplevel'],{encoding:'utf8'}).trim());
  const path='/api/codeforest/activity/hooks';
  const denied=await fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},
    body:JSON.stringify({repo})});
  assert.equal(denied.status,403);
  const started=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({repo,cwd:repo,toolUseId:'test:hook-1',tool:'shell',phase:'start',command:'git status'})});
  assert.equal(started.status,202);
  let work=(await (await fetch(`${base}/api/codeforest/activity?repo=${encodeURIComponent(repo)}`)).json()).work;
  assert.equal(work.available,true);
  assert.deepEqual(work.commands.map(({command,state})=>({command,state})),[{command:'git status',state:'running'}]);
  await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({repo,toolUseId:'test:hook-1',tool:'shell',phase:'end'})});
  work=(await (await fetch(`${base}/api/codeforest/activity?repo=${encodeURIComponent(repo)}`)).json()).work;
  assert.equal(work.active,0);
  assert.equal(work.commands.at(-1).state,'complete');
});
