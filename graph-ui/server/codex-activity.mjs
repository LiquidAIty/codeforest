// Entity: Agent Integration
// Relationship: Projects public Codex activity and exact worktree paths into the local Inspector.
import path from 'node:path';
import {privatePath} from './knowledge.mjs';

const limit=32;
const text=(value,max=4000)=>typeof value==='string'?value.slice(0,max):'';
const hookFeeds=new Map();

export class CodexActivity {
  constructor(root){
    this.root=root;
    this.commands=new Map();
    this.messages=new Map();
  }
  keep(map,key,value){
    map.set(key,value);
    if(map.size>limit)map.delete(map.keys().next().value);
  }
  paths(cwd,values){
    return [...new Set(values.flatMap(value=>{
      if(typeof value!=='string'||!value||value.includes('\0'))return [];
      const file=path.relative(this.root,path.resolve(cwd,value)).split(path.sep).join('/');
      return file&&!path.isAbsolute(file)&&file!=='..'&&!file.startsWith('../')&&!privatePath(file)?[file]:[];
    }))].slice(0,24);
  }
  message(id,kind,body,streaming,at){
    if(!body)return;
    this.keep(this.messages,id,{id,kind,title:'',text:body,streaming,at:this.messages.get(id)?.at??at});
  }
  observe(method,params,at=Date.now()){
    const {item,itemId,delta,summaryIndex}=params;
    if(method==='item/agentMessage/delta'||method==='item/reasoning/summaryTextDelta'){
      if(typeof itemId!=='string')return;
      const kind=method==='item/agentMessage/delta'?'assistant':'reasoning';
      const id=kind==='assistant'?itemId:`${itemId}:${summaryIndex}`;
      this.message(id,kind,text((this.messages.get(id)?.text||'')+text(delta)),true,at);
      return;
    }
    if(method!=='item/started'&&method!=='item/completed'||typeof item?.id!=='string')return;
    const running=method==='item/started';
    if(item.type==='agentMessage')this.message(item.id,'assistant',text(item.text),running,at);
    if(item.type==='reasoning'&&Array.isArray(item.summary)){
      item.summary.slice(0,limit).forEach((summary,index)=>this.message(`${item.id}:${index}`,'reasoning',text(summary),running,at));
    }
    const edit=item.type==='fileChange';
    if(!edit&&item.type!=='commandExecution')return;
    const previous=this.commands.get(item.id);
    const files=edit?this.paths(this.root,(item.changes||[]).map(change=>change.path)):
      this.paths(item.cwd||this.root,(item.commandActions||[]).filter(action=>action.type==='read').map(action=>action.path));
    const state=running?'running':item.status==='completed'?'complete':'failed';
    this.keep(this.commands,item.id,{id:item.id,name:edit?'edit':'shell',command:edit?'':text(item.command,1600),
      summary:edit?(files.length===1?files[0]:`${files.length} worktree files`):undefined,
      files,fileEffect:edit?'edit':'read',state,startedAt:previous?.startedAt??(running?at:null),
      ...(running?{}:{endedAt:at}),output:''});
  }
  observeHook(event){
    if(!event||typeof event!=='object')return false;
    const id=text(event.toolUseId,200);if(!id||!['start','end'].includes(event.phase))return false;
    const running=event.phase==='start',previous=this.commands.get(id),at=Date.now();
    if(event.tool==='shell'){
      const command=(text(event.command,1600)||previous?.command||'').trim();if(!command)return false;
      this.keep(this.commands,id,{id,name:'shell',command,state:running?'running':'complete',
        files:[],fileEffect:'read',startedAt:previous?.startedAt??(running?at:null),
        ...(running?{}:{endedAt:at}),output:''});
      return true;
    }
    if(event.tool==='edit'){
      const files=this.paths(typeof event.cwd==='string'?event.cwd:this.root,
        Array.isArray(event.files)?event.files.filter(file=>typeof file==='string'):[]);
      const resolved=files.length?files:previous?.files||[];
      if(!resolved.length)return false;
      this.keep(this.commands,id,{id,name:'edit',command:'',summary:resolved.length===1?resolved[0]:`${resolved.length} worktree files`,
        files:resolved,fileEffect:'edit',state:running?'running':'complete',startedAt:previous?.startedAt??(running?at:null),
        ...(running?{}:{endedAt:at}),output:''});
      return true;
    }
    return false;
  }
  snapshot(available,active){
    const commands=[...this.commands.values()].filter(entry=>active||entry.state!=='running');
    const messages=[...this.messages.values()].map(entry=>active?entry:{...entry,streaming:false});
    return {available,commands,messages,active:commands.filter(entry=>entry.state==='running').length};
  }
}

export function recordHookActivity(root,event){
  const key=path.resolve(root);let feed=hookFeeds.get(key);
  if(!feed){
    feed=new CodexActivity(key);
    if(!feed.observeHook(event))return null;
    hookFeeds.set(key,feed);
  }else feed.observeHook(event);
  return feed.snapshot(true,true);
}

export function getHookActivity(root){
  return hookFeeds.get(path.resolve(root))?.snapshot(true,true)??null;
}
