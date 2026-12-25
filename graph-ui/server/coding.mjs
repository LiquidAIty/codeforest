// Entity: Agent Integration
// Relationship: Binds approved work to a native thread and keeps durable receipts separate from local live activity.
import {Receipts} from './receipts.mjs';
import {randomUUID,createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {CodexSession} from './codex-session.mjs';
import {CodexActivity} from './codex-activity.mjs';
import {runGit,gitStatus} from './git-tools.mjs';

// Record outcomes only. Command arguments and output can contain private data.
function commandIssues(items,issues={failed:0,declined:0,lastExitCode:null}){
  for(const item of items){
    if(item.type!=='commandExecution'||!['failed','declined'].includes(item.status))continue;
    issues[item.status]++;
    issues.lastExitCode=Number.isInteger(item.exitCode)?item.exitCode:null;
  }
  return issues.failed||issues.declined?issues:undefined;
}

const canonical=p=>fs.realpathSync.native(path.resolve(p));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function verifyRoot(root){
  const actual=canonical(root);
  if(actual!==canonical(runGit(actual,['rev-parse','--show-toplevel']).trim()))throw Error('worktree_required');
  return actual;
}
export function stateRoot(root,repositoryId){
  if(!uuid.test(repositoryId))throw Error('invalid_repository');
  const git=gitDirectory(root);
  const dir=path.join(git,'codeforest',repositoryId);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(canonical(dir)!==dir)throw Error('invalid_binding');
  return dir;
}
const save=(file,data)=>{
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);
};
function load(file){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
}
function gitDirectory(root){
  const candidate=path.join(root,'.git');
  const info=fs.lstatSync(candidate);
  if(info.isDirectory())return canonical(candidate);
  if(!info.isFile())throw Error('invalid_git_directory');
  return canonical(runGit(root,['rev-parse','--absolute-git-dir']).trim());
}
export function repositoryIdentity(root){
  const git=gitDirectory(root);
  const stat=fs.statSync(git,{bigint:true});
  return createHash('sha256').update(JSON.stringify([canonical(root),git,String(stat.ino),String(stat.birthtimeNs)])).digest('hex');
}
export const terminal=new Set(['completed','failed','cancelled']);
export class Coding {
  constructor(binding,notify=()=>{},Session=CodexSession){
    this.binding=binding;this.notify=notify;
    this.root=verifyRoot(binding.root);
    this.directory=stateRoot(this.root,binding.repositoryId);
    this.store=new Receipts(this.directory);
    this.file=path.join(this.directory,'thread.json');
    const saved=load(this.file);
    this.threadId=saved?.threadId||null;
    this.threadKind=saved?.threadKind||'existing';
    this.title=saved?.title||null;
    this.trust=saved?.trust||null;
    this.current=null;this.recent=new Map();
    this.liveActivity=new CodexActivity(this.root);
    this.session=new Session(this.root,(method,params,msg)=>this.observe(method,params,msg));
    this.connection='disconnected';
  }
  check(){
    if(repositoryIdentity(this.root)!==this.binding.identity)throw Error('repository_replaced');
  }
  async connect(){
    this.check();
    if(this.connection==='ready'||this.connection==='unbound')return this.info();
    if(this.connecting)return this.connecting;
    this.connection='connecting';
    this.connecting=(async()=>{
      const saved=load(this.file);
      try{
        if(!saved?.threadId){
          // Start only the native transport so the owner can list and choose a real conversation.
          // A missing selection never creates a hidden coding thread.
          if(typeof this.session.start==='function')await this.session.start(this.binding.write===true);
          this.threadId=null;this.title=null;this.threadKind='existing';
          this.connection='unbound';
          return this.info();
        }
        // A missing saved conversation must never silently become a new conversation.
        const caps=await this.session.connect(saved?.threadId,this.binding.write===true,this.threadKind==='existing');
        this.threadId=caps.threadId;this.model=caps.model;this.permission=caps.permission;this.title=caps.title||saved.title||null;
        this.connection='ready';
        this.saveSelection();
        return this.info();
      }catch(e){this.connection='disconnected';this.reason=e.message;throw e;}
      finally{this.connecting=null;}
    })();
    return this.connecting;
  }
  saveSelection(){
    save(this.file,{threadId:this.threadId,threadKind:this.threadKind,title:this.title||null,trust:this.trust});
  }
  setTrust(scope){
    this.check();
    const old=this.trust;
    this.trust=scope?{...scope,threadId:this.threadId,repositoryId:this.binding.repositoryId}:null;
    try{this.saveSelection();}catch(e){this.trust=old;throw e;}
  }
  trusted(scope){
    const t=this.trust;
    return !!(t&&scope&&t.account===scope.account&&t.connector===scope.connector&&t.grant===scope.grant&&
      t.repositoryId===this.binding.repositoryId&&t.threadId===this.threadId);
  }
  async selectThread(id){
    this.check();
    if(!uuid.test(id)||!['ready','unbound'].includes(this.connection)||this.current||(this.threadId&&this.store.pending(this.threadId)))throw Error('thread_busy');
    if(id===this.threadId)return;
    const previous=this.connection;
    this.connection='switching';
    try{
      if(typeof this.session.start==='function')await this.session.start(this.binding.write===true);
      const caps=await this.session.bindThread(id,this.binding.write===true,true);
      this.threadId=caps.threadId;this.model=caps.model;this.permission=caps.permission;this.title=caps.title||null;
      this.threadKind='existing';this.trust=null;this.saveSelection();
      this.liveActivity=new CodexActivity(this.root);
      this.connection='ready';
    }catch(e){
      this.connection=previous==='ready'&&this.session.threadId===load(this.file)?.threadId?'ready':previous;
      throw e;
    }
  }
  info(){
    const {repositoryId,label}=this.binding;
    return {repositoryId,label,coderId:'codex',threadId:this.threadId||load(this.file)?.threadId||null,
      threadKind:this.threadKind,title:this.title||null,state:this.connection,model:this.model,permission:this.permission,requestId:this.current?.requestId||null};
  }
  assertRequest(a){
    if(!a||!uuid.test(a.requestId))throw Error('uuid_required');
    if(a.repositoryId!==this.binding.repositoryId||typeof a.threadId!=='string'||!a.threadId||
      a.coderId!==undefined&&a.coderId!=='codex')throw Error('target_mismatch');
  }
  assertTarget(a){
    this.assertRequest(a);
    if(a.repositoryId!==this.binding.repositoryId||a.threadId!==this.threadId||!this.threadId||
      a.coderId!==undefined&&a.coderId!=='codex')throw Error('target_mismatch');
  }
  report(job){
    const {repositoryId,threadId,requestId,turnId,state,progress,question,finalResponse,head,branch,activity,verification}=job;
    return {repositoryId,coderId:'codex',threadId,requestId,turnId,state,progress,question,head,branch,activity,verification,
      mode:job.mode||'task',commandIssues:job.commandIssues,prompt:job.prompt,created:job.created,updated:job.updated,completedAt:job.completedAt||null,
      approval:job.approval||'not_recorded',approvedAt:job.approvedAt||null,parentRequestId:job.parentRequestId||null,failure:job.failure||null,
      ...(state==='completed'&&finalResponse?{finalResponse}:{})};
  }
  record(job){
    if(terminal.has(job.state))job.completedAt??=new Date().toISOString();
    this.store.update(job);
    this.notify(this.report(job));
  }
  digest(a){
    const fields=[a.repositoryId,a.threadId,a.expectedHead,a.expectedBranch,a.prompt,a.files||[],a.tests||[],a.preserve||[]];
    if(a.parentRequestId)fields.push(a.parentRequestId);
    if(a.mode==='message')fields.push('message');
    return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  }
  offer(a){
    this.assertTarget(a);
    const prior=this.store.get(a.requestId),digest=this.digest(a);
    if(prior){
      if(prior.digest!==digest||prior.threadId!==a.threadId)throw Error('request_conflict');
      return {...this.report(!terminal.has(prior.state)&&prior.approval!=='pending'&&this.current?.requestId!==prior.requestId?{...prior,state:'outcome_unknown'}:prior),duplicate:true};
    }
    if(this.binding.managed||!this.binding.write||a.approved!==true||this.connection!=='ready')throw Error('execution_not_authorized');
    if(this.current||this.store.pending(this.threadId))throw Error('thread_busy');
    const parentRequestId=a.parentRequestId||this.store.parent(this.threadId);
    if(parentRequestId){
      const parent=this.store.get(parentRequestId);
      if(!parent||parent.threadId!==this.threadId||parent.repositoryId!==a.repositoryId||!terminal.has(parent.state))throw Error('invalid_parent');
    }
    const record={...a,approval:'pending',state:'waiting_for_approval',head:a.expectedHead,branch:a.expectedBranch,
      digest,parentRequestId,explicitParent:!!a.parentRequestId,files:a.files||[],tests:a.tests||[],preserve:a.preserve||[]};
    this.store.reserve(record);
    return this.report(record);
  }
  decline(id,reason='declined_locally'){
    const record=this.store.get(id);
    if(record?.approval!=='pending'||record.threadId!==this.threadId)throw Error('stale_request');
    record.state='cancelled';record.approval='declined';record.failure=reason;
    record.updated=record.completedAt=new Date().toISOString();this.store.claim(record);
  }
  submit(a,claim=false,observed,scope){
    this.assertTarget(a);
    if(a.approved!==true||!this.binding.write||this.binding.managed||this.connection!=='ready')throw Error('execution_not_authorized');
    if(scope&&(!this.trusted(scope)||claim||a.mode!=='message'||a.files?.length||a.tests?.length||a.preserve?.length||this.store.pending(this.threadId)))throw Error('execution_not_authorized');
    if(!a.prompt?.trim()||a.prompt.length>16000)throw Error('invalid_prompt');
    const digest=this.digest(a);
    const prior=this.store.get(a.requestId);
    if(claim&&(!prior||prior.approval!=='pending'||prior.digest!==digest))throw Error('stale_request');
    if(prior&&!claim){
      if(prior.digest!==digest||prior.threadId!==a.threadId)throw Error('request_conflict');
      const known=this.recent.has(a.requestId);
      return {...this.report(known?prior:{...prior,state:terminal.has(prior.state)?prior.state:'outcome_unknown'}),duplicate:true};
    }
    if(this.current)throw Error('thread_busy');
    this.check();
    const {head,branch,entries}=observed??gitStatus(this.root,true);
    if(!head||head!==a.expectedHead||branch!==a.expectedBranch)throw Error('stale_revision');
    const job={repositoryId:a.repositoryId,threadId:a.threadId,requestId:a.requestId,head,branch,digest,
      state:'submitted',turnId:null,activity:0,files:a.files||[],tests:a.tests||[],preexisting:entries.map(e=>e.path)};
    job.prompt=a.prompt;job.preserve=a.preserve||[];
    job.mode=a.mode||'task';job.sender=a.sender;
    if(scope)job.preexisting=null;
    job.approval=scope?'trusted':'approved';job.approvedAt=job.updated=new Date().toISOString();
    job.created=prior?.created||job.approvedAt;
    job.parentRequestId=prior?.parentRequestId||this.store.parent(a.threadId);
    if(claim)this.store.claim(job);else this.store.reserve(job);
    this.current=job;
    this.liveActivity=new CodexActivity(this.root);
    if(this.recent.size>=50)this.recent.delete(this.recent.keys().next().value);
    this.recent.set(job.requestId,job);
    let input=a.prompt;
    if(job.files.length||job.tests.length||a.preserve?.length)input+='\n\nApproved file scope: '+JSON.stringify(job.files)+'\nPreserve: '+JSON.stringify(a.preserve||[])+'\nVerification: '+JSON.stringify(job.tests);
    this.session.submit(input,job.mode==='message').then(id=>{
      if(job.turnId&&job.turnId!==id)throw Error('turn_mismatch');
      job.turnId=id;
      if(job.state==='submitted')job.state='accepted';
      this.record(job);
    }).catch(()=>{
      if(!terminal.has(job.state)&&!job.turnId){job.state='outcome_unknown';job.failure='unconfirmed_submission';this.record(job);}
    });
    return this.report(job);
  }
  observe(method,p,msg){
    const j=this.current;
    if(method==='disconnect')this.connection='disconnected';
    if(!j)return;
    if(method==='disconnect'){j.state='disconnected';j.failure='coder_disconnected';this.record(j);return;}
    const id=p.turnId||p.turn?.id;
    if(!id||j.turnId&&j.turnId!==id)return;
    if(!j.turnId&&method!=='turn/started')return;
    j.turnId=id;
    this.liveActivity.observe(method,p);
    if(method==='turn/started'){j.state='running';this.record(j);}
    if(method==='permission'){
      j.state=msg.method.includes('requestUserInput')?'waiting_for_input':'waiting_for_approval';
      j.question={kind:msg.method,reason:String(p.reason||'').slice(0,500),questions:p.questions?.map(q=>String(q.question).slice(0,500))};
      j.question.paths=j.pendingPaths;j.question.command=p.command?.slice(0,3000);j.question.cwd=p.cwd;j.questionId=p.questions?.[0]?.id;j.rpcId=msg.id;this.record(j);
    }
    if(method==='item/started'&&p.item?.type==='fileChange')j.pendingPaths=p.item.changes?.map(c=>c.path);
    if(method==='item/started'||method==='item/completed'){
      j.activity++;j.progress={event:method,type:p.item?.type};
      if(method==='item/completed'&&p.item?.type==='commandExecution'){
        if(['failed','declined'].includes(p.item.status)){
          j.commandIssues=commandIssues([p.item],j.commandIssues);
          this.record(j);
        }
      }
      if(p.item?.type==='agentMessage'&&method==='item/completed'&&p.item.phase!=='commentary')j.answer=p.item.text;
    }
    if(method==='turn/completed'){
      j.state=({completed:'completed',failed:'failed',interrupted:'cancelled'})[p.turn.status]||'outcome_unknown';
      if(j.state==='completed'&&j.answer)j.finalResponse=j.answer;
      else if(j.state==='completed'){j.state='outcome_unknown';j.failure='final_response_unavailable';}
      else j.failure=j.state==='failed'?'codex_turn_failed':j.state==='cancelled'?'turn_interrupted':'unknown_native_outcome';
      delete j.question;delete j.rpcId;
      this.current=null;this.record(j);
    }
  }
  async status(a){
    this.assertRequest(a);
    const saved=this.store.get(a.requestId);
    const j=terminal.has(saved?.state)||saved?.approval==='pending'?saved:this.recent.get(a.requestId)||saved;
    if(!j||j.threadId!==a.threadId)throw Error('unknown_request');
    if(j.approval==='pending'||(terminal.has(j.state)&&(j.state!=='completed'||j.finalResponse))||(this.current===j&&j.state!=='disconnected'))return this.report(j);
    if(this.connection!=='ready')return this.report({...j,state:'outcome_unknown'});
    if(!j.turnId)return this.report({...j,state:j.state==='cancelled'?'cancelled':'outcome_unknown'});
    try{
      const {thread}=await this.session.call('thread/read',{threadId:j.threadId,includeTurns:true},8000);
      const turn=thread.turns?.find(t=>t.id===j.turnId);
      if(turn){
        if(!j.prompt){
          const request=turn.items?.find(i=>i.type==='userMessage');
          j.prompt=request?.content?.filter(p=>p.type==='text').map(p=>p.text).join(' ').slice(0,16000);
        }
        j.commandIssues=commandIssues(turn.items||[])||j.commandIssues;
        const last=turn.items?.filter(i=>i.type==='agentMessage'&&i.phase!=='commentary').at(-1);
        j.state=({completed:'completed',failed:'failed',interrupted:'cancelled',inProgress:'running'})[turn.status]||'outcome_unknown';
        if(j.state==='completed'&&last?.text){j.finalResponse=last.text;delete j.failure;}
        else if(j.state==='completed'){j.state='outcome_unknown';j.failure='final_response_unavailable';}
        else if(terminal.has(j.state))j.failure=j.state==='failed'?'codex_turn_failed':'turn_interrupted';
        if(terminal.has(j.state)){
          j.completedAt??=turn.completedAt?new Date(turn.completedAt*1000).toISOString():null;
          if(this.current===j)this.current=null;
          this.store.update(j);
        }
        return this.report(j);
      }
    }catch{/* Never replay on uncertain receipt. */}
    return this.report({...j,state:'outcome_unknown'});
  }
  async cancel(a){
    this.assertTarget(a);
    const job=this.current;
    if(a.approved!==true||a.requestId!==job?.requestId||!job?.turnId||this.binding.managed)throw Error('cancellation_not_authorized');
    await this.session.interrupt(job.turnId);
    return {...this.report(job),interruptionRequested:true};
  }
}
