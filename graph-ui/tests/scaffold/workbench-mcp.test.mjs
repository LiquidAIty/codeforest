// Entity: Agent Integration
// Relationship: Verifies the MCP App entrypoint and repository-scoped workspace reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-mcp-app-'));
const root=path.join(temp,'repo');
fs.mkdirSync(root);
process.env.CODEFOREST_CONNECTION_DIR=path.join(temp,'connections');
const {provider,register}=await import('../../server/provider.mjs');
const {recordSavedPath}=await import('../../server/knowledge.mjs');
const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Test','-c','user.email=test@example.invalid',
  '-c','commit.gpgsign=false',...args],{encoding:'utf8',windowsHide:true});
git('init','-q','-b','main');
fs.writeFileSync(path.join(root,'visible.ts'),'// Entity: Example\n// Relationship: Example source.\nexport const value = 1;\n');
fs.writeFileSync(path.join(root,'.env'),'not for the app');
recordSavedPath(root,'visible.ts');
git('add','visible.ts');git('commit','-qm','Initial');

test('the MCP App uses the repository grant and exposes a thread entrypoint',async t=>{
  const binding=register(root,'Fixture','inspect');
  const server=provider({port:0});
  await once(server,'listening');
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(temp,{recursive:true,force:true});
  });
  const endpoint='http://127.0.0.1:'+server.address().port+'/mcp';
  const token=fs.readFileSync(binding.tokenFile,'utf8').trim();
  async function rpc(method,params={},authorized=true) {
    const response=await fetch(endpoint,{method:'POST',headers:{
      'content-type':'application/json',...(authorized?{authorization:'Bearer '+token}:{}),
    },body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    return {status:response.status,body:await response.json()};
  }
  assert.equal((await rpc('tools/list',{},false)).status,401);
  const tools=(await rpc('tools/list')).body.result.tools;
  const open=tools.find(tool=>tool.name==='open_codeforest');
  assert.deepEqual(open._meta['openai/ui'].entrypoints,[{type:'thread'}]);
  const uri=open._meta.ui.resourceUri;
  assert.equal((await rpc('tools/call',{name:'open_codeforest',arguments:{}})).body.result.isError,undefined);
  const resource=(await rpc('resources/read',{uri})).body.result.contents[0];
  assert.equal(resource.mimeType,'text/html;profile=mcp-app');
  assert.match(resource.text,/CodeForest/);
  async function read(resource,query={}) {
    return (await rpc('tools/call',{name:'codeforest_workspace_read',arguments:{resource,query}})).body.result;
  }
  assert.equal((await read('repo')).structuredContent.root,binding.repositoryId);
  assert.match((await read('editor',{file:'visible.ts'})).structuredContent.content,/export const value/);
  assert.equal((await read('editor',{file:'../outside.ts'})).isError,true);
  assert.equal((await read('editor',{file:'.env'})).isError,true);
  assert.equal((await read('editor',{file:'visible.ts',repo:'other'})).isError,true);
  assert.equal((await read('shell',{command:'whoami'})).isError,true);
});
