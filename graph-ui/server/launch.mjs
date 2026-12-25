// Entity: Application Startup
// Relationship: Reuses the local CodeForest service or starts it for the selected checkout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { repositoryFor } from './active-repo.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const repo = process.argv[2] ? repositoryFor(process.argv[2]) : '';
if (process.argv[2] && !repo) throw new Error('Select a Git repository or worktree.');
const origin = 'http://127.0.0.1:5288';
const url = new URL(origin);
if (repo) url.searchParams.set('repo', repo);
async function ready() {
  try {
    const response = await fetch(origin + '/api/codeforest/health', { signal: AbortSignal.timeout(6000),redirect:'error' });
    const data=await response.json();
    if (!response.ok || data.product !== 'CodeForest'||data.host!=='node'||!Number.isInteger(data.pid)) throw new Error('Another service occupies port 5288.');
    return true;
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false;
    if (error.name==='TimeoutError'||['ECONNRESET','UND_ERR_SOCKET'].includes(error.cause?.code))return null;
    throw error;
  }
}
// The shared monitor is installed only on a workstation paired to the authenticated gateway.
const state=process.env.CODEFOREST_CONNECTION_DIR||path.join(process.env.LOCALAPPDATA||
  path.join(os.homedir(),'.local','share'),'CodeForest','connections');
function read(name,defaultValue){
  try{return JSON.parse(fs.readFileSync(path.join(state,name),'utf8'));}catch{return defaultValue;}
}
function startDetached(exe,args,cwd){
  const child=spawn(exe,args,{cwd,stdio:'ignore',windowsHide:true,detached:true,env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}});
  child.on('error',()=>console.error('Optional workspace service unavailable.'));
  child.unref();
}
const node=process.env.DSH_NODE_EXECUTABLE||process.execPath;
async function ensureProvider(){
  const gateway=read('gateway.json',{});
  if(gateway.version===1&&gateway.enabled===true&&typeof gateway.root==='string'&&path.isAbsolute(gateway.root)){
    const python=path.join(gateway.root,'apps','python-models','.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
    const script=path.join(gateway.root,'scripts','shared_connection.py');
    if(fs.existsSync(python)&&fs.existsSync(script)){
      startDetached(python,['-B',script,'start','--codeforest'],gateway.root);
      return;
    }
  }
  // A standalone checkout can still start its local provider without a web account.
  const rows=read('repositories.json',[]);
  if(!Array.isArray(rows)||!rows.some(b=>b.enabled))return;
  try{
    const r=await fetch('http://127.0.0.1:5292/mcp',{method:'HEAD',signal:AbortSignal.timeout(4000),redirect:'error'});
    if(r.status!==403)console.error('Another process may occupy the private provider port.');
  }catch(e){
    if(e.cause?.code==='ECONNREFUSED')startDetached(node,['server/provider.mjs','serve'],root);
    else console.error('Local coding provider did not respond.');
  }
}
async function acquire(){
  fs.mkdirSync(state,{recursive:true,mode:0o700});
  const name=path.join(state,'workspace.lock');
  for(let i=0;i<320;i++){
    try{
      const fd=fs.openSync(name,'wx',0o600);
      fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
      return ()=>{if(fs.readFileSync(name,'utf8')===String(process.pid))fs.unlinkSync(name);};
    }catch(e){
      if(e.code!=='EEXIST')throw e;
      try{
        const pid=Number(fs.readFileSync(name,'utf8'));
        if(Number.isInteger(pid)&&pid>0)process.kill(pid,0);
        else if(Date.now()-fs.statSync(name).mtimeMs>10000)fs.unlinkSync(name);
      }catch(err){if(err.code==='ESRCH')try{fs.unlinkSync(name);}catch{/* concurrent owner */}}
      await wait(250);
    }
  }
  throw Error('Timed out waiting for the local workspace launcher.');
}
const release=await acquire();
try{
  await ensureProvider();
  const deadline=Date.now()+75000;
  let child,delay=300;
  for(;;){
    const status=await ready();
    if(status===true)break;
    if(status===false&&!child){
      const args=fs.existsSync(path.join(root,'release.json'))?['server/workspace.mjs',...(repo?[repo]:[])]:
        ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5288','--strictPort'];
      child=spawn(node,args,{
        cwd:root,stdio:'ignore',windowsHide:true,detached:true,env:{...process.env,GIT_OPTIONAL_LOCKS:'0'},
      });
      child.unref();
    }
    if(Date.now()>=deadline)throw Error(status===null
      ?'The workspace on 5288 is busy. It was left running.'
      :'CodeForest did not become ready. Check Node and graph-ui dependencies.');
    await wait(delay);
    delay=Math.min(delay*2,3000);
  }
}finally{release();}
console.log(url.href);
