// Entity: Agent Integration
// Relationship: Checks worktree grants and the authenticated connector identity before forwarding an approved task to the connected DeepSeek session.
// Entity: Change Review
// Relationship: Compares authorized work with its starting Git revision and returns independent verification evidence.
import {createServer} from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes,timingSafeEqual,createHmac,createHash} from 'node:crypto';
import {repositoryIdentity,stateRoot,verifyRoot} from './coding.mjs';
import {Receipts} from './receipts.mjs';
import {ReviewHandoffs} from './review-handoffs.mjs';
import {clearSessionFiles} from './session-reset.mjs';
import {prepareInventory,privatePath,getFileContext,listEntities} from './knowledge.mjs';
import {Worker} from 'node:worker_threads';
import {execFile} from 'node:child_process';
import {isDeepStrictEqual,promisify} from 'node:util';
const git=promisify(execFile);
function readChanges(root,head,file,statusOnly=false){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./git-review-worker.mjs',import.meta.url),{workerData:{root,head,file,statusOnly},execArgv:[]});
    const timer=setTimeout(()=>{reject(Error('git_timeout'));void worker.terminate();},18000);
    worker.once('message',result=>{clearTimeout(timer);result.error?reject(Error(result.error)):resolve(result);});
    worker.once('error',()=>{clearTimeout(timer);reject(Error('git_unavailable'));});
    worker.once('exit',()=>{clearTimeout(timer);reject(Error('git_unavailable'));});
  });
}
import {runTests} from './test-runner.mjs';
import {DeepSeekCoder} from './deepseek-coder.mjs';
import {mcpWorkbenchHtml} from './workbench-assets.mjs';
import {WORKBENCH_OPEN,WORKBENCH_READ,WORKBENCH_URI,readWorkbench} from './workbench-provider.mjs';

