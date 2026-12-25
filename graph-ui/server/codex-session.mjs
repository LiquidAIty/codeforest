// Entity: Agent Integration
// Relationship: Lists and resumes compatible local Codex threads and confines conversation turns to the read-only sandbox.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import path from 'node:path';
import fs from 'node:fs';

const approvalPolicy='never';
// Only these client methods have a matching local decision path in the provider.
const localQuestions=new Set(['item/tool/requestUserInput','item/commandExecution/requestApproval','item/fileChange/requestApproval']);

export function command(){
  if(process.env.CODEFOREST_CODEX_BIN){
    if(!path.isAbsolute(process.env.CODEFOREST_CODEX_BIN))throw Error('Use an absolute Codex executable path.');
    return process.env.CODEFOREST_CODEX_BIN;
  }
  if(process.platform!=='win32')return 'codex';
  const arch=process.arch==='arm64'?'aarch64':'x86_64';
  const vendor=path.join('vendor',arch+'-pc-windows-msvc');
  for(const dir of [path.dirname(process.execPath),...process.env.PATH.split(path.delimiter)]){
    if(!path.isAbsolute(dir))continue;
    const pkg=path.join(dir,'node_modules','@openai','codex','node_modules','@openai','codex-win32-'+process.arch);
    for(const exe of [path.join(dir,'codex.exe'),path.join(pkg,vendor,'bin','codex.exe'),path.join(pkg,vendor,'codex','codex.exe')])
      if(fs.existsSync(exe))return exe;
  }
  throw Error('Install Codex CLI or configure CODEFOREST_CODEX_BIN.');
}


