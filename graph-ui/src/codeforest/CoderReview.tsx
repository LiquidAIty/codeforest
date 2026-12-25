// Entity: Agent Integration
// Relationship: Reads local Codex activity and presents ChatGPT access, thread selection and native permissions.
import {useEffect,useState} from 'react';
import {apiUrl} from './api';
import type {LiveWorkSnapshot} from './CliView';

type Thread={id:string;name?:string;updatedAt:number};
type Messaging={account:string;connector:string;key:string;canTrust:boolean;enabled:boolean;canRevoke:boolean};
type Message={id:string;threadId:string;mode?:string;prompt:string;files?:string[];tests?:string[];preserve?:string[];branch:string;head:string};
type Question={kind:string;reason?:string;questions?:string[];command?:string;paths?:string[];cwd?:string};
type State={threadId?:string;title?:string|null;label:string;state:string;permission?:string;requestId?:string;liveWork?:LiveWorkSnapshot;
  messaging?:Messaging;threadKind?:'dedicated'|'existing';threads?:Thread[];incoming?:Message;waiting?:{requestId:string;question:Question}};
export function useCoder(view:string,enabled:boolean){
  const [coder,set]=useState<State|null>(null);
  const [status,setStatus]=useState<'checking'|'offline'|'unavailable'|'ready'>('checking');
  const [error,setError]=useState('');
  const [threads,setThreads]=useState<Thread[]|null>(null);
  const [tick,update]=useState(0);
  async function send(action:string,requestId?:string,answer?:string){
    const response=await fetch(apiUrl('/api/codeforest/connected-coder'),{method:'POST',headers:{'content-type':'application/json','x-codeforest-view':view},
      body:JSON.stringify({action,requestId,answer})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Connection unavailable');
    return data.coder;
  }
  useEffect(()=>{
    let active=true,timer=0;
    if(!enabled){set(null);setStatus('unavailable');return;}
    setStatus(old=>old==='ready'?old:'checking');
    const poll=async()=>{
      let next:State|null=null;
      try{
        next=await send('status');
        if(active){setStatus(next?'ready':'offline');set(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);}
      }catch{if(active){set(null);setStatus('unavailable');}}
      if(active)timer=window.setTimeout(poll,next?.requestId?2500:next?5000:30000);
    };
    void poll();return ()=>{active=false;clearTimeout(timer);};
  },[view,enabled,tick]);
  const [busy,setBusy]=useState(false);
  const act=async(action:string,answer?:string)=>{
    if(busy)return;
    setBusy(true);setError('');
    try{
      const settings=['trust','revoke-trust','threads','select-thread'].includes(action);
      const next=await send(action,settings?coder?.threadId:coder?.waiting?.requestId||coder?.incoming?.id||coder?.requestId,answer);
      if(action==='threads')setThreads(next?.threads||[]);
      if(action==='select-thread')setThreads(null);
      if(settings&&next?.threadId)set(next);
    }
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);update(x=>x+1);}
  };
  return {coder,act,error,busy,threads,status,enabled,retry:()=>update(x=>x+1)};
}
export function CoderReview({connection,show}:{connection:ReturnType<typeof useCoder>;show:(paths:string[])=>void}){
  const {coder,act,busy,error,threads}=connection;
  const [choice,pick]=useState('');
  useEffect(()=>pick(''),[coder?.threadId]);
  const [answer,input]=useState('');
  useEffect(()=>input(''),[coder?.waiting?.requestId,coder?.waiting?.question.kind]);
  const r=coder?.incoming,q=coder?.waiting?.question,m=coder?.messaging;
  const ready=coder?.state==='ready';
  const label=r?'Waiting for review':q?'Codex needs your attention':
    connection.status==='checking'?'Checking connection…':connection.status==='unavailable'?'Unavailable':
    coder?.state==='unbound'?'No Codex conversation selected':!ready?'Disconnected':m?.enabled?'Trusted messages enabled':m?.canTrust?'Connected':'Codex connected';
  const button=(action:string,title:string,disabled=false)=><button type="button" className="dg-inline-button" disabled={busy||disabled}
    onClick={()=>void act(action,answer)}>{title}</button>;
  const missing=q?.kind==='item/fileChange/requestApproval'?!q.paths?.length:!q?.cwd||!q.command;
  const thread=coder?.state==='unbound'?'No conversation selected':coder?.threadKind==='existing'?'Selected conversation':'Dedicated conversation';
  return <details className="cf-access" open key={r?.id||coder?.waiting?.requestId||'status'}>
    <summary>ChatGPT and Codex</summary>
    <div className={r||q?'cf-amber':'cf-counts'} role="status">{label}</div>
    {!coder&&connection.status!=='checking'&&<p>{window.__CODEFOREST_API_BASE__?'Open the local CodeForest workspace for connection controls.':
      !connection.enabled?'Waiting for the local workspace connection.':connection.status==='offline'?'Choose a connected repository below or pair this checkout with CodeForest.':'The local provider could not be reached.'}
      {connection.enabled&&<> <button className="dg-inline-button" onClick={connection.retry}>Retry</button></>}</p>}
    {coder&&<>
    {r&&<section aria-label="Incoming ChatGPT request" className="cf-incoming">
      <strong>{r.mode==='message'?'Read-only message':'Coding task'}</strong>
      <div>From the shared ChatGPT connector</div>
      <div>{coder.label} / {r.branch}</div>
      <div title={r.threadId}>{coder.title?coder.title+' · ':''}{thread} · {r.threadId?.slice(-8)}</div>
      <small>Request {r.id.slice(0,8)}</small>
      <p className="cf-message">{r.prompt}</p>
      {!!r.files?.length&&<button className="dg-inline-button cf-path" onClick={()=>show(r.files!)}>Files · {r.files.join(', ')}</button>}
      {!!r.tests?.length&&<p>Tests · {r.tests.join(', ')}</p>}
      {!!r.preserve?.length&&<p>Preserve · {r.preserve.join(', ')}</p>}
      <div className="cf-line">
        {ready&&r.threadId===coder.threadId&&button('accept',r.mode==='message'?'Accept message':'Authorize task')}
        {button('decline','Decline')}
      </div>
      {!ready&&<small>Reconnect Codex to review delivery.</small>}
    </section>}
    {q&&<div aria-label="Codex permission">
      <strong>{q.kind==='item/tool/requestUserInput'?'Codex question':q.kind==='item/fileChange/requestApproval'?'File permission':'Command permission'}</strong>
      <p>{q.reason||'Review this separate native request.'}</p>
      {q.kind==='item/tool/requestUserInput'?<>
        {q.questions?.map(v=><p key={v}>{v}</p>)}<input className="cf-search" aria-label="Your answer" value={answer} onChange={e=>input(e.target.value)}/>
        {button('answer','Answer',!answer.trim()||q.questions?.length!==1)}
      </>:<>
        {q.command&&<p>{q.cwd}<br/>{q.command}</p>}{q.paths?.map(p=><p key={p}>{p}</p>)}
        {missing&&<small>The target could not be verified.</small>}
        <div className="cf-line">{!missing&&button('allow','Allow once')}{button('deny','Deny')}</div>
      </>}
    </div>}

    {coder.state==='disconnected'&&button('connect','Reconnect Codex')}
    {coder.requestId&&button('cancel','Interrupt turn')}
    {!r&&<div className="cf-counts">{coder.label}</div>}
    {m&&<div className="cf-line">
      {!m.enabled&&m.canTrust&&ready&&<button className="dg-inline-button" disabled={busy} onClick={()=>void act('trust',m.key)}>Trust this connection</button>}
      {m.canRevoke&&<button className="dg-inline-button" disabled={busy} onClick={()=>void act('revoke-trust')}>Revoke trust</button>}
    </div>}
    {m?.canTrust?<small>{m.enabled?'Future ordinary messages go straight to Codex.':'Ask for each message. Trust applies only to future read-only messages on this thread.'} Coding tasks need approval.</small>:
      <small>In ChatGPT, ask the connected LiquidAIty plugin to check this repository’s messaging access.</small>}
    <details><summary>Conversation and permissions</summary>
      {coder.threadId&&<p title={coder.threadId}>{coder.title?coder.title+' · ':''}{thread} · {coder.threadId.slice(-8)}</p>}
      {m&&<small>Account {m.account} · Connector {m.connector}</small>}
      <p>Accept sends one message. Authorize starts one task in the workspace sandbox. Neither grants elevated permissions.</p>
    {(coder.state==='ready'||coder.state==='unbound')&&!r&&!q&&!coder.requestId&&<div className="cf-line">
      <button className="dg-inline-button" disabled={busy} onClick={()=>void act('threads')}>List conversations</button>
      {threads&&<><select aria-label="Existing Codex conversation" value={choice} onChange={e=>pick(e.target.value)}>
        <option value="">Choose an idle conversation</option>
        {threads.filter(t=>t.id!==coder.threadId).map(t=><option key={t.id} value={t.id}>{t.name||'Codex'} · {t.id.slice(-8)} · {new Date(t.updatedAt*1000).toLocaleDateString()}</option>)}
      </select>
      <button className="dg-inline-button" disabled={busy||!choice} onClick={()=>void act('select-thread',choice)}>Use conversation</button>
      <small>Switching clears trust. Keep the other client idle while using this thread.</small></>}
    </div>}

    </details>
    </>}
    {error&&<p role="alert">{error}</p>}
  </details>;
}
