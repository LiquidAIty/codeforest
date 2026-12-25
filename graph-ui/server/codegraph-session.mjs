// Entity: Relationship Exploration
// Relationship: Shares native CodeGraph discovery and index status for the exact worktree and coalesces concurrent refreshes.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const sessions = new Map();
const canonical = root => process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root);

function connect(root) {
  const child = spawn(process.env.CODEGRAPH_CLI || 'codebase-memory-mcp', [], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const pending = new Map();
  let sequence = 0;
  let stopped = false;
  const close = (error = new Error('CodeGraph session ended')) => {
    if (stopped) return;
    stopped = true;
    child.stdin.end();
    for (const task of pending.values()) task.reject(error);
    pending.clear();
  };
  child.once('error', error=>close(new Error(error.code==='ENOENT'?'Codebase Memory is not installed or not on PATH.':error.message)));
  child.once('exit', code => close(new Error('CodeGraph closed before responding'+(code==null?'': ' (exit '+code+')')+'. Retry when the index is available.')));
  child.stdin.on('error', close);
  const send = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  createInterface({ input: child.stdout }).on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.method === 'roots/list') {
      send({ id: msg.id, result: { roots: [{ uri: pathToFileURL(root).href }] } });
      return;
    }
    const task = pending.get(msg.id);
    if (!task) return;
    pending.delete(msg.id);
    if (msg.error) task.reject(new Error(msg.error.message));
    else task.resolve(msg.result);
  });
  function request(method, params) {
    if (stopped) return Promise.reject(new Error('CodeGraph session ended'));
    const id = ++sequence;
    const timeout = setTimeout(() => close(new Error('CodeGraph timed out during ' + (params.name || method))), params.name === 'index_repository' ? 1200000 : 45000);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    }).finally(() => clearTimeout(timeout));
  }
  async function call(name, args) {
    const result = await request('tools/call', { name, arguments: args });
    const text = result.content?.[0]?.text || '';
    if (result.isError) throw new Error(text.slice(0, 300));
    if (name === 'index_repository') return text;
    try { return JSON.parse(text); } catch { throw new Error('CodeGraph ' + name + ': ' + text.slice(0, 200)); }
  }
  const initialized = request('initialize', {
    protocolVersion: '2025-03-26', clientInfo: { name: 'CodeForest', version: '1' }, capabilities: { roots: {} },
  }).then(() => send({ method: 'notifications/initialized' }));
  return { close, call, initialized, get stopped() { return stopped; } };
}

async function findProject(client, root) {
  for (let offset = 0; ; ) {
    const page = await client.call('list_projects', { format: 'json', offset, limit: 100 });
    const found = page.projects.find(item => item.root_path && canonical(item.root_path) === canonical(root));
    if (found || !page.has_more || !page.projects.length) return found?.name;
    offset += page.projects.length;
  }
}

async function prepare(client, root, allowIndex) {
  await client.initialized;
  let project = await findProject(client, root);
  if (!project && allowIndex) {
    const message = await client.call('index_repository', { repo_path: root, persistence: false });
    project = await findProject(client, root);
    if (!project) throw new Error('CodeGraph index unavailable. ' + message.slice(0, 240));
  }
  if (!project) throw new Error('Open the repository in CodeForest to initialize its CodeGraph index.');
  return project;
}

export async function openIndex(root, allowIndex = false, full = false) {
  const key = canonical(root);
  let session = sessions.get(key);
  if (!session || session.client.stopped) {
    const client = connect(root);
    session = { client, ready: prepare(client, root, allowIndex) };
    sessions.set(key, session);
  }
  clearTimeout(session.idle);
  try {
    const project = await session.ready;
    if (full && !session.rebuild) {
      session.rebuild = session.client.call('index_repository', { repo_path: root, name: project, mode: 'full', persistence: false })
        .finally(() => { session.rebuild = null; });
    }
    if (session.rebuild) await session.rebuild;
    if(!session.status){
      session.status=session.client.call('index_status',{project,format:'json',diagnostics:'none'})
        .finally(()=>{session.status=null;});
    }
    const result=await session.status;
    if (!result.root_path || canonical(result.root_path) !== key) throw new Error('CodeGraph returned a different repository.');
    const { status, indexed_at, nodes, edges } = result;
    return { project, status, indexed_at, nodes, edges };
  } catch (error) {
    session.client.close();
    if (sessions.get(key) === session) sessions.delete(key);
    throw error;
  } finally {
    clearTimeout(session.idle);
    session.idle = setTimeout(() => {
      session.client.close();
      if (sessions.get(key) === session) sessions.delete(key);
    }, 180000).unref();
  }
}

export function releaseIndexes() {
  for (const { client, idle } of sessions.values()) { clearTimeout(idle); client.close(); }
  sessions.clear();
}

// Results come from CodeGraph's structured tool output. Only the active view receives file and symbol references.
export async function searchIndex(root, {query,mode='code',limit=50,offset=0,direction}) {
  query=String(query||'').trim();
  if(!query) throw new Error('missing_query');
  const {project}=await openIndex(root);
  const client=sessions.get(canonical(root)).client;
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