export const contract=JSON.parse(fs.readFileSync(new URL('./codeforest_v1.json',import.meta.url),'utf8'));
export const home=process.env.CODEFOREST_CONNECTION_DIR||path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'CodeForest','connections');
const settings=path.join(home,'repositories.json');
const read=()=>fs.existsSync(settings)?JSON.parse(fs.readFileSync(settings,'utf8')):[];
export function connectionFor(root){
  const real=fs.realpathSync.native(root);
  return read().find(b=>b.enabled&&b.root===real)||null;
}
const required=(ok,message)=>{if(!ok)throw Error(message);};
const limit=(rows,offset=0)=>({total:rows.length,items:rows.slice(offset,offset+50)});
const match=(value,expected)=>{const a=Buffer.from(value||''),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);};
function lastCompleted(store,thread){
  if(!thread)return null;
  const item=store.list(thread,0).find(entry=>entry.state==='completed');
  const full=item&&store.get(item.requestId);
  return full?{requestId:full.requestId,state:full.state,finalResponse:full.finalResponse||null,completedAt:full.completedAt||null}:null;
}
function update(rows){
  const draft=settings+'.'+randomUUID();
  fs.writeFileSync(draft,JSON.stringify(rows,null,2),{mode:0o600,flag:'wx'});fs.renameSync(draft,settings);
}
export function register(folder,label,mode,repositoryId=randomUUID()){
  required(['inspect','development','builder'].includes(mode)&&!!label&&label.length<100,'invalid_binding');
  const root=verifyRoot(folder),identity=repositoryIdentity(root);
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  const rows=read(),old=rows.find(r=>r.identity===identity);
  if(old){required(old.enabled&&old.mode===mode,'review_existing_grant');return old;}
  required(/^[a-f0-9-]{36}$/.test(repositoryId)&&!rows.some(r=>r.repositoryId===repositoryId),'invalid_repository');
  const tokenFile=path.join(home,repositoryId+'.token');
  fs.writeFileSync(tokenFile,randomBytes(32).toString('base64url'),{flag:'wx',mode:0o600});
  const scopes=Array.from(new Set(Object.values(contract).flatMap(t=>t.scope))).filter(x=>mode==='development'||!['coding.submit','coding.read','verification.run'].includes(x));
  const entry={repositoryId,label,mode,root,identity,tokenFile,scopes,managed:mode==='builder',write:mode==='development',enabled:true};
  update([...rows,entry]);
  return entry;
}
function valid(schema,v){
  if(schema.const!=null)return v===schema.const;
  if(schema.type==='array')return Array.isArray(v)&&v.length<=schema.maxItems&&v.every(x=>valid(schema.items,x));
  if(schema.type==='integer')return Number.isSafeInteger(v)&&v>=schema.minimum&&v<=schema.maximum;
  return typeof v==='string'&&!!v.trim()&&v.length<=(schema.maxLength||300)&&(!schema.pattern||new RegExp(schema.pattern).test(v))&&(!schema.enum||schema.enum.includes(v));
}
function permitted(b,n){
  return Object.hasOwn(contract,n)&&contract[n].scope.every(s=>b.scopes.includes(s))&&
    (!['submit_prompt','cancel_work','run_verification'].includes(n)||b.write&&!b.managed);
}
function check(b,n,a){
  required(permitted(b,n),'tool_not_granted');
  const {properties,required:keys}=contract[n].inputSchema;
  required(a&&a.repositoryId===b.repositoryId&&keys.every(k=>Object.hasOwn(a,k))&&
    Object.keys(a).every(k=>Object.hasOwn(properties,k)&&valid(properties[k],a[k])),'invalid_arguments');
  required(repositoryIdentity(b.root)===b.identity,'repository_replaced');
}
function eligible(root,file,inventory){
  if(!file||file.includes('\\')||file.includes(':')||path.isAbsolute(file)||file.split('/').some(x=>!x||x==='.'||x==='..')||privatePath(file))return false;
  const target=path.join(root,file);
  if(!inventory.some(e=>e.file===file))return false;
  try{
    const info=fs.lstatSync(target);
    return info.isFile()&&info.nlink===1&&info.size<=2000000&&fs.realpathSync.native(target)===target;
  }catch{return false;}
}
async function graph(root,name,args={},ms=6000){
  const r=await fetch('http://127.0.0.1:5288/api/codeforest/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(ms),
    headers:{'content-type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:{repo:root,...args}}})});
  const reply=(await r.json()).result;
  required(!reply?.isError&&reply?.content?.length,'graph_unavailable');
  return JSON.parse(reply.content[0].text);
}
async function view(root){
  const {views}=await graph(root,'get_selection',{},1500);
  required(views?.length===1,'select_one_graph_view');return views[0];
}
// A single runner broadcasts a result to every subscribed view. Never add copies
// together or choose between conflicting runs. Interactive selection stays per view.
export function verificationFromViews(views){
  const reports=views.map(v=>v.verification).filter(v=>v?.running||v?.summary);
  if(!reports.length)return null;
  const [first]=reports;
  if(reports.some(r=>!isDeepStrictEqual(first,r)))return {state:'unavailable',reason:'different_view_results'};
  return {...first,source:'active_view',reportingViews:reports.length};
}
export async function localConnection(root,body){
  const real=fs.realpathSync.native(root);
  const row=read().find(b=>b.enabled&&b.root===real);
  if(!row)return null;
  const res=await fetch('http://127.0.0.1:5292/local',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+fs.readFileSync(row.tokenFile,'utf8').trim(),
      'x-local-control':fs.readFileSync(path.join(home,'control.key'),'utf8')},
    signal:AbortSignal.timeout(body.action==='status'?15000:30000),body:JSON.stringify(body)});
  const payload=await res.json();
  if(!res.ok)throw Error(payload.error||'connection_failed');
  return payload;
}
// The public tool never accepts caller identity or a trust flag as an argument.
function verifiedCaller(row,headers,body){
  const scope=headers['x-codeforest-scope'],signature=headers['x-codeforest-proof'];
  if(!scope&&!signature)return null;
  required(/^[a-f0-9]{64}:[a-f0-9]{64}:[0-9]+$/.test(scope||''),'invalid_identity');
  const key=fs.readFileSync(path.join(home,'control.key'),'utf8').trim();
  const expected=createHmac('sha256',key).update(row.repositoryId+'\n'+scope+'\n'+body).digest('hex');
  required(key.length>=40&&match(signature,expected),'invalid_identity');
  const [account,connector,grant]=scope.split(':');
  return {account,connector,grant};
}
const senderKey=scope=>scope?createHash('sha256').update(scope.account+':'+scope.connector).digest('hex'):undefined;
function safeText(e){
  const s=String(e?.message||'');
  return /^[a-z][a-z0-9_]{1,65}$/.test(s)?s:'provider_unavailable';
}
export class Destination {
  constructor(binding){
    this.b=binding;this.root=binding.root;this.tests=new Map();
    this.directory=stateRoot(this.root,binding.repositoryId);
    this.store=new Receipts(this.directory);
    this.deepseek=new DeepSeekCoder(binding,this.store);
  }
  async refreshDeepseek(){
    let info=await this.deepseek.discover();
    if(info.state==='ready'&&info.taskStatus==='idle'){
      const pending=this.store.list(info.threadId,0).find(item=>item.coderId==='deepseek'&&!terminalState(item.state));
      if(pending){
        try{await this.deepseek.status({repositoryId:this.b.repositoryId,coderId:'deepseek',threadId:info.threadId,requestId:pending.requestId});}
        catch{/* A failed completion check must not hide the live session. */}
        info=await this.deepseek.discover();
      }
    }
    return info;
  }
  review(handoff){
    if(!handoff)return null;
    const findings=this.deepseek.reviews.getFindings(handoff.id);
    return {id:handoff.id,requestId:handoff.requestId,origin:handoff.origin,goal:handoff.goal,baseline:handoff.baseline,
      final:handoff.final,scope:handoff.scope,verification:handoff.verification,
      missingEvidence:handoff.missingEvidence||[],findings:findings?.findings||[],
      ...(findings?.summary?{findingsSummary:findings.summary}:{}),
      ...(findings?.reviewer?{findingsReviewer:findings.reviewer}:{}),
      ...(findings?.publishedAt?{findingsPublishedAt:findings.publishedAt}:{}),completedAt:handoff.completedAt};
  }
  async localState(){
    const deepseek=await this.refreshDeepseek();
    const handoff=new ReviewHandoffs(this.root,this.b.repositoryId).latest();
    return {repositoryId:this.b.repositoryId,label:this.b.label,...deepseek,
      completedResponse:lastCompleted(this.store,deepseek.sessionId),review:this.review(handoff)};
  }
  /** Drop every request, review handoff, test record and in-memory session for this repository. */
  resetSession(){
    const cleared=this.store.clear();
    const files=clearSessionFiles(this.directory);
    this.tests.clear();
    this.deepseek.reset();
    return {repositoryId:this.b.repositoryId,cleared:{...cleared,...files}};
  }
  async local(action){
    if(action==='status')return this.localState();
    if(action==='session-status')return {deepseek:await this.refreshDeepseek()};
    if(action==='reset')return this.resetSession();
    throw Error('unsupported_action');
  }
  close(){this.store.close();}
  async invoke(name,a,scope=null){
    const {b,root,store}=this;
    check(b,name,a);
    const sender=senderKey(scope);
    if(['submit_prompt','work_status','cancel_work'].includes(name)){
      const prior=store.get(a.requestId);
      required(!prior?.sender||prior.sender===sender,'target_mismatch');
    }
    if(name==='repository_status'){
      const {stdout}=await git('git',['-C',root,'--no-optional-locks','status','--porcelain=v2','--branch','--untracked-files=no','--','__codeforest_identity__'],{windowsHide:true,timeout:7500});
      const [head,ref]=stdout.replaceAll('\r','').split('\n');
      const branch=ref?.replace('# branch.head ','');
      return {repositoryId:b.repositoryId,label:b.label,head:head.replace('# branch.oid ',''),branch:branch==='(detached)'?'HEAD (no branch)':branch,managed:b.managed};
    }
    if(name==='connected_coder'){
      const deepseek=await this.refreshDeepseek();
      const deepseekCoder={...deepseek,completedResponse:lastCompleted(store,this.deepseek.sessionId)};
      const handoff=new ReviewHandoffs(root,b.repositoryId).latest();
      return {...deepseek,completedResponse:deepseekCoder.completedResponse,
        reviewAssignment:this.review(handoff),coders:[deepseekCoder]};
    }
    if(name==='recent_requests'){
      required(a.threadId===this.deepseek.sessionId||store.list(a.threadId,0,sender).length>0,'target_mismatch');
      return {repositoryId:b.repositoryId,threadId:a.threadId,items:store.list(a.threadId,a.offset,sender)};
    }
    if(name==='author_goal'){
      required(a.approved===true,'execution_not_authorized');
      required(a.coderId==='deepseek','coder_does_not_support_native_goal');
      const info=await this.deepseek.discover();
      required(info.state==='ready'&&info.threadId===a.threadId,'coder_unavailable');
      return this.deepseek.authorGoal(a);
    }
    if(name==='submit_prompt'){
      required(a.coderId==='deepseek','coder_unavailable');
      required(a.approved===true,'execution_not_authorized');
      required(a.mode!=='message','read_only_message_unsupported');
      const current=await this.invoke('repository_status',{repositoryId:b.repositoryId});
      required(current.branch===a.expectedBranch&&current.head===a.expectedHead&&current.head,'stale_revision');
      const info=await this.deepseek.discover();
      required(info.state==='ready'&&info.threadId===a.threadId,'coder_unavailable');
      if(a.files?.length||a.tests?.length){
        const inventory=(await prepareInventory(root)).inventory;
        required([...(a.files||[]),...(a.tests||[])].every(f=>eligible(root,f,inventory)),'path_unavailable');
        required((a.tests||[]).every(f=>inventory.some(e=>e.kind==='test'&&e.file===f)),'test_required');
      }
      return this.deepseek.submit(a,senderKey(scope));
    }
    if(name==='work_status'){
      required(a.coderId==='deepseek','coder_unavailable');
      return this.deepseek.status(a);
    }
    if(name==='cancel_work'){
      required(a.coderId==='deepseek','coder_unavailable');
      return this.deepseek.cancel(a);
    }
    if(name==='verification_results'){
      if(a.requestId&&this.tests.has(a.requestId))return this.tests.get(a.requestId);
      if(a.requestId){
        const recorded=store.test(a.requestId);
        if(recorded)return recorded;
        throw Error('verification_unavailable');
      }
      try{
        const {views}=await graph(root,'get_selection',{},4500);
        const active=verificationFromViews(views);
        if(active)return active;
      }catch{/* A closed view leaves durable verification available. */}
      return store.latestTest()||{state:'unavailable',reason:'no_recorded_verification'};
    }
    if(name==='run_verification'){
      if(this.tests.has(a.requestId))return this.tests.get(a.requestId);
      if(store.test(a.requestId))return store.test(a.requestId);
      const inventory=(await prepareInventory(root)).inventory;
      required(a.tests.length&&a.tests.every(f=>eligible(root,f,inventory)&&inventory.some(e=>e.kind==='test'&&e.file===f)),'test_required');
      const {status:git}=await readChanges(root,undefined,undefined,true);
      required(git.head===a.expectedHead&&git.branch===a.expectedBranch,'stale_revision');
      const key=path.join(this.directory,'verify-'+a.requestId+'.json');
      required(!fs.existsSync(key),'outcome_unknown');
      const report={state:'running',requestId:a.requestId,tests:a.tests,head:git.head};
      store.recordTest(a.requestId,report,true);
      this.tests.set(a.requestId,report);
      void runTests(root,{paths:a.tests,timeoutMs:180000}).then(r=>{
        report.state='completed';report.summary=r.summary;report.cases=r.tests.slice(0,100).map(({file,name,status})=>({file,name,status}));
        report.incomplete=r.runs.some(t=>t.timedOut||!t.passed&&!t.results.some(test=>test.status==='failed'));
      },()=>{report.state='failed';}).finally(()=>store.recordTest(a.requestId,report));
      return report;
    }
    if(['show_files','get_selection','propose'].includes(name)){
      let selected;
      try{selected=await view(root);}catch(e){
        if(name==='get_selection')return {available:false,reason:'one_open_view_required'};
        throw e;
      }
      if(name==='get_selection')return {available:true,files:selected.files,tests:selected.tests,plan:selected.plan,follow:selected.follow};
      const r=await graph(root,'focus_files',{view:selected.view,action:name==='propose'?'propose':'focus',files:a.files,tests:a.tests,entities:a.entities});
      return {delivered:r.delivered?.length===1,following:selected.follow,plan:r.plan};
    }
    if(name==='review_changes'||name==='git_diff'){
      let job=a.requestId?store.get(a.requestId):null;
      if(job&&!job.files)job=null;
      if(a.requestId&&!job)throw Error('baseline_unavailable');
      if(!job)try{const p=(await view(root)).plan;if(p)job={...p,head:p.startCommit};}catch{/* Git evidence exists independently. */}
      const {status,patch}=await readChanges(root,job?.head,name==='git_diff'?a.file:undefined);
      if(name==='git_diff'){
        return {base:status.base,path:a.file,diff:patch.diff.slice(0,24000),truncated:patch.truncated||patch.diff.length>24000};
      }
      const changes=status.entries.map(e=>({path:e.path,from:e.from,code:e.code,staged:e.staged,
        earlier:job?.preexisting?job.preexisting.includes(e.path)||job.preexisting.includes(e.from):null,
        planned:job?job.files.includes(e.path)||job.files.includes(e.from):null}));
      return {head:status.head,base:status.base,plan:job?.files||null,unchanged:job?.files.filter(f=>!changes.some(c=>c.path===f||c.from===f)),
        unexpected:job?changes.filter(c=>!c.planned).length:null,...limit(changes,a.offset)};
    }
    if(name==='search_cbm'){
      const r=await graph(root,'search_cbm',{query:a.query,mode:'symbols',limit:30,offset:a.offset,direction:a.direction},45000);
      return {matches:r.matches,more:r.more,trace:r.trace};
    }
    const data=await prepareInventory(root),allowed=f=>eligible(root,f,data.inventory);
    if(name==='list_entities')return limit(listEntities(root).entities.map(({name,codeCount,testCount,page})=>({name,codeCount,testCount,page})),a.offset);
    if(name==='get_entity'){
      const e=data.entities.find(e=>e.name===a.entity);required(e,'unknown_entity');
      return {entity:a.entity,...limit(e.code.filter(x=>allowed(x.file)).map(({file,relationship})=>({file,relationship})),a.offset)};
    }
    const file=name==='read_wiki'?data.entities.find(e=>e.name===a.entity)?.page:a.file;
    required(allowed(file),'path_unavailable');
    if(name==='file_context')return getFileContext(root,file);
    if(name==='read_wiki')required(file.startsWith('docs/entities/')&&file.endsWith('.md'),'wiki_required');
    const lines=fs.readFileSync(path.join(root,file),'utf8').split(/\r?\n/),start=Math.max(0,(a.startLine||1)-1);
    const text=lines.slice(start,start+160).join('\n');
    return {file,startLine:start+1,totalLines:lines.length,content:text.slice(0,24000),truncated:text.length>24000||start+160<lines.length};
  }

}
const terminalState=state=>['completed','cancelled','failed'].includes(state);