export class CodexSession {
  constructor(root,observe){
    this.root=root;this.observe=observe;this.pending=new Map();this.sequence=0;
  }
  send(message){
    if(!this.child?.stdin.writable)throw Error('coder_offline');
    this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
  }
  call(method,params={},timeout=120000){
    return new Promise((resolve,reject)=>{
      const id=++this.sequence;
      const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('timeout:'+method));},timeout);
      this.pending.set(id,{method,resolve,reject,timer});
      try{this.send({id,method,params});}
      catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  handle(m){
    if(m.method){
      if(m.id!=null){
        // A server approval request is never implicitly authorized by an instruction.
        if(localQuestions.has(m.method)&&m.params?.threadId&&m.params.threadId===this.threadId&&m.params.turnId){
          this.observe('permission',m.params,m);
        }else this.send({id:m.id,error:{code:-32601,message:'No local handler for this request.'}});
      }else if(this.threadId&&m.params?.threadId===this.threadId)this.observe(m.method,m.params);
      return;
    }
    const item=this.pending.get(m.id);
    if(item){
      clearTimeout(item.timer);this.pending.delete(m.id);
      if(m.error)item.reject(Error(item.method==='thread/read'&&/thread not loaded|thread not found|no rollout|not materialized/i.test(m.error.message)
        ?'empty_thread_unavailable':'codex_rpc_'+m.error.code));else item.resolve(m.result);
    }
  }
  close(){
    if(!this.child)return;
    const child=this.child;this.child=null;
    for(const item of this.pending.values()){clearTimeout(item.timer);item.reject(Error('coder_disconnected'));}
    this.pending.clear();
    child.stdin.end();child.kill();this.observe('disconnect',{});
  }
  async start(write){
    if(this.child)return;
    const env={...process.env};
    for(const name of ['OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','CODEFOREST_TOKEN'])delete env[name];
    // A standalone CLI started from Codex Desktop does not inherit its OS package identity.
    // Let the CLI select its own Windows runner. The requested and verified sandbox stays in force.
    if(process.platform==='win32')delete env.CODEX_WINDOWS_REGISTERED_CORE;
    // The connected-coder path already receives these same tool events through App Server.
    env.CODEFOREST_MANAGED_CODEX='1';
    const child=this.child=spawn(command(),['app-server','--listen','stdio://'],{
      cwd:this.root,env,windowsHide:true,stdio:['pipe','pipe','ignore']});
    const close=()=>{if(this.child===child)this.close();};
    child.once('error',close);child.once('exit',close);child.stdin.on('error',close);
    const lines=createInterface({input:child.stdout});
    lines.on('line',line=>{
      if(this.child!==child)return;
      let m;try{m=JSON.parse(line);}catch{return;}
      this.handle(m);
    });
    try{
      const init=await this.call('initialize',{clientInfo:{name:'codeforest',version:'1.2.0',title:'CodeForest'}});
      this.version=init.userAgent?.split(' ')[0];
      this.send({method:'initialized'});
      const account=await this.call('account/read',{refreshToken:false});
      if(account.account?.type!=='chatgpt')throw Error('chatgpt_sign_in_required');
    }catch(e){close();throw e;}
  }
  async connect(saved,write,existing=false){
    await this.start(write);
    return await this.bindThread(saved,write,existing);
  }
  async conversations(id){
    const result=await this.call('thread/list',{cwd:this.root,archived:false,currentAccountOnly:true,useStateDbOnly:true,modelProviders:['openai'],
      sourceKinds:['vscode','cli','appServer'],limit:50,...(id?{includedThreadIds:[id]}:{})},22000);
    return result.data.filter(t=>{
      try{return (!id||t.id===id)&&!t.ephemeral&&!t.parentThreadId&&t.modelProvider==='openai'&&
        t.status?.type!=='active'&&fs.realpathSync.native(t.cwd)===fs.realpathSync.native(this.root);}
      catch{return false;}
    }).map(t=>({id:t.id,name:t.name?.slice(0,100)||null,updatedAt:t.updatedAt}));
  }
  async bindThread(saved,write,existing=false){
    const params={cwd:this.root,modelProvider:'openai',sandbox:write?'workspace-write':'read-only',approvalPolicy,
      developerInstructions:'Work within the approved task and existing sandbox. If a command is blocked, do not escalate or bypass it. Continue independent authorized work and report any blockers and unverified results in the final reply.'};
    if(existing){
      if(!saved||!(await this.conversations(saved)).length)throw Error('thread_unavailable');
      delete params.developerInstructions;
    }
    let old=null;
    if(saved){
      old=await this.call('thread/read',{threadId:saved});
      if(!old.thread?.cwd||fs.realpathSync.native(old.thread.cwd)!==fs.realpathSync.native(this.root))throw Error('repository_mismatch');
      if(old.thread.status?.type==='active')throw Error('thread_busy');
    }
    const session=saved?await this.call('thread/resume',{threadId:saved,...params}):
      await this.call('thread/start',{...params,ephemeral:false});
    if(!session.thread?.id||saved&&session.thread.id!==saved||!session.thread.cwd||
       fs.realpathSync.native(session.thread.cwd)!==fs.realpathSync.native(this.root))throw Error('repository_mismatch');
    if(session.modelProvider!=='openai'||session.sandbox?.type!==(write?'workspaceWrite':'readOnly'))throw Error('unsupported_permission_profile_'+session.sandbox?.type);
    if(session.approvalPolicy!==approvalPolicy)throw Error('unsupported_approval_policy');
    this.threadId=session.thread.id;this.model=session.model;this.sandbox=session.sandbox;
    return {threadId:this.threadId,model:this.model,permission:session.sandbox.type,version:this.version,
      title:old?.thread?.name||session.thread?.name||null};
  }
  async submit(prompt,message=false){
    const sandboxPolicy=message?{type:'readOnly',networkAccess:false}:this.sandbox;
    const result=await this.call('turn/start',{threadId:this.threadId,approvalPolicy,sandboxPolicy,input:[{type:'text',text:prompt,text_elements:[]}]});
    if(!result.turn?.id)throw Error('missing_turn_id');
    return result.turn.id;
  }
  async interrupt(turnId){
    return this.call('turn/interrupt',{threadId:this.threadId,turnId},10000);
  }
}
