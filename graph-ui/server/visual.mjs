// Entity: Agent Integration
// Relationship: Validates proposals, synchronizes visual scope and compares an explicit proposal with Git on request.
import path from 'node:path';
import {gitStatus,compareGit,resolveCommit} from './git-tools.mjs';
import { knowledge } from './knowledge.mjs';
import { workspaceKey as key } from './workspace-activity.mjs';

const clients = new Set();
const railHistory = new Map();
const sharedScopes = new Map();
const views = (root, id) => [...clients].filter(c => c.root === key(root) && (!id || c.id === id));
const send = (c, message) => c.response.write('data: ' + JSON.stringify(message) + '\n\n');

export function openView(root, id, response) {
  if (!id || id.length > 100) throw new Error('invalid_view');
  for (const c of views(root,id)) c.response.end();
  response.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-store', 'Connection':'keep-alive'});
  const client = {id,root:key(root),response};
  clients.add(client);
  const shared=sharedScopes.get(client.root);
  send(client,{kind:'connected',scope:shared?.scope??null,scopeRevision:shared?.revision??0,...(shared?.source?{scopeSource:shared.source}:{})});
  for(const event of railHistory.get(key(root))||[])send(client,event);
  response.once('close',()=>{clients.delete(client);});
}

export function closeViews() {
  for(const c of clients)c.response.end();
}
export function emit(root, event, id) {
  const targets=views(root,id);
  for (const c of targets)send(c,event);
  return targets.length;
}

export function connectedView(root,id){return !!id&&views(root,id).length>0;}

/** Route host activity to the most specific open folder containing its cwd. */
export function openWorkspaceFor(cwd){
  const target=key(cwd);
  return [...new Set([...clients].map(client=>client.root))]
    .filter(root=>target===root||target.startsWith(root+path.sep))
    .sort((a,b)=>b.length-a.length)[0]||null;
}

function cleanScope(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const names=list=>Array.isArray(list)?[...new Set(list.filter(item=>typeof item==='string').slice(0,20000))]:[];
  return {selected:names(value.selected),filterEntities:value.filterEntities===true,
    hiddenExtensions:names(value.hiddenExtensions),types:names(value.types),relations:names(value.relations)};
}

export function reportSelection(root, args) {
  const client=views(root,args.view)[0];
  if (!client) return false;
  if(args.navigation){client.navigation=args.navigation;return true;}
  const scope=cleanScope(args.scope);
  client.selection={plan:args.plan,baseline:args.baseline,entities:args.entities, files:args.files, tests:args.tests, tab:args.tab,activeFile:args.activeFile,follow:args.follow,verification:args.verification,selectionTarget:args.selectionTarget??null,
    ...(scope?{scope}:{}),...(args.source?{source:args.source}:{})};
  if(scope){
    const previous=sharedScopes.get(client.root);
    const signature=JSON.stringify(scope);
    if(!previous||previous.signature!==signature){
      const source=args.source&&typeof args.source==='object'
        ?{id:String(args.source.id||'').slice(0,200),label:String(args.source.label||'CodeForest').slice(0,160),kind:String(args.source.kind||'agent').slice(0,60)}
        :null;
      const record={revision:(previous?.revision||0)+1,scope,signature,...(source?{source}:{}),at:Date.now()};
      sharedScopes.set(client.root,record);
      for(const target of views(root))if(target.id!==client.id)send(target,{kind:'scope-sync',revision:record.revision,scope,...(source?{source}:{}),at:record.at});
    }
  }
  return true;
}

