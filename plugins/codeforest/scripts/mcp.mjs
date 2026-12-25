// Entity: Agent Integration
// Relationship: Serves the Codex stdio transport and forwards the live CodeForest tool catalog to the shared workspace.
import {createInterface} from 'node:readline';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const origin='http://127.0.0.1:5288/api/codeforest';
const start=fileURLToPath(new URL('./launch.mjs',import.meta.url));
let launching;
function launch(){
  launching??=promisify(execFile)(process.execPath,[start],{windowsHide:true,timeout:120000}).finally(()=>{launching=null;});
  return launching;
}
async function ready(){
  try{
    const res=await fetch(origin+'/health',{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!res.ok||(await res.json()).product!=='CodeForest')throw Error('Port 5288 is not CodeForest.');
  }catch(e){
    if(e.cause?.code!=='ECONNREFUSED'&&e.name!=='TimeoutError')throw e;
    await launch();
  }
}
async function upstream(method,params){
  await ready();
  const response=await fetch(origin+'/mcp',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(230000)});
  const json=await response.json();
  if(!response.ok||json.error||!json.result)throw Error('CodeForest service unavailable.');
  return json.result;
}
const send=out=>process.stdout.write(JSON.stringify(out)+'\n');
async function dispatch(m){
  if(m.id===undefined)return;
  const reply=result=>send({jsonrpc:'2.0',id:m.id,result});
  if(m.method==='initialize'){
    void launch().catch(()=>console.error('CodeForest startup was not ready. Check local plugin status.'));
    return reply({protocolVersion:['2025-11-25','2025-06-18','2025-03-26'].includes(m.params?.protocolVersion)?m.params.protocolVersion:'2025-03-26',
      serverInfo:{name:'codeforest',version:'0.1.0'},capabilities:{tools:{}},instructions:'Use the codeforest skill. Supply the absolute Git worktree root as repo. Show the proposal, confirm in chat and finish with live Git and test review.'});
  }
  if(m.method==='ping')return reply({});
  if(m.method==='tools/list'){
    try{return reply({tools:(await upstream('tools/list')).tools||[]});}
    catch{return send({jsonrpc:'2.0',id:m.id,error:{code:-32000,message:'CodeForest service unavailable.'}});}
  }
  if(m.method!=='tools/call')return send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Unknown method'}});
  const repo=m.params?.arguments?.repo;
  if(typeof repo!=='string'||!path.isAbsolute(repo))return reply({isError:true,content:[{type:'text',text:'Supply the absolute Git worktree root.'}]});
  try{return reply(await upstream('tools/call',m.params));}
  catch{return reply({isError:true,content:[{type:'text',text:'Start CodeForest or check CODEFOREST_HOME and the service on 127.0.0.1:5288.'}]});}
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{
  try{void dispatch(JSON.parse(line));}catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}});}
});
