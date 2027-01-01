// Entity: Relationship Exploration
// Relationship: Reads existing CBM index data without managing its lifecycle.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';

const projects=new Map();
const canonical=root=>{let resolved;try{resolved=fs.realpathSync.native(path.resolve(root));}catch{resolved=path.resolve(root);}return process.platform==='win32'?resolved.toLowerCase():resolved;};

let connection;
function client(){
  if(connection&&!connection.stopped)return connection;
  const child=spawn(process.env.CODEGRAPH_CLI||'codebase-memory-mcp',[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  const pending=new Map();let sequence=0,stopped=false;
  const send=message=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
  const close=(error=new Error('Code Based Memory connection closed.'))=>{
    if(stopped)return;stopped=true;child.stdin.end();
    for(const task of pending.values())task.reject(error);pending.clear();
  };
  child.once('error',error=>close(new Error(error.code==='ENOENT'?'Code Based Memory is unavailable.':error.message)));
  child.once('exit',()=>close());child.stdin.on('error',close);
  createInterface({input:child.stdout}).on('line',line=>{
    let message;try{message=JSON.parse(line);}catch{return;}
    if(message.method==='roots/list'){send({id:message.id,result:{roots:[]}});return;}
    const task=pending.get(message.id);if(!task)return;pending.delete(message.id);
    if(message.error)task.reject(new Error(message.error.message));else task.resolve(message.result);
  });
  const request=(method,params)=>{
    if(stopped)return Promise.reject(new Error('Code Based Memory connection closed.'));
    const id=++sequence;
    const timer=setTimeout(()=>close(new Error('Code Based Memory request timed out.')),45000);
    return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});send({id,method,params});}).finally(()=>clearTimeout(timer));
  };
  const initialized=request('initialize',{protocolVersion:'2025-03-26',clientInfo:{name:'CodeForest',version:'1'},capabilities:{}})
    .then(()=>send({method:'notifications/initialized'}));
  connection={request,initialized,close,get stopped(){return stopped;}};
  return connection;
}

// One shared connection handles the existing read-only CBM tools.
async function callCbm(name,parameters={}){
  const current=client();await current.initialized;
  const result=await current.request('tools/call',{name,arguments:parameters});
  if(result.isError)throw Error(String(result.content?.[0]?.text||'Code Based Memory request failed.').slice(0,400));
  if(result.structuredContent)return result.structuredContent;
  const text=result.content?.[0]?.text||'';
  try{return JSON.parse(text);}catch{return text;}
}

async function findProject(root){
  const key=canonical(root),cached=projects.get(key);
  if(cached)return cached;
  for(let offset=0;;){
    const page=await callCbm('list_projects',{format:'json',offset,limit:100});
    const found=page.projects.find(item=>item.root_path&&canonical(item.root_path)===key);
    if(found){projects.set(key,found.name);return found.name;}
    if(!page.has_more||!page.projects.length)return undefined;
    offset+=page.projects.length;
  }
}

export async function openIndex(root){
  const key=canonical(root);
  const project=await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Initialize it with CBM.');
  const result=await callCbm('index_status',{project,format:'json',diagnostics:'none'});
  if(!result.root_path||canonical(result.root_path)!==key)throw Error('CodeGraph returned a different repository.');
  const {status,indexed_at,nodes,edges}=result;
  return {project,status,indexed_at,nodes,edges};
}

export function releaseIndexes(){projects.clear();connection?.close();connection=undefined;}

/** Read indexed file nodes without indexing or registering a watcher. */
export async function indexedFiles(root){
  const project=await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Initialize it with CBM.');
  const files=[];let cursor;
  do{
    const page=await callCbm('query_graph',{project,query:'MATCH (f:File) RETURN f.file_path',format:'json',max_rows:5000,max_output_tokens:100000,...(cursor?{cursor}:{})});
    for(const row of page.rows||[])if(typeof row[0]==='string')files.push(row[0]);
    cursor=page.next_cursor;
    if(page.has_more&&!cursor)throw Error('CBM file inventory is incomplete.');
  }while(cursor);
  return files;
}

/** Reindex the selected worktree through Codebase Memory's index_repository tool and drop cached discovery. */
export async function refreshIndex(root,mode='full'){
  const key=canonical(root);
  if(!['full','moderate','fast'].includes(mode))throw Error('invalid_index_mode');
  projects.delete(key);
  try{
    const {stdout}=await promisify(execFile)(process.env.CODEGRAPH_CLI||'codebase-memory-mcp',
      ['cli','--json','index_repository','--repo-path',root,'--mode',mode],
      {windowsHide:true,maxBuffer:16*1024*1024,timeout:900000});
    let value;try{value=JSON.parse(stdout);}catch{value={text:String(stdout).slice(0,8000)};}
    return value;
  }finally{projects.delete(key);}
}
// Results come from CodeGraph's structured tool output. Only the active view receives file and symbol references.
export async function searchIndex(root, {query,mode='code',limit=50,offset=0,direction}) {
  query=String(query||'').trim();
  if(!query) throw new Error('missing_query');
  const project=await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Initialize it with CBM.');
  const client={call:callCbm};
  const pageSize=Math.max(1, Math.min(500,Math.floor(Number(limit)||50)));
  const start=Math.max(0, Math.floor(Number(offset)||0));
  if(direction){
    if(!['inbound','outbound','both'].includes(direction))throw Error('Invalid direction');
    const trace=await client.call('trace_path',{project,function_name:query,direction,depth:1,include_tests:true,format:'json',max_output_tokens:5000});
    const names=rows=>(Array.isArray(rows)?rows:[]).slice(0,60).map(row=>String(row.qn||row.qualified_name||row[0]||'').slice(0,500)).filter(Boolean);
    return {matches:[],trace:{callers:names(trace.callers),callees:names(trace.callees),total:trace.callers_total,more:trace.has_more}};
  }
  const symbols=mode==='symbols';
  const result=await client.call(symbols?'search_graph':'search_code',{
    project, format:'json', limit:pageSize, max_output_tokens:24000,
    ...(symbols?{name_pattern:query,offset:start}:{pattern:query,mode:'compact',result_limit:pageSize,result_offset:start}),
  });
  const matches=[];
  const fields=result.cols||[];
  const add=(row,group)=>{
    const record=Object.fromEntries(fields.map((key,i)=>[key,row[i]]));
    const file=record.file||group?.file;
    const qn=record.qn || (group && record.name ? [group.qn_prefix,record.name].filter(Boolean).join('.') : undefined);
    if(file || qn)matches.push({file,qn,lines:record.lines,label:record.label});
  };
  for(const group of result.groups||[]) for (const row of group.rows || [])add(row,group);
  for(const row of result.rows||[])add(row);
  for(const [file,line] of result.raw_matches?.rows||[]) if(file) matches.push({file,lines:String(line)});
  return {project,mode,query,offset:start,matches,total:result.total_results??result.total??matches.length,more:!!(result.has_more||result.raw_has_more||result.truncated),output:JSON.stringify(result).slice(0,24000)};
}
