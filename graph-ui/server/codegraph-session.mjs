// Entity: Relationship Exploration
// Relationship: Reads existing CBM indexes and runs only explicitly requested indexing through the shared daemon.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const execute=promisify(execFile);
const projects=new Map();
const pending=new Map();
const canonical=root=>{let resolved;try{resolved=fs.realpathSync.native(path.resolve(root));}catch{resolved=path.resolve(root);}return process.platform==='win32'?resolved.toLowerCase():resolved;};

// One-shot CBM CLI calls use the existing shared daemon and do not register watches.
async function callCli(root,name,parameters={}){
  const flags=Object.entries(parameters).flatMap(([key,value])=>['--'+key.replaceAll('_','-'),String(value)]);
  let stdout;
  try{
    ({stdout}=await execute(process.env.CODEGRAPH_CLI||'codebase-memory-mcp',['cli','--json',name,...flags],{
      cwd:root,windowsHide:true,timeout:name==='index_repository'?1200000:45000,maxBuffer:64*1024*1024,
    }));
  }catch(error){
    if(error.code==='ENOENT')throw Error('Codebase Memory is not installed or not on PATH.');
    if(error.killed||error.code==='ETIMEDOUT')throw Error('Code Based Memory timed out during '+name+'.');
    throw Error(String(error.stderr||error.message||error).trim().slice(0,400));
  }
  let result;
  try{result=JSON.parse(stdout);}catch{throw Error('Invalid response from Code Based Memory.');}
  if(result.isError)throw Error(String(result.content?.[0]?.text||'Code Based Memory request failed.').slice(0,400));
  if(result.structuredContent)return result.structuredContent;
  const text=result.content?.[0]?.text||'';
  try{return JSON.parse(text);}catch{return text;}
}

async function findProject(root){
  const key=canonical(root),cached=projects.get(key);
  if(cached)return cached;
  for(let offset=0;;){
    const page=await callCli(root,'list_projects',{format:'json',offset,limit:100});
    const found=page.projects.find(item=>item.root_path&&canonical(item.root_path)===key);
    if(found){projects.set(key,found.name);return found.name;}
    if(!page.has_more||!page.projects.length)return undefined;
    offset+=page.projects.length;
  }
}

export async function openIndex(root,allowIndex=false,full=false){
  const key=canonical(root);
  let project;
  if(allowIndex){
    let task=pending.get(key);
    if(!task){
      task=callCli(root,'index_repository',{repo_path:root,persistence:false,...(full?{mode:'full'}:{})})
        .finally(()=>pending.delete(key));
      pending.set(key,task);
    }
    const indexed=await task;
    project=indexed?.project;
    if(project)projects.set(key,project);
  }
  project=project||await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Use Index repository in Settings.');
  const result=await callCli(root,'index_status',{project,format:'json',diagnostics:'none'});
  if(!result.root_path||canonical(result.root_path)!==key)throw Error('CodeGraph returned a different repository.');
  const {status,indexed_at,nodes,edges}=result;
  return {project,status,indexed_at,nodes,edges};
}

export function releaseIndexes(){projects.clear();}

/** Read indexed file nodes without indexing or registering a watcher. */
export async function indexedFiles(root){
  const project=await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Use Index repository in Settings.');
  const files=[];let cursor;
  do{
    const page=await callCli(root,'query_graph',{project,query:'MATCH (f:File) RETURN f.file_path',format:'json',max_rows:500,...(cursor?{cursor}:{})});
    for(const row of page.rows||[])if(typeof row[0]==='string')files.push(row[0]);
    cursor=page.next_cursor;
    if(page.has_more&&!cursor)throw Error('CBM file inventory is incomplete.');
  }while(cursor);
  return files;
}

// Results come from CodeGraph's structured tool output. Only the active view receives file and symbol references.
export async function searchIndex(root, {query,mode='code',limit=50,offset=0,direction}) {
  query=String(query||'').trim();
  if(!query) throw new Error('missing_query');
  const project=await findProject(root);
  if(!project)throw Error('No Code Based Memory index exists for this folder. Use Index repository in Settings.');
  const client={call:(name,args)=>callCli(root,name,args)};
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
