// Entity: Agent Integration
// Relationship: Restricts MCP App workspace reads to the authenticated repository grant.
import path from 'node:path';
import {prepareInventory,privatePath,repositoryGraph} from './knowledge.mjs';
import {readEditor} from './editor.mjs';
import {pollStatus,compareGit,gitRefs,reviewFile,gitDiff} from './git-tools.mjs';
import {featureMiniSpec} from './features.mjs';

export const WORKBENCH_URI='ui://codeforest/workbench.html';
export const WORKBENCH_OPEN={
  name:'open_codeforest',title:'CodeForest',
  description:'Open the granted CodeForest repository beside this conversation.',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  _meta:{ui:{resourceUri:WORKBENCH_URI},'openai/ui':{entrypoints:[{type:'thread'}]}},
};
export const WORKBENCH_READ={
  name:'codeforest_workspace_read',title:'Read CodeForest workspace',
  description:'Read a bounded view of the repository granted to this connection.',
  inputSchema:{type:'object',properties:{
    resource:{type:'string',enum:['repo','graph','codegraph-layout','editor','source','mini-spec',
      'git/status','git/refs','git/review','git/diff','review-assignment']},
    query:{type:'object',additionalProperties:{type:'string',maxLength:512}},
  },required:['resource'],additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  _meta:{ui:{visibility:['app']}},
};
const scopes={
  repo:['metadata.read'],graph:['structure.read','docs.read'],'codegraph-layout':['structure.read'],
  editor:['source.read'],source:['source.read'],'mini-spec':['structure.read','source.read','docs.read'],
  'git/status':['git.read'],'git/refs':['git.read'],'git/review':['git.read','source.read'],
  'git/diff':['git.read','source.read'],'review-assignment':['git.read','verification.read'],
};
const fields={
  repo:[],graph:['refresh'],'codegraph-layout':['maxNodes','refresh'],editor:['file'],source:['file','startLine','endLine'],
  'mini-spec':['entity','structural'],'git/status':[],'git/refs':[],'git/review':['base','path'],
  'git/diff':['path'],'review-assignment':[],
};
const requireValue=(ok,error)=>{if(!ok)throw Error(error);};

export async function readWorkbench(destination,resource,query={}) {
  const {b,root}=destination;
  requireValue(Object.hasOwn(scopes,resource),'invalid_arguments');
  requireValue(query&&typeof query==='object'&&!Array.isArray(query)&&
    Object.entries(query).every(([key,value])=>fields[resource].includes(key)&&typeof value==='string'&&value.length<=512),'invalid_arguments');
  requireValue(scopes[resource].every(scope=>b.scopes.includes(scope)),'tool_not_granted');
  if(resource==='repo'){
    const status=await destination.invoke('repository_status',{repositoryId:b.repositoryId});
    return {root:b.repositoryId,name:b.label,source:'grant',branch:status.branch,head:status.head};
  }
  if(resource==='graph'){
    await prepareInventory(root,query.refresh==='1');
    return {...repositoryGraph(root),repo:b.repositoryId};
  }
  if(resource==='codegraph-layout'){
    const url=new URL('http://127.0.0.1:5288/api/codeforest/codegraph-layout');
    url.searchParams.set('repo',root);
    if(query.maxNodes)url.searchParams.set('maxNodes',String(Math.min(10000,Math.max(100,Number(query.maxNodes)||2000))));
    const response=await fetch(url,{signal:AbortSignal.timeout(45000),redirect:'error'});
    requireValue(response.ok,'graph_unavailable');
    const graph=await response.json();
    requireValue(path.resolve(graph.repo)===path.resolve(root),'graph_unavailable');
    return {...graph,repo:b.repositoryId};
  }
  if(resource==='review-assignment'){
    const handoff=destination.deepseek.reviews.latest();
    return handoff?{available:true,assignment:destination.review(handoff)}:{available:false};
  }
  if(resource==='mini-spec'){
    const summary=await featureMiniSpec(root,query.entity||'',{structural:false});
    return {...summary,repo:b.repositoryId};
  }
  if(resource==='editor'||resource==='source'){
    const file=query.file||'';
    requireValue(!privatePath(file)&&(await prepareInventory(root)).inventory.some(entry=>entry.file===file),'path_unavailable');
    const result=readEditor(root,file);
    if(resource==='editor')return result;
    const lines=result.content.split(/\r?\n/),start=Math.max(1,Number(query.startLine)||1);
    const end=Math.min(lines.length,Number(query.endLine)||lines.length);
    return {file,startLine:start,endLine:end,totalLines:lines.length,content:lines.slice(start-1,end).join('\n'),truncated:end<lines.length};
  }
  if(resource==='git/refs')return gitRefs(root);
  const current=await pollStatus(root);
  const status={...current,root:b.repositoryId,remote:''};
  if(resource==='git/status')return status;
  if(resource==='git/diff'){
    requireValue(status.entries.some(entry=>entry.path===query.path),'path_unavailable');
    return gitDiff(root,query.path,status);
  }
  const comparison=compareGit(root,query.base,status);
  if(!query.path)return comparison;
  requireValue(comparison.entries.some(entry=>entry.path===query.path),'path_unavailable');
  return reviewFile(root,query.path,comparison);
}
