// Entity: Agent Integration
// Relationship: Connects the shared workspace to a compatible MCP App host and its granted repository.
import {App} from '@modelcontextprotocol/ext-apps';
import {mountCodeForest} from './workbench-host';
import type {WorkspaceHost} from './codeforest/api';

const element=document.getElementById('app');
if(!element)throw new Error('CodeForest surface unavailable.');
const app=new App({name:'CodeForest',version:'1.2.0'},{},{autoResize:false});
let mounted:ReturnType<typeof mountCodeForest>|undefined;
app.onteardown=async()=>{mounted?.dispose();return {};};

async function read(resource:string,query:URLSearchParams=new URLSearchParams()) {
  const response=await app.callServerTool({
    name:'codeforest_workspace_read',arguments:{resource,query:Object.fromEntries(query)},
  });
  if(response.isError)throw new Error(response.content?.find(item=>item.type==='text')?.text||'Repository unavailable.');
  if(response.structuredContent)return response.structuredContent;
  const text=response.content?.find(item=>item.type==='text')?.text;
  if(!text)throw new Error('Repository response unavailable.');
  return JSON.parse(text);
}

async function start() {
  await app.connect();
  const capabilities=app.getHostCapabilities();
  if(!capabilities?.serverTools)throw new Error('This host does not support MCP App tool calls.');
  const repo=await read('repo') as {root:string;name:string};
  const host:WorkspaceHost={
    repositories:[{id:repo.root,label:repo.name}],
    read:async(id,resource,query)=>{
      if(id!==repo.root)throw new Error('Repository unavailable.');
      return read(resource,query);
    },
  };
  mounted=mountCodeForest(element!,{
    host,repositoryId:repo.root,
    ...(capabilities.updateModelContext?{shareContext:async(text:string)=>{
      await app.updateModelContext({content:[{type:'text',text}]});
    }}:{}),
    ...(capabilities.message?{draftPrompt:async(text:string)=>{
      await app.sendMessage({role:'user',content:[{type:'text',text}]});
    }}:{}),
  });
}
void start().catch(error=>{
  element!.textContent=error instanceof Error?error.message:'CodeForest is unavailable.';
});
