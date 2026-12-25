// Entity: Agent Integration
// Relationship: Binds approved CodeForest prompts to a native DSH session through the existing authenticated session controller.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {stateRoot} from './coding.mjs';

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
    this.file=path.join(this.directory,'deepseek-session.json');
    this.sessionId=this.#load()?.sessionId||null;
    this.sessionCwd=this.#load()?.cwd||null;
    this.creating=null;
    this.current=null;
  }
  #load(){try{return JSON.parse(fs.readFileSync(this.file,'utf8'));}catch{return null;}}
  #save(){fs.writeFileSync(this.file,JSON.stringify({sessionId:this.sessionId,cwd:this.sessionCwd}),{mode:0o600});}
  report(job){
    return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:this.sessionId,requestId:job.requestId,
      state:job.state,progress:job.progress,finalResponse:job.finalResponse,activity:job.activity,
      prompt:job.prompt,created:job.created,updated:job.updated,completedAt:job.completedAt||null,
      approval:job.approval||'approved',approvedAt:job.approvedAt||null,failure:job.failure||null,mode:job.mode||'task'};
  }
  async ensureSession(){
    if(this.sessionId)return this.sessionId;
    if(this.creating)return this.creating;
    this.creating=(async()=>{
      const created=await bridge('/create',{method:'POST',body:{cwd:this.root}});
      if(typeof created.sessionId!=='string'||!created.sessionId)throw Error('deepseek_session_unavailable');
      this.sessionId=created.sessionId;this.sessionCwd=this.root;this.#save();
      return this.sessionId;
    })();
    try{return await this.creating;}finally{this.creating=null;}
  }
  async discover(create=false){
    const config=bridgeConfig();
    if(!config)return {repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',threadId:this.sessionId,
      state:'unavailable',reason:'dsh_bridge_unavailable',messagePolicy:'approved'};
    try{
      if(!this.sessionId&&create)await this.ensureSession();
      if(!this.sessionId)return {repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',threadId:null,
        state:'unavailable',reason:'no_deepseek_session',messagePolicy:'approved'};
      const sessions=await bridge('/sessions');
      const found=(sessions.items||[]).find(item=>item.sessionId===this.sessionId);
      if(!found)return {repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',threadId:this.sessionId,
        state:'unavailable',reason:'session_not_found',messagePolicy:'approved'};
      const state=await bridge('/state?sessionId='+encodeURIComponent(this.sessionId));
      const events=await bridge('/events?sessionId='+encodeURIComponent(this.sessionId)+'&maxMessages=24');
      const activity=activityFrom(events.records,state);
      let details={};
      try{details=(await bridge('/projections?sessionId='+encodeURIComponent(this.sessionId)))?.values||{};}catch{}
      const selection=details.modelSelection?.next||details.modelSelection?.lastUsed||null;
      this.sessionCwd=found.cwd||this.sessionCwd;this.#save();
      return {repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',threadId:this.sessionId,
        harness:'deepseek',sessionId:this.sessionId,state:'ready',cwd:found.cwd||details.workingDirectory||null,
        repository:found.cwd||details.workingDirectory||this.sessionCwd,title:details.title||null,model:selection?.model||null,
        modelSelection:selection,permission:details.permissions?.currentValue||null,
        active:!!state.running,taskStatus:state.running?'running':Array.isArray(state.pendingInput)&&state.pendingInput.length?'waiting_for_input':'idle',
        goal:details.goal||null,todos:Array.isArray(details.todos)?details.todos:[],messagePolicy:'approved',activity};
    }catch(error){
      return {repositoryId:this.binding.repositoryId,label:this.binding.label,coderId:'deepseek',threadId:this.sessionId,
        state:'unavailable',reason:String(error?.message||error).slice(0,180),messagePolicy:'approved'};
    }
  }
  assertSession(a){
    if(a.repositoryId!==this.binding.repositoryId||a.threadId!==this.sessionId||
      a.coderId!==undefined&&a.coderId!=='deepseek')throw Error('target_mismatch');
  }
  assertTarget(a){
    if(!a||typeof a.requestId!=='string'||!a.requestId)throw Error('uuid_required');
    this.assertSession(a);
  }
  async authorGoal(a){
    this.assertSession(a);
    let result;
    try{
      result=await bridge('/goal',{method:'POST',body:{sessionId:this.sessionId,objective:a.objective,
        ...(a.maxGoalRounds===undefined?{}:{maxGoalRounds:a.maxGoalRounds}),
        ...(a.expectedGoalId===undefined?{}:{expectedGoalId:a.expectedGoalId}),
        ...(a.expectedRevision===undefined?{}:{expectedRevision:a.expectedRevision})},timeoutMs:30000});
    }catch(error){
      const message=String(error?.message||error);
      if(message==='goal_conflict')throw Error('goal_conflict');
      throw Error('provider_unavailable');
    }
    if(!result?.ok)return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:this.sessionId,
      error:result?.error||'goal_unavailable',goal:result?.goal||null};
    return {repositoryId:this.binding.repositoryId,coderId:'deepseek',threadId:this.sessionId,
      action:result.action,goal:result.goal};
  }
  digest(a){
    return createHash('sha256').update(JSON.stringify([a.repositoryId,a.threadId,a.expectedHead,a.expectedBranch,a.prompt,
      a.files||[],a.tests||[],a.preserve||[]])).digest('hex');
  }
  async submit(a,sender){
    this.assertTarget(a);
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
      await bridge('/prompt',{method:'POST',body:{sessionId:this.sessionId,requestId:a.requestId,
        prompt:marker(a.requestId)+'\n\n'+a.prompt,mode:'queue'},timeoutMs:30000});
      job.state='running';job.updated=new Date().toISOString();this.store.update(job);this.current=job;
    }catch(error){
      job.state='failed';job.failure='deepseek_submit_failed';job.updated=new Date().toISOString();this.store.update(job);
      throw Error('provider_unavailable');
    }
    return this.report(job);
  }
  async status(a){
    this.assertTarget(a);
    const job=this.store.get(a.requestId);
    if(!job||job.threadId!==a.threadId||job.coderId!=='deepseek')throw Error('unknown_request');
    if(TERMINAL.has(job.state))return this.report(job);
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
      job.activity=activity;job.progress={active:!!state.running,queued:queue,pending:!!pending.length};
      return this.report(job);
    }catch{return this.report({...job,state:'outcome_unknown'});}
  }
  async cancel(a){
    this.assertTarget(a);
    const job=this.store.get(a.requestId);
    if(!job||job.threadId!==a.threadId||job.coderId!=='deepseek')throw Error('unknown_request');
    await bridge('/cancel',{method:'POST',body:{sessionId:a.threadId}});
    job.state='cancelled';job.completedAt=new Date().toISOString();job.updated=job.completedAt;
    this.current=null;this.store.update(job);
    return this.report(job);
  }
}
