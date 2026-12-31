// Entity: Agent Integration
// Relationship: Merges source-labelled authorized coding activity for each canonical repository workspace.
import fs from 'node:fs';
import path from 'node:path';
import {allowedIndexedPaths} from './knowledge.mjs';

const wildcard = new Map();
const MAX_SOURCES = 32;
const MAX_COMMANDS = 160;
const MAX_MESSAGES = 240;
const MAX_TEXT = 32000;

export function workspaceKey(root){
  let resolved;
  try{resolved=fs.realpathSync.native(path.resolve(root));}catch{resolved=path.resolve(root);}
  return process.platform==='win32'?resolved.toLowerCase():resolved;
}

const text=(value,max=MAX_TEXT)=>typeof value==='string'?value.slice(0,max):'';
const cleanId=(value,max=200)=>text(value,max).replaceAll('\0','');

function cleanWork(work){
  if(!work||typeof work!=='object'||Array.isArray(work))return null;
  const commands=(Array.isArray(work.commands)?work.commands:[]).slice(-MAX_COMMANDS).flatMap(command=>{
    if(!command||typeof command!=='object'||typeof command.id!=='string')return [];
    const state=command.state==='running'||command.state==='failed'||command.state==='complete'?command.state:'complete';
    const files=Array.isArray(command.files)?command.files.filter(file=>typeof file==='string').slice(0,64):[];
    return [{id:cleanId(command.id),name:text(command.name,200)||'tool',command:text(command.command,6000),
      summary:text(command.summary,2000),state,startedAt:Number.isFinite(command.startedAt)?command.startedAt:null,
      ...(Number.isFinite(command.endedAt)?{endedAt:command.endedAt}:{}),output:text(command.output),
      detail:text(command.detail,6000),files,...(command.fileEffect==='read'||command.fileEffect==='edit'?{fileEffect:command.fileEffect}:{}),
      ...(command.source?{source:text(command.source,160)}:{})}];
  });
  const messages=(Array.isArray(work.messages)?work.messages:[]).slice(-MAX_MESSAGES).flatMap(message=>{
    if(!message||typeof message!=='object'||typeof message.id!=='string')return [];
    const kind=['reasoning','assistant','user','steering','context'].includes(message.kind)?message.kind:'context';
    return [{id:cleanId(message.id),kind,title:text(message.title,600),text:text(message.text),
      at:Number.isFinite(message.at)?message.at:null,...(message.streaming?{streaming:true}:{}),
      ...(message.source?{source:text(message.source,160)}:{})}];
  });
  const active=commands.filter(command=>command.state==='running').length;
  return {available:true,commands,messages,active};
}

function tagged(work,label){
  return {...work,commands:work.commands.map(command=>({...command,source:command.source||label})),
    messages:work.messages.map(message=>({...message,source:message.source||label}))};
}

function sources(root){
  const id=workspaceKey(root);
  let entry=wildcard.get(id);
  if(!entry){entry=new Map();wildcard.set(id,entry);}
  return entry;
}

/** Publish one activity source into the repository context. Null clears that source. */
export function publishWorkspaceActivity(root,source,work){
  const feed=sources(root);
  const id=cleanId(source?.id,200);
  if(!id)throw Error('activity_source_required');
  if(work===null){feed.delete(id);return;}
  const cleaned=cleanWork(work);
  if(!cleaned){feed.delete(id);return;}
  for(const command of cleaned.commands){
    const relative=command.files.flatMap(value=>{
      const file=path.relative(root,path.resolve(root,value)).split(path.sep).join('/');
      if(!file||file==='..'||file.startsWith('../')||path.isAbsolute(file))return [];
      return [file];
    });
    try{command.files=allowedIndexedPaths(root,relative);}catch{command.files=[];}
  }
  const label=text(source?.label,160)||'CodeForest';
  const kind=text(source?.kind,60)||'agent';
  feed.delete(id);
  feed.set(id,{source:{id,label,kind},updatedAt:Date.now(),work:tagged(cleaned,label)});
  while(feed.size>MAX_SOURCES)feed.delete(feed.keys().next().value);
}

/** Return one merged, chronological-compatible snapshot for every view of this repository. */
export function getWorkspaceActivity(root){
  const rows=[...sources(root).values()];
  if(!rows.length)return null;
  const commands=new Map(),messages=new Map(),origin=new Map();
  for(const row of rows){
    for(const command of row.work.commands){
      commands.set(command.id,command);
      origin.set(command.id,row.source);
    }
    for(const message of row.work.messages){
      messages.set(message.id,message);
      origin.set(message.id,row.source);
    }
  }
  const mergedCommands=[...commands.values()];
  return {available:true,commands:mergedCommands,messages:[...messages.values()],
    active:mergedCommands.filter(command=>command.state==='running').length};
}

/** Drop every activity source published for this repository. Returns how many sources were removed. */
export function clearWorkspaceActivity(root){
  const id=workspaceKey(root);
  const count=wildcard.get(id)?.size||0;
  wildcard.delete(id);
  return count;
}

export function listWorkspaceActivitySources(root){
  return [...sources(root).values()].map(row=>({...row.source,updatedAt:row.updatedAt}));
}
