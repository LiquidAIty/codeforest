// Entity: Agent Integration
// Relationship: Projects the Codex plugin's local hook events into sanitized shell and edit activity for the Inspector.
import path from 'node:path';
import {privatePath,allowedIndexedPaths} from './knowledge.mjs';

const limit=32;
const text=(value,max=4000)=>typeof value==='string'?value.slice(0,max):'';
const hookFeeds=new Map();

function shellFileTargets(command){
  const targets=[];
  // Only take literal operands of commands that read, search or test them.
  const tokens=command.match(/"[^"\r\n]*"|'[^'\r\n]*'|[\r\n;|&]+|[^\s;|&]+/g)||[];
  let words=[];
  for(const token of [...tokens,';']){
    if(!/^[\r\n;|&]+$/.test(token)){words.push(token);continue;}
    const [tool,...args]=words;words=[];
    if(!tool)continue;
    const id=tool.toLowerCase();
    let operands=[];
    if(['get-content','cat','type','gc'].includes(id)) operands=args;
    else if(['rg','grep','select-string'].includes(id)){
      // Options with arguments make loose positional matching ambiguous.
      const plain=args.filter(arg=>!/^(?:-n|-i|-l|-F|--line-number|--ignore-case|--fixed-strings)$/.test(arg));
      const separator=plain.indexOf('--');
      if(separator>=0)operands=plain.slice(separator+2);
      else if(plain.every(arg=>!arg.startsWith('-')))operands=plain.slice(1);
    }else if(id==='node'&&args.includes('--test'))operands=args.slice(args.indexOf('--test')+1);
    else if(['vitest','pytest'].includes(id)||['npm','pnpm','yarn','npx'].includes(id)&&args.slice(0,2).some(arg=>/^(?:test(?::[\w-]+)?|vitest|pytest)$/.test(arg))){
      const separator=args.indexOf('--');
      operands=separator>=0?args.slice(separator+1):args.filter(arg=>/\.(?:test|spec)\.[\w]+['"]?$/.test(arg));
    }
    targets.push(...operands.map(arg=>arg.replace(/^(['"])(.*)\1$/,'$2'))
      .filter(arg=>!/^[-$]/.test(arg)&&!/[?*<>]/.test(arg)&&/(?:[\\/]|\.[a-z\d]+$)/i.test(arg)));
  }
  return targets;
}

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
      if(!file||path.isAbsolute(file)||file==='..'||file.startsWith('../')||privatePath(file))return [];
      try{return allowedIndexedPaths(this.root,[file]).length?[file]:[];}catch{return [];}
    }))].slice(0,24);
  }
  observeHook(event){
    if(!event||typeof event!=='object')return false;
    const id=text(event.toolUseId,200);if(!id||!['start','end'].includes(event.phase))return false;
    const running=event.phase==='start',previous=this.commands.get(id),at=Date.now();
    if(event.tool==='shell'){
      const command=(text(event.command,1600)||previous?.command||'').trim();if(!command)return false;
      const files=previous?.files??this.paths(typeof event.cwd==='string'?event.cwd:this.root,shellFileTargets(command));
      this.keep(id,{id,name:'shell',command,state:running?'running':'complete',
        files,fileEffect:'read',startedAt:previous?.startedAt??(running?at:null),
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
