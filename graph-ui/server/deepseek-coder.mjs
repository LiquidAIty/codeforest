// Entity: Agent Integration
// Relationship: Binds approved CodeForest prompts to a native DSH session through the existing authenticated session controller.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {stateRoot} from './coding.mjs';
import {ReviewHandoffs} from './review-handoffs.mjs';
import {recordedTestEvidence} from './test-evidence.mjs';
import {runGit} from './git-tools.mjs';

const TERMINAL=new Set(['completed','failed','cancelled']);
const bridgeFile=path.join(process.env.CODEFOREST_CONNECTION_DIR||
  path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'CodeForest','connections'),'dsh-bridge.json');

function bridgeConfig(){
  try{
    const value=JSON.parse(fs.readFileSync(bridgeFile,'utf8'));
    if(value?.version===1&&Number.isInteger(value.port)&&value.port>0&&typeof value.token==='string'&&value.token.length>=40)return value;
  }catch{}
  return null;
}

async function bridge(route,{method='GET',body,timeoutMs=30000}={}){
  const config=bridgeConfig();
  if(!config)throw Error('deepseek_bridge_unavailable');
  let response;
  try{
    response=await fetch('http://127.0.0.1:'+config.port+route,{method,signal:AbortSignal.timeout(timeoutMs),
      headers:{authorization:'Bearer '+config.token,...(body?{'content-type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
  }catch{throw Error('deepseek_bridge_unavailable');}
  let value={};try{value=await response.json();}catch{}
  if(!response.ok)throw Error(typeof value.error==='string'?value.error:'deepseek_bridge_error');
  return value;
}

const surfaceFile=path.join(path.dirname(bridgeFile),'open-dsh-sessions.json');
const surfaceTtl=20000;
const canonicalRoot=value=>{try{return fs.realpathSync.native(value);}catch{return path.resolve(value);}};
const sameRoot=(a,b)=>{try{return canonicalRoot(a)===canonicalRoot(b);}catch{return false;}};
function surfaceState(){
  try{
    const state=JSON.parse(fs.readFileSync(surfaceFile,'utf8'));
    return state?.version===1&&Array.isArray(state.surfaces)?state.surfaces:[];
  }catch{return [];}
}
function saveSurfaceState(surfaces){
  fs.mkdirSync(path.dirname(surfaceFile),{recursive:true,mode:0o700});
  const draft=surfaceFile+'.'+randomUUID();
  fs.writeFileSync(draft,JSON.stringify({version:1,surfaces}),{mode:0o600,flag:'wx'});
  fs.renameSync(draft,surfaceFile);
}
/** Record one actually mounted CodeForest surface. This is an expiring presence signal, not a session binding. */
export function rememberOpenDshSurface(root,token,sessionId,now=Date.now()){
  if(typeof token!=='string'||!/^[a-f0-9-]{20,80}$/i.test(token))throw Error('invalid_surface_token');
  const key=canonicalRoot(root);
  const current=surfaceState().filter(item=>now-item.at<=surfaceTtl&&item.token!==token);
  if(sessionId!==null){
    if(typeof sessionId!=='string'||!/^[A-Za-z0-9_-]{8,200}$/.test(sessionId))throw Error('invalid_session');
    current.push({root:key,token,sessionId,at:now});
  }
  saveSurfaceState(current);
}
function openDshSurfaces(root,now=Date.now()){
  return surfaceState().filter(item=>now-item.at<=surfaceTtl&&item.root===canonicalRoot(root));
}
export const __testing={surfaceFile,surfaceTtl};

const textOf=content=>Array.isArray(content)?content.filter(part=>part?.type==='text'&&typeof part.text==='string').map(part=>part.text).join('\n'):'';
const reasoningOf=content=>Array.isArray(content)?content.filter(part=>part?.type==='reasoning'&&typeof part.text==='string').map(part=>part.text).join('\n'):'';
const marker=id=>'[CodeForest request '+id+']';

function replyFrom(records,requestId){
  let seen=false,last='';
  for(const record of records||[]){
    const event=record?.event;if(!event)continue;
    if(event.type==='user/message'&&textOf(event.data?.content).includes(marker(requestId)))seen=true;
    if(!seen||event.type!=='assistant/message')continue;
    const text=textOf(event.data?.message?.content);
    if(text.trim())last=text;
  }
  return last||null;
}

function activityFrom(records,state){
  const events=[];const commands=[];
  for(const record of records||[]){
    const event=record?.event;if(!event)continue;
    if(event.type==='assistant/message'){
      const content=event.data?.message?.content;
      const text=textOf(content),reasoning=reasoningOf(content);
      if(text.trim())events.push({id:'assistant:'+event.seq,kind:'assistant',title:'',text:text.slice(0,4000),streaming:false,at:event.time});
      if(reasoning.trim())events.push({id:'reasoning:'+event.seq,kind:'reasoning',title:'Reasoning',text:reasoning.slice(0,2000),streaming:false,at:event.time});
    }else if(event.type==='tool/call'){
      let args={};try{args=JSON.parse(event.data?.arguments||'{}');}catch{}
      const detail=typeof args.description==='string'?args.description:
        typeof args.command==='string'?args.command.slice(0,300):event.data?.name||'tool';
      const entry={id:event.data?.callId||'tool:'+event.seq,name:event.data?.name||'tool',summary:detail,safeCommand:
        typeof args.command==='string'?args.command.slice(0,1600):undefined,state:'observed',at:event.time};
      commands.push(entry);
    }else if(event.type==='tool/result'){
      const id=event.data?.message?.toolCallId||event.data?.callId;
      const command=commands.find(entry=>entry.id===id);
      if(command)command.state=event.data?.message?.isError?'failed':'complete';
    }
  }
  return {available:true,active:state?.running?1:0,
    commands:commands.slice(-20),messages:events.slice(-20)};
}

export class DeepSeekCoder{
  constructor(binding,store){
    this.binding=binding;this.store=store;this.root=binding.root;
    this.directory=stateRoot(binding.root,binding.repositoryId);
    this.sessionId=null;
    this.current=null;
    this.reviews=new ReviewHandoffs(binding.root,binding.repositoryId);
  }
  /** Forget in-memory session state after the repository's CodeForest data was dropped. */
  reset(){this.sessionId=null;this.current=null;}
  async reviewHandoff(job){
    if(job.state!=='completed')return null;
    const existing=this.reviews.get(job.requestId);
    if(existing)return existing;
    let projection={};
    let goalError=null;
    try{
      projection=(await bridge('/projections?sessionId='+encodeURIComponent(job.threadId),{timeoutMs:4000}))?.values||{};
    }catch(error){
      goalError=String(error?.message||error).slice(0,120);
    }
    const native=projection.goal?.goal||null;
    if(native?.phase==='complete'){
      const goalExisting=this.reviews.findCompletedGoal(native.id,native.revision);
      if(goalExisting)return goalExisting;
    }
    const goal=native?{id:native.id,revision:native.revision,objective:native.objective,phase:native.phase,
      roundsStarted:native.roundsStarted||0,maxGoalRounds:native.maxGoalRounds}:null;
    const finalHead=runGit(this.root,['rev-parse','--verify','HEAD'],{allowFailure:true}).trim()||null;
    const finalBranch=runGit(this.root,['branch','--show-current'],{allowFailure:true}).trim()||null;
    const baselineHead=job.head||job.expectedHead||null;
    const baselineBranch=job.branch||job.expectedBranch||null;
    const evidence=recordedTestEvidence(this.root,this.binding.repositoryId,finalHead);
    const handoff={
      version:1,id:job.requestId,repositoryId:this.binding.repositoryId,coderId:'deepseek',requestId:job.requestId,
      threadId:job.threadId,sessionTitle:projection.title||null,goal,prompt:job.prompt||'',finalResponse:job.finalResponse||'',
      baseline:{head:baselineHead,branch:baselineBranch},
      final:{head:finalHead,branch:finalBranch,headChanged:!!(baselineHead&&finalHead&&baselineHead!==finalHead)},
      scope:{files:Array.isArray(job.files)?job.files:[],tests:Array.isArray(job.tests)?job.tests:[],
        preserve:Array.isArray(job.preserve)?job.preserve:[]},
      verification:evidence?{state:'recorded',outcome:evidence.state,headMatches:true,head:evidence.head,branch:evidence.branch||null,
        paths:evidence.paths||[],summary:evidence.summary||null,cases:evidence.cases||[],incomplete:!!evidence.incomplete,
        completedAt:evidence.completedAt||null}:{state:'not_recorded',reason:'no_matching_test_run'},
      createdAt:job.created||job.createdAt||new Date().toISOString(),completedAt:job.completedAt||new Date().toISOString(),
      ...(goalError?{goalError}:{}),
    };
    return this.reviews.create(handoff);
  }
  report(job){
    return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:job.threadId,requestId:job.requestId,
      state:job.state,progress:job.progress,finalResponse:job.finalResponse,activity:job.activity,
      prompt:job.prompt,created:job.created,updated:job.updated,completedAt:job.completedAt||null,
      approval:job.approval||'approved',approvedAt:job.approvedAt||null,failure:job.failure||null,mode:job.mode||'task'};
  }
  async discover(){
    const base={repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',harness:'deepseek',
      threadId:null,sessionId:null,state:'unavailable',messagePolicy:'approved',nativeGoal:true,goal:null,todos:[],candidates:[]};
    this.sessionId=null;
    const config=bridgeConfig();
    if(!config)return {...base,reason:'dsh_bridge_unavailable'};
    let candidates=[];
    try{
      const sessions=await bridge('/sessions');
      candidates=(Array.isArray(sessions.items)?sessions.items:[]).filter(item=>typeof item.cwd==='string'&&sameRoot(item.cwd,this.root)).map(item=>{
        const values=item.projections?.values||{};
        const selection=values.modelSelection?.next||values.modelSelection?.lastUsed||null;
        return {sessionId:item.sessionId,harness:'deepseek',repository:this.root,cwd:item.cwd,title:values.title||null,
          model:selection?.model||null,available:item.agentAvailable!==false,running:!!item.running,
          taskStatus:item.running?'running':item.agentAvailable===false?'unavailable':'idle',nativeGoal:true,
          goalPhase:values.goal?.goal?.phase||null,connected:false};
      });
      const open=[...new Set(openDshSurfaces(this.root).map(item=>item.sessionId))].filter(id=>candidates.some(item=>item.sessionId===id));
      if(open.length>1)return {...base,reason:'multiple_open_sessions',candidates};
      if(!open.length)return {...base,reason:candidates.length?'open_codeforest_in_session':'no_session_for_repository',candidates};
      const sessionId=open[0];
      const found=candidates.find(item=>item.sessionId===sessionId);
      if(!found?.available)return {...base,reason:'session_unavailable',candidates};
      const state=await bridge('/state?sessionId='+encodeURIComponent(sessionId));
      const events=await bridge('/events?sessionId='+encodeURIComponent(sessionId)+'&maxMessages=24');
      const activity=activityFrom(events.records,state);
      let details={};
      try{details=(await bridge('/projections?sessionId='+encodeURIComponent(sessionId)))?.values||{};}catch{}
      const selection=details.modelSelection?.next||details.modelSelection?.lastUsed||null;
      this.sessionId=sessionId;
      return {...base,threadId:sessionId,sessionId,state:'ready',cwd:found.cwd,repository:found.cwd,
        title:details.title||found.title,model:selection?.model||null,
        modelSelection:selection,permission:details.permissions?.currentValue||null,
        active:!!state.running,taskStatus:state.running?'running':Array.isArray(state.pendingInput)&&state.pendingInput.length?'waiting_for_input':'idle',
        goal:details.goal||null,todos:Array.isArray(details.todos)?details.todos:[],activity,
        candidates:candidates.map(item=>({...item,connected:item.sessionId===sessionId}))};
    }catch(error){
      return {...base,reason:String(error?.message||error).slice(0,180),candidates};
    }
  }
  assertRequest(a){
    if(!a||typeof a.requestId!=='string'||!a.requestId)throw Error('uuid_required');
    if(a.repositoryId!==this.binding.repositoryId||typeof a.threadId!=='string'||!a.threadId||
      a.coderId!==undefined&&a.coderId!=='deepseek')throw Error('target_mismatch');
  }
  assertTarget(a){
    this.assertRequest(a);
    if(a.threadId!==this.sessionId)throw Error('target_mismatch');
  }
  assertThread(a){
    if(!a||a.repositoryId!==this.binding.repositoryId||typeof a.threadId!=='string'||!a.threadId||
      a.coderId!==undefined&&a.coderId!=='deepseek'||a.threadId!==this.sessionId)throw Error('target_mismatch');
  }
  async authorGoal(a){
    // Native Goal calls carry no requestId; validate their exact live session instead.
    this.assertThread(a);
    const sessionId=a.threadId;
    let result;
    try{
      result=await bridge('/goal',{method:'POST',body:{sessionId,objective:a.objective,
        ...(a.maxGoalRounds===undefined?{}:{maxGoalRounds:a.maxGoalRounds}),
        ...(a.expectedGoalId===undefined?{}:{expectedGoalId:a.expectedGoalId}),
        ...(a.expectedRevision===undefined?{}:{expectedRevision:a.expectedRevision})},timeoutMs:30000});
    }catch(error){
      const message=String(error?.message||error);
      if(message==='goal_conflict')throw Error('goal_conflict');
      throw Error('provider_unavailable');
    }
    if(!result?.ok)return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:sessionId,
      error:result?.error||'goal_unavailable',goal:result?.goal||null};
    return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:sessionId,
      action:result.action,goal:result.goal};
  }
  digest(a){
    return createHash('sha256').update(JSON.stringify([a.repositoryId,a.threadId,a.expectedHead,a.expectedBranch,a.prompt,
      a.files||[],a.tests||[],a.preserve||[]])).digest('hex');
  }
  async submit(a,sender){
    this.assertTarget(a);
    const sessionId=a.threadId;
    const prior=this.store.get(a.requestId);
    if(prior){
      if(prior.digest!==this.digest(a)||prior.threadId!==a.threadId)throw Error('request_conflict');
      return {...this.report(prior),duplicate:true};
    }
    if(a.approved!==true)throw Error('execution_not_authorized');
    const existing=(this.store.list(a.threadId,0,sender)||[]).filter(item=>item.coderId==='deepseek'&&!
      TERMINAL.has(item.state));
    if(existing.length||this.current)throw Error('thread_busy');
    const now=new Date().toISOString();
    const job={repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:a.threadId,requestId:a.requestId,
      expectedHead:a.expectedHead,expectedBranch:a.expectedBranch,head:a.expectedHead,branch:a.expectedBranch,
      digest:this.digest(a),prompt:a.prompt,mode:a.mode||'task',sender,state:'submitted',
      approval:'approved',approvedAt:now,created:now,updated:now,files:a.files||[],tests:a.tests||[],preserve:a.preserve||[]};
    this.store.reserve(job);
    try{
      await bridge('/prompt',{method:'POST',body:{sessionId,requestId:a.requestId,
        prompt:marker(a.requestId)+'\n\n'+a.prompt,mode:'queue'},timeoutMs:30000});
      job.state='running';job.updated=new Date().toISOString();this.store.update(job);this.current=job;
    }catch(error){
      job.state='failed';job.failure='deepseek_submit_failed';job.updated=new Date().toISOString();this.store.update(job);
      throw Error('provider_unavailable');
    }
    return this.report(job);
  }
  async status(a){
    this.assertRequest(a);
    const job=this.store.get(a.requestId);
    if(!job||job.threadId!==a.threadId||job.coderId!=='deepseek')throw Error('unknown_request');
    if(TERMINAL.has(job.state)){
      if(job.state==='completed'){
        try{await this.reviewHandoff(job);}catch{/* Receipt delivery must not fail on review persistence. */}
      }
      return this.report(job);
    }
    try{
      const state=await bridge('/state?sessionId='+encodeURIComponent(a.threadId));
      const events=await bridge('/events?sessionId='+encodeURIComponent(a.threadId)+'&maxMessages=120');
      const activity=activityFrom(events.records,state);
      const answer=replyFrom(events.records,a.requestId);
      const queue=Array.isArray(state.queue)?state.queue.length:0;
      const pending=Array.isArray(state.pendingInput)?state.pendingInput:[];
      const busy=state.running||queue>0;
      if(!busy&&!pending.length&&answer){
        job.state='completed';job.finalResponse=answer;job.completedAt=new Date().toISOString();
        this.current=null;
      }else if(pending.length){job.state='waiting_for_input';}
      else if(busy){job.state='running';}
      if(job.state==='completed')job.updated=new Date().toISOString();
      if(job.state==='completed'||job.state==='waiting_for_input')this.store.update(job);
      if(job.state==='completed'){
        try{await this.reviewHandoff(job);}catch{/* Receipt delivery must not fail on review persistence. */}
      }
      job.activity=activity;job.progress={active:!!state.running,queued:queue,pending:!!pending.length};
      return this.report(job);
    }catch{return this.report({...job,state:'outcome_unknown'});}
  }
  async cancel(a){
    this.assertRequest(a);
    const job=this.store.get(a.requestId);
    if(!job||job.threadId!==a.threadId||job.coderId!=='deepseek')throw Error('unknown_request');
    if(TERMINAL.has(job.state))return this.report(job);
    if(job.threadId!==this.sessionId)throw Error('target_mismatch');
    const active=this.store.list(job.threadId,0).find(item=>item.coderId==='deepseek'&&!TERMINAL.has(item.state));
    if(!active||active.requestId!==job.requestId)throw Error('no_active_request');
    await bridge('/cancel',{method:'POST',body:{sessionId:a.threadId}});
    job.state='cancelled';job.completedAt=new Date().toISOString();job.updated=job.completedAt;
    this.current=null;this.store.update(job);
    return this.report(job);
  }
}
