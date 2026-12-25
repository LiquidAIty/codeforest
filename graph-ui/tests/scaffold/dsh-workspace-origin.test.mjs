// Entity: Agent Integration
// Relationship: Verifies the loopback API accepts the native Harness desktop origin while rejecting unrelated origins.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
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