const strings={type:'array',items:{type:'string'}};
const common={repo:{type:'string'},view:{type:'string'}};
export const visualTools=[
  ['get_selection','Read visual file and test checkboxes and reported test evidence from an open view. Include navigation for affected files. Set compare only to request an optional Git comparison. Use the absolute selected folder.',{...common,compare:{type:'boolean'},navigation:{type:'boolean'},offset:{type:'integer'},limit:{type:'integer'}}],
  ['focus_files','Use propose to record the intended scope and arm and finish for authorized verification. Review shows observed activity; a Git baseline is optional. Checks do not authorize edits. Select files, tests, Entities and navigation anchors from the existing index.',
    {...common,startCommit:{type:'string'},preexisting:strings,files:strings,tests:strings,entities:strings,action:{type:'string',enum:['replace','check','uncheck','focus','propose','review','arm','finish']},
      rangeMode:{type:'string',enum:['depth','strength','impact','full']},direction:{type:'string',enum:['incoming','outgoing','both']},
      anchors:strings,anchorGroup:{type:'string',enum:['checked','modified','failures','selected','files']},
      lower:{type:'number'},upper:{type:'number'},all:{type:'boolean'},isolate:{type:'boolean'},architecture:{type:'boolean'},documents:{type:'boolean'},
      showTests:{type:'boolean'},checkAffected:{type:'boolean'},keepFocus:{type:'boolean'},
      file:{type:'string'},symbol:{type:'string'},relatedFile:{type:'string'},relationship:{type:'string'}}],
];
export function visualTool(root,name,args) {
  if(!args.repo || key(args.repo)!==key(root))throw new Error('Use the selected folder path.');
  const targets=views(root,args.view);
  if(!targets.length)throw new Error('Open CodeForest for this repository.');
  if(name==='get_selection'){
    const offset=Math.max(0,Number(args.offset)||0),limit=Math.min(200,Math.max(1,Number(args.limit)||50));
    const status=args.compare?gitStatus(root,true):null;
    return {repo:root,views:targets.map(c=>{
      const result={view:c.id,...c.selection};
      if(status){
        const git=compareGit(root,result.baseline||result.plan?.startCommit,status);
        const checked=new Set(result.plan?.files||result.files||[]);
        const changed=new Set(git.entries.flatMap(e=>e.from?[e.path,e.from]:[e.path]));
        const outside=git.entries.filter(e=>!checked.has(e.path)&&!checked.has(e.from));
        result.comparison={base:git.base,hasPlan:!!result.plan,head:git.head,branch:git.branch,excluded:git.excluded,
          checkedChanged:[...checked].filter(f=>changed.has(f)),checkedUnchanged:[...checked].filter(f=>!changed.has(f)),
          uncheckedCount:outside.length,uncheckedChanges:outside.slice(offset,offset+limit).map(({path,code})=>({path,code}))};
      }
      if(args.navigation&&c.navigation){
        const nav={...c.navigation};
        for(const field of ['files','entities','tests','possibleTests','anchors'])if(Array.isArray(nav[field])){
          nav[field+'Count']=nav[field].length;nav[field]=nav[field].slice(offset,offset+limit);
        }
        result.navigation=nav;
      }
      return result;
    })};
  }
  if(!['replace','check','uncheck','focus','propose','review','arm','finish'].includes(args.action||'check'))throw new Error('invalid_action');
  if(args.action==='propose'&&targets.length!==1)throw Error('Choose one open view for this proposal.');
  if(args.action==='arm'||args.action==='finish'){
    const [client]=targets;
    if(targets.length!==1)throw Error('Choose one open view.');
    if(args.action==='arm'){
      const tests=[...new Set(args.tests||[])];
      if(!client.selection?.plan||tests.some(f=>!client.selection.plan.tests.includes(f)))throw Error('Select only proposed test files after approval.');
      client.pending={tests,at:Date.now()};
      return {armed:true,view:client.id,tests};
    }
    const pending=client.pending;
    delete client.pending;
    return pending&&Date.now()-pending.at<3600000?{...pending,view:client.id}:null;
  }
  if(args.action==='review'){
    if(targets.length!==1)throw Error('Choose one open view for review.');
    const [client]=targets;
    const following=client.selection?.follow!==false;
    send(client,{kind:'focus',action:'review',entities:[],files:[],tests:[]});
    return {repo:root,view:client.id,following,hasPlan:!!client.selection?.plan};
  }
  const k=knowledge(root);
  const files=new Map(k.inventory.map(f=>[key(path.resolve(root,f.file)),f]));
  const resolve=(v,test=false)=>{
    const found=files.get(key(path.resolve(root,String(v).replaceAll('\\','/'))));
    if(!found || (test&&found.kind!=='test'))throw new Error('Unknown '+(test?'test':'file')+': '+v);
    return found.file;
  };
  const entities=[...new Set(args.entities||[])];
  if(entities.some(n=>!k.entities.some(e=>e.name===n)))throw new Error('Unknown Entity');
  const event={kind:'focus',action:args.action||'check',entities,
    files:[...new Set((args.files||[]).map(f=>resolve(f)))],tests:[...new Set((args.tests||[]).map(f=>resolve(f,true)))],
    file:args.file?resolve(args.file):undefined,relatedFile:args.relatedFile?resolve(args.relatedFile):undefined,
    symbol:args.symbol,relationship:args.relationship};
  if(event.action==='propose'){
    delete targets[0].pending;
    event.plan={files:event.files,entities:event.entities,tests:event.tests,
      startCommit:args.startCommit?resolveCommit(root,args.startCommit):'',
      preexisting:args.preexisting||null};
    event.pages=k.entities.filter(e=>entities.includes(e.name)&&e.page).map(e=>e.page);
    if(!event.files.length&&!event.tests.length&&!event.entities.length)throw Error('Include a specific feature, file or test.');
  }else if(args.rangeMode||args.anchors||args.anchorGroup||args.direction||args.checkAffected){
    const mode=args.rangeMode||(args.checkAffected?'impact':'depth');
    if(!['impact','depth','strength','full'].includes(mode))throw new Error('Unknown range');
    if(args.direction&&!['incoming','outgoing','both'].includes(args.direction))throw new Error('Unknown direction');
    if(args.anchorGroup&&!['checked','modified','failures','selected','files'].includes(args.anchorGroup))throw new Error('Unknown anchor group');
    for(const n of [args.lower,args.upper])if(n!=null&&(!Number.isFinite(n)||n<0||(mode==='strength'?n>1:!Number.isSafeInteger(n))))throw new Error('Invalid range');
    if(args.lower>args.upper||args.all&&mode==='strength')throw new Error('Invalid range bounds');
    event.anchors=[...new Set((args.anchors||[]).map(f=>resolve(f)))];
    const filters={};
    if(args.direction)filters.direction=args.direction;
    for(const f of ['architecture','documents','isolate','showTests'])if(typeof args[f]==='boolean')filters[f]=args[f];
    event.navigation={mode:mode==='full'?'depth':mode,unrestricted:mode==='full',lower:args.lower,upper:args.upper,all:args.all,
      group:args.anchorGroup,checkAffected:args.checkAffected,keepFocus:args.keepFocus,filters};
  }
  for(const c of targets)send(c,event);
  return {repo:root,delivered:targets.map(c=>c.id),...event};
}