function reply(res,status,value){
  res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
  res.end(JSON.stringify(value));
}
export function provider({port=5292}={}){
  const connected=new Map();
  function dest(b){
    const key=b.repositoryId;
    let d=connected.get(key);
    if(d&&JSON.stringify(d.b)!==JSON.stringify(b)){d.close();connected.delete(key);d=null;}
    if(!d){d=new Destination(b);connected.set(key,d);}
    return d;
  }
  const server=createServer({requestTimeout:15000},async(req,res)=>{
    let id;
    try{
      if(req.headers.origin||req.headers.host!=='127.0.0.1:'+server.address().port||req.method!=='POST'||
        !['/mcp','/local'].includes(req.url)||!req.headers['content-type']?.startsWith('application/json'))return reply(res,403,{error:'denied'});
      const rows=read();
      const row=rows.find(b=>b.enabled&&fs.existsSync(b.tokenFile)&&match(req.headers.authorization,'Bearer '+fs.readFileSync(b.tokenFile,'utf8').trim()));
      if(!row)return reply(res,401,{error:'invalid_grant'});
      let raw='';req.setEncoding('utf8');for await(const chunk of req){raw+=chunk;required(raw.length<64000,'payload_too_large');}
      const m=JSON.parse(raw);id=m.id;
      const d=dest(row);
      if(req.url==='/local'){
        required(match(req.headers['x-local-control'],fs.readFileSync(path.join(home,'control.key'),'utf8')),'local_only');
        return reply(res,200,await d.local(m.action));
      }
      const send=result=>reply(res,200,{jsonrpc:'2.0',id,result});
      if(m.method==='initialize')return send({protocolVersion:'2025-03-26',serverInfo:{name:'codeforest',version:'1.2.0'},capabilities:{tools:{},resources:{}},_meta:{repositoryId:row.repositoryId}});
      if(m.method==='notifications/initialized'){res.writeHead(202);res.end();return;}
      if(m.method==='ping')return send({});
      const workbenchAllowed=['metadata.read','structure.read','docs.read'].every(scope=>row.scopes.includes(scope));
      if(m.method==='resources/list')return send({resources:workbenchAllowed?[{uri:WORKBENCH_URI,name:'CodeForest',mimeType:'text/html;profile=mcp-app'}]:[]});
      if(m.method==='resources/read'){
        required(workbenchAllowed&&m.params?.uri===WORKBENCH_URI,'tool_not_granted');
        const html=await mcpWorkbenchHtml();
        required(read().some(b=>b.enabled&&JSON.stringify(b)===JSON.stringify(row)),'access_revoked');
        return send({contents:[{uri:WORKBENCH_URI,mimeType:'text/html;profile=mcp-app',
          text:html,_meta:{ui:{csp:{connectDomains:[],resourceDomains:[]}}}}]});
      }
      if(m.method==='tools/list')return send({tools:[
        ...Object.entries(contract).filter(([n])=>permitted(row,n)).map(([name,t])=>({name,description:t.description,inputSchema:t.inputSchema})),
        ...(workbenchAllowed?[WORKBENCH_OPEN,WORKBENCH_READ]:[]),
      ]});
      if(m.method!=='tools/call')return reply(res,200,{jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}});
      if(m.params?.name===WORKBENCH_OPEN.name){
        required(workbenchAllowed&&Object.keys(m.params.arguments||{}).length===0,'invalid_arguments');
        return send({content:[{type:'text',text:'CodeForest workspace opened.'}]});
      }
      if(m.params?.name===WORKBENCH_READ.name){
        const args=m.params.arguments;
        required(workbenchAllowed&&args&&typeof args==='object'&&!Array.isArray(args)&&
          Object.keys(args).every(key=>['resource','query'].includes(key)),'invalid_arguments');
        required(repositoryIdentity(row.root)===row.identity,'repository_replaced');
        const data=await readWorkbench(d,args.resource,args.query);
        required(read().some(b=>b.enabled&&JSON.stringify(b)===JSON.stringify(row)),'access_revoked');
        required(JSON.stringify(data).length<3000000,'result_too_large');
        return send({content:[{type:'text',text:'Workspace data ready.'}],structuredContent:data});
      }
      const result=await d.invoke(m.params?.name,m.params?.arguments,verifiedCaller(row,req.headers,raw));
      required(read().some(b=>b.enabled&&JSON.stringify(b)===JSON.stringify(row)),'access_revoked');
      const text=JSON.stringify(result);
      required(text.length<100000,'result_too_large');
      return send({content:[{type:'text',text}],structuredContent:result});
    }catch(e){
      const error=safeText(e);
      if(req.url==='/local')return reply(res,400,{error});
      reply(res,200,{jsonrpc:'2.0',id,result:{isError:true,content:[{type:'text',text:error}],structuredContent:{error}}});
    }
  });
  server.once('listening',()=>{
    for(const b of read())if(b.enabled)try{dest(b);}catch{/* A missing checkout cannot disable other bindings. */}
  });
  server.on('close',()=>{for(const d of connected.values())d.close();});
  return server.listen(port,'127.0.0.1');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [action,folder,label,mode,rid]=process.argv.slice(2);
  if(action==='register'){
    const b=register(folder,label,mode,rid);console.log(JSON.stringify({repositoryId:b.repositoryId,label:b.label,mode:b.mode}));
  }else if(action==='revoke'){
    const rows=read(),entry=rows.find(b=>b.repositoryId===folder);
    required(entry,'unknown_repository');entry.enabled=false;update(rows);
  }else if(action==='serve'){
    fs.mkdirSync(home,{recursive:true,mode:0o700});
    if(!fs.existsSync(path.join(home,'control.key')))fs.writeFileSync(path.join(home,'control.key'),randomBytes(32).toString('base64url'),{mode:0o600,flag:'wx'});
    provider().once('listening',()=>console.log('CodeForest provider ready on loopback port 5292.'));
  }else throw Error('Use register <worktree> <label> inspect|development|builder, revoke <repositoryId> or serve.');
}
