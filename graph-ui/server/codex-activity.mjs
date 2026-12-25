// Entity: Agent Integration
// Relationship: Projects the Codex plugin's local hook events into sanitized shell and edit activity for the Inspector.
import path from 'node:path';
import {privatePath} from './knowledge.mjs';

const limit=32;
const text=(value,max=4000)=>typeof value==='string'?value.slice(0,max):'';
const hookFeeds=new Map();

export class CodexActivity {
  constructor(root){
    this.root=root;
    this.commands=new Map();
  }
  keep(key,value){
    this.commands.set(key,value);
    if(this.commands.size>limit)this.commands.delete(this.commands.keys().next().value);
  }
  paths(cwd,values){
    return [...new Set(values.flatMap(value=>{
      if(typeof value!=='string'||!value||value.includes('\0'))return [];
      const file=path.relative(this.root,path.resolve(cwd,value)).split(path.sep).join('/');
      return file&&!path.isAbsolute(file)&&file!=='..'&&!file.startsWith('../')&&!privatePath(file)?[file]:[];
    }))].slice(0,24);
  }
  observeHook(event){
    if(!event||typeof event!=='object')return false;
    const id=text(event.toolUseId,200);if(!id||!['start','end'].includes(event.phase))return false;
    const running=event.phase==='start',previous=this.commands.get(id),at=Date.now();
    if(event.tool==='shell'){
      const command=(text(event.command,1600)||previous?.command||'').trim();if(!command)return false;
      this.keep(id,{id,name:'shell',command,state:running?'running':'complete',
        files:[],fileEffect:'read',startedAt:previous?.startedAt??(running?at:null),
        ...(running?{}:{endedAt:at}),output:''});
      return true;
    }
    if(event.tool==='edit'){
      const files=this.paths(typeof event.cwd==='string'?event.cwd:this.root,
        Array.isArray(event.files)?event.files.filter(file=>typeof file==='string'):[]);
      const resolved=files.length?files:previous?.files||[];
      if(!resolved.length)return false;
      this.keep(id,{id,name:'edit',command:'',summary:resolved.length===1?resolved[0]:`${resolved.length} worktree files`,
        files:resolved,fileEffect:'edit',state:running?'running':'complete',startedAt:previous?.startedAt??(running?at:null),
        ...(running?{}:{endedAt:at}),output:''});
      return true;
    }
    return false;
  }
  snapshot(available,active){
    const commands=[...this.commands.values()].filter(entry=>active||entry.state!=='running');
    return {available,commands,messages:[],active:commands.filter(entry=>entry.state==='running').length};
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
