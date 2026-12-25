// Entity: Agent Integration
// Relationship: Checks worktree grants and the authenticated connector identity before forwarding trusted messages or requesting local task consent.
// Entity: Change Review
// Relationship: Compares authorized work with its starting Git revision and returns independent verification evidence.
import {createServer} from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes,timingSafeEqual,createHmac,createHash} from 'node:crypto';
import {Coding,repositoryIdentity,verifyRoot} from './coding.mjs';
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

export const contract=JSON.parse(fs.readFileSync(new URL('./codeforest_v1.json',import.meta.url),'utf8'));
export const home=process.env.CODEFOREST_CONNECTION_DIR||path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'CodeForest','connections');
const settings=path.join(home,'repositories.json');
const read=()=>fs.existsSync(settings)?JSON.parse(fs.readFileSync(settings,'utf8')):[];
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
    signal:AbortSignal.timeout(body.action==='status'?5000:30000),body:JSON.stringify(body)});
  const payload=await res.json();
  if(!res.ok)throw Error(payload.error||'connection_failed');
  return payload;
}
function approval(a){return {id:a.requestId,mode:a.mode||'task',threadId:a.threadId,prompt:a.prompt,files:a.files,tests:a.tests,preserve:a.preserve,branch:a.expectedBranch,head:a.expectedHead};}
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
function messagingGrant(row,scope){
  if(!scope||!row.write||row.managed||!permitted(row,'submit_prompt'))return false;
  try{
    const access=JSON.parse(fs.readFileSync(path.join(home,'access.json'),'utf8'));
    const grants=access.accounts?.[scope.account]?.filter(a=>a.repositoryId===row.repositoryId&&a.enabled===true);
    const g=grants?.[0];
    return access.enabled===true&&access.version===1&&grants?.length===1&&g.management==='independent'&&
      String(g.validAfter||0)===scope.grant&&contract.submit_prompt.scope.every(s=>g.permissions.includes(s));
  }catch{return false;}
}
const senderKey=scope=>scope?createHash('sha256').update(scope.account+':'+scope.connector).digest('hex'):undefined;
function safeText(e){
  const s=String(e?.message||'');
  return /^[a-z][a-z0-9_]{1,65}$/.test(s)?s:'provider_unavailable';
}
export class Destination {
  constructor(binding){
    this.b=binding;this.root=binding.root;this.tests=new Map();
    this.coder=new Coding(binding,event=>{
      if(terminalState(event.state))this.finish(event).catch(()=>{});
    });
    this.deepseek=new DeepSeekCoder(binding,this.coder.store);
  }
  get pending(){
    if(!this.coder.threadId)return null;
    const pending=this.coder.store.pending(this.coder.threadId);
    if(pending&&!pending.explicitParent)delete pending.parentRequestId;
    return pending;
  }
  start(){
    if(this.b.write&&!this.b.managed)void this.coder.connect().catch(()=>{});
  }
  async finish(event){
    const job=this.coder.recent.get(event.requestId);
    if(!job?.view)return;
    const selected=await view(this.root);
    if(job.view&&selected.view===job.view&&selected.follow)await graph(this.root,'focus_files',{view:selected.view,action:'review'});
  }
  localState(){
    const job=this.coder.current;
    const scope=this.caller||this.coder.trust;
    const canTrust=messagingGrant(this.b,scope);
    const messaging=scope?{account:scope.account.slice(0,16),connector:scope.connector.slice(0,12),
      key:senderKey(scope)+':'+scope.grant,canTrust,enabled:canTrust&&this.coder.trusted(scope),canRevoke:!!this.coder.trust}:undefined;
    return {repositoryId:this.b.repositoryId,label:this.b.label,...this.coder.info(),messaging,incoming:this.pending?approval(this.pending):undefined,
      liveWork:this.coder.liveActivity.snapshot(this.coder.connection==='ready',!!job),
      waiting:job?.question?{requestId:job.requestId,question:job.question}:undefined};
  }
  async local(action,id,answer){
    const c=this.coder;
    if(action==='status')return this.localState();
    if(action==='session-status')return {deepseek:await this.deepseek.discover()};
    if(action==='threads'||action==='select-thread'){
      required(this.b.write&&!this.b.managed&&(c.connection==='ready'||c.connection==='unbound')&&!c.current&&!this.pending,'thread_busy');
      c.check();
      if(action==='threads')return {...this.localState(),threads:await c.session.conversations()};
      await c.selectThread(answer);
      return this.localState();
    }
    if(['trust','revoke-trust'].includes(action)){
      required(id&&id===c.threadId,'target_mismatch');
      c.check();
      if(action==='revoke-trust')c.setTrust(null);
      else if(action==='trust'){
        const m=this.localState().messaging;
        required(m?.canTrust&&answer===m.key&&this.caller&&c.connection==='ready','invalid_identity');
        c.setTrust(this.caller);
      }
      return this.localState();
    }
    if(action==='connect'){await c.connect();return this.localState();}
    if(action==='accept'||action==='decline'){
      const a=this.pending;required(a&&id===a.requestId,'stale_request');
      if(action==='decline'){this.reject(a);return this.localState();}
      const {status}=await readChanges(this.root,undefined,undefined,true);
      const result=c.submit(a,true,status);
      const job=c.recent.get(id);
      if(job){
        job.view=a.view;
        if(a.view&&(job.files.length||job.tests.length)){
          void graph(this.root,'focus_files',{view:a.view,action:'propose',files:job.files,tests:job.tests,startCommit:job.head,preexisting:job.preexisting}).catch(()=>{});
        }
      }
      return result;
    }
    if(action==='cancel')return c.cancel({repositoryId:this.b.repositoryId,threadId:c.threadId,requestId:id,approved:true});
    const j=c.current;
    required(j&&j.requestId===id&&j.rpcId!=null,'stale_approval');
    const q=j.question;
    if(q.kind==='item/tool/requestUserInput'){
      required(action==='answer'&&typeof answer==='string'&&answer.trim()&&q.questions.length===1,'one_answer_required');
      c.session.send({id:j.rpcId,result:{answers:{[j.questionId]:{answers:[answer]}}}});
    }else{
      required(['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(q.kind)&&['allow','deny'].includes(action),'unsupported_approval');
      if(action==='allow'&&q.kind==='item/fileChange/requestApproval')required(q.paths?.length,'missing_file_list');
      if(action==='allow'&&q.kind==='item/commandExecution/requestApproval')required(q.command&&q.cwd,'missing_command');
      c.session.send({id:j.rpcId,result:{decision:action==='allow'?'accept':'decline'}});
    }
    delete j.question;delete j.rpcId;j.state='running';
    return this.localState();
  }
  reject(a){this.coder.decline(a.requestId);}
  async invoke(name,a,scope=null){
    const {b,root,coder}=this;
    check(b,name,a);
    const sender=senderKey(scope);
    if(scope&&['connected_coder','submit_prompt'].includes(name)&&messagingGrant(b,scope))this.caller=scope;
    if(['submit_prompt','work_status','cancel_work'].includes(name)){
      const prior=coder.store.get(a.requestId);
      required(!prior?.sender||prior.sender===sender,'target_mismatch');
    }
    if(name==='repository_status'){
      const {stdout}=await git('git',['-C',root,'--no-optional-locks','status','--porcelain=v2','--branch','--untracked-files=no','--','__codeforest_identity__'],{windowsHide:true,timeout:7500});
      const [head,ref]=stdout.replaceAll('\r','').split('\n');
      const branch=ref?.replace('# branch.head ','');
      return {repositoryId:b.repositoryId,label:b.label,head:head.replace('# branch.oid ',''),branch:branch==='(detached)'?'HEAD (no branch)':branch,managed:b.managed};
    }
    if(name==='connected_coder'){
      const codexInfo=coder.info(),codexActivity=coder.liveActivity.snapshot(coder.connection==='ready',!!coder.current);
      const deepseek=await this.deepseek.discover();
      const codex={...codexInfo,coderId:'codex',harness:'codex',repository:root,sessionId:codexInfo.threadId,
        title:codexInfo.title||null,permission:codexInfo.permission||null,nativeGoal:false,goal:null,
        taskStatus:coder.current?.state||(coder.connection==='ready'?'idle':coder.connection),
        completedResponse:lastCompleted(coder.store,coder.threadId),activity:codexActivity};
      const deepseekCoder={...deepseek,
        completedResponse:lastCompleted(coder.store,this.deepseek.sessionId)};
      return {...codexInfo,messagePolicy:coder.trusted(scope)&&messagingGrant(b,scope)?'trusted':'ask',
        activity:codexActivity,coders:[codex,deepseekCoder]};
    }
    if(name==='recent_requests'){
      required(a.threadId===coder.threadId||a.threadId===this.deepseek.sessionId||coder.store.list(a.threadId,0,sender).length>0,'target_mismatch');
      const selected=coder.store.list(a.threadId,a.offset,sender);
      for(const item of selected)if(item.coderId==='codex'&&item.threadId!==coder.threadId&&!terminalState(item.state)&&
        item.approval!=='pending'&&item.requestId!==coder.current?.requestId)item.state='outcome_unknown';
      return {repositoryId:b.repositoryId,threadId:a.threadId,items:selected};
    }
    if(name==='author_goal'){
      required(a.approved===true,'execution_not_authorized');
      required(a.coderId==='deepseek','coder_does_not_support_native_goal');
      const info=await this.deepseek.discover();
      required(info.state==='ready'&&info.threadId===a.threadId,'coder_unavailable');
      return this.deepseek.authorGoal(a);
    }
    if(name==='submit_prompt'){
      if(a.coderId==='deepseek'){
        required(a.approved===true,'execution_not_authorized');
        const current=await this.invoke('repository_status',{repositoryId:b.repositoryId});
        required(current.branch===a.expectedBranch&&current.head===a.expectedHead&&current.head,'stale_revision');
        const info=await this.deepseek.discover();
        required(info.state==='ready'&&info.threadId===a.threadId,'coder_unavailable');
        return this.deepseek.submit(a,senderKey(scope));
      }
      coder.assertTarget(a);
      if(coder.store.get(a.requestId))return coder.offer(a);
      required(a.approved===true&&coder.connection==='ready','coder_unavailable');
      required(!coder.current&&!this.pending,'thread_busy');
      const r=await this.invoke('repository_status',{repositoryId:b.repositoryId});
      required(r.branch===a.expectedBranch&&r.head===a.expectedHead&&r.head,'stale_revision');
      if(a.mode==='message'){
        required(!a.files?.length&&!a.tests?.length&&!a.preserve?.length,'invalid_arguments');
        // Check again after the asynchronous Git read. Never promote an older pending record.
        if(coder.store.get(a.requestId))return coder.offer(a);
        required(!coder.current&&!this.pending,'thread_busy');
        if(coder.trusted(scope)&&messagingGrant(b,scope)){
          required(read().some(entry=>entry.enabled&&JSON.stringify(entry)===JSON.stringify(b)),'access_revoked');
          return coder.submit({...a,sender},false,{...r,entries:[]},scope);
        }
        return coder.offer({...a,sender});
      }
      if(a.files?.length||a.tests?.length){
        const inventory=(await prepareInventory(root)).inventory;
        required([...(a.files||[]),...(a.tests||[])].every(f=>eligible(root,f,inventory)),'path_unavailable');
        required((a.tests||[]).every(f=>inventory.some(e=>e.kind==='test'&&e.file===f)),'test_required');
      }
      required(!this.pending&&!coder.current,'thread_busy');
      try{a={...a,view:(await view(root)).view};}catch{/* The owner can open the Inspector later. */}
      return coder.offer({...a,sender});
    }
    if(name==='work_status'){
      const result=a.coderId==='deepseek'?await this.deepseek.status(a):await coder.status(a);
      if(result.question)result.question={kind:result.question.kind,questions:result.question.questions,localDecisionRequired:true};
      return result;
    }
    if(name==='cancel_work'){
      if(a.coderId==='deepseek')return this.deepseek.cancel(a);
      coder.assertTarget(a);
      if(this.pending?.requestId===a.requestId)this.reject(this.pending);
      return coder.current?.requestId===a.requestId?await coder.cancel(a):await coder.status(a);
    }
    if(name==='verification_results'){
      if(a.requestId&&this.tests.has(a.requestId))return this.tests.get(a.requestId);
      if(a.requestId){
        const recorded=coder.store.test(a.requestId);
        if(recorded)return recorded;
        throw Error('verification_unavailable');
      }
      try{
        const {views}=await graph(root,'get_selection',{},4500);
        const active=verificationFromViews(views);
        if(active)return active;
      }catch{/* A closed view leaves durable verification available. */}
      return coder.store.latestTest()||{state:'unavailable',reason:'no_recorded_verification'};
    }
    if(name==='run_verification'){
      if(this.tests.has(a.requestId))return this.tests.get(a.requestId);
      if(coder.store.test(a.requestId))return coder.store.test(a.requestId);
      const inventory=(await prepareInventory(root)).inventory;
      required(a.tests.length&&a.tests.every(f=>eligible(root,f,inventory)&&inventory.some(e=>e.kind==='test'&&e.file===f)),'test_required');
      const {status:git}=await readChanges(root,undefined,undefined,true);
      required(git.head===a.expectedHead&&git.branch===a.expectedBranch,'stale_revision');
      const key=path.join(coder.directory,'verify-'+a.requestId+'.json');
      required(!fs.existsSync(key),'outcome_unknown');
      const report={state:'running',requestId:a.requestId,tests:a.tests,head:git.head};
      coder.store.recordTest(a.requestId,report,true);
      this.tests.set(a.requestId,report);
      void runTests(root,{paths:a.tests,timeoutMs:180000}).then(r=>{
        report.state='completed';report.summary=r.summary;report.cases=r.tests.slice(0,100).map(({file,name,status})=>({file,name,status}));
        report.incomplete=r.runs.some(t=>t.timedOut||!t.passed&&!t.results.some(test=>test.status==='failed'));
      },()=>{report.state='failed';}).finally(()=>coder.store.recordTest(a.requestId,report));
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
      let job=a.requestId?coder.recent.get(a.requestId)||coder.store.get(a.requestId):null;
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
    if(d&&JSON.stringify(d.b)!==JSON.stringify(b)){d.coder.session.close();connected.delete(key);d=null;}
    if(!d){d=new Destination(b);connected.set(key,d);d.start();}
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
        return reply(res,200,await d.local(m.action,m.requestId,m.answer));
      }
      const send=result=>reply(res,200,{jsonrpc:'2.0',id,result});
      if(m.method==='initialize')return send({protocolVersion:'2025-03-26',serverInfo:{name:'codeforest',version:'1.2.0'},capabilities:{tools:{}},_meta:{repositoryId:row.repositoryId}});
      if(m.method==='notifications/initialized'){res.writeHead(202);res.end();return;}
      if(m.method==='ping')return send({});
      if(m.method==='tools/list')return send({tools:Object.entries(contract).filter(([n])=>permitted(row,n)).map(([name,t])=>({name,description:t.description,inputSchema:t.inputSchema}))});
      if(m.method!=='tools/call')return reply(res,200,{jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}});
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
  server.on('close',()=>{for(const d of connected.values())d.coder.session.close();});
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
