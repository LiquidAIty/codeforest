// Entity: Agent Integration
// Relationship: Shows the live DeepSeek session and the frozen review handoff that an ordinary Codex session can pick up through MCP.
import {useEffect,useState,type ReactNode} from 'react';
import {apiGet,apiUrl,workspaceHost} from './api';

export type ReviewFinding={title:string;severity?:string;summary?:string;file?:string;line?:number;[key:string]:unknown};
export type ReviewHandoff={
  id:string;requestId?:string|null;origin?:string;
  goal?:{id:string;revision:number;objective:string;phase:string;maxGoalRounds?:number;createdAt?:number;updatedAt?:number}|null;
  baseline:{head?:string|null;branch?:string|null;source?:string|null};
  final:{head?:string|null;branch?:string|null;headChanged?:boolean|null;source?:string|null};
  scope:{files?:string[];tests?:string[];preserve?:string[];state?:string;reason?:string};
  verification:{state:string;outcome?:string;summary?:{total:number;passed:number;failed:number;skipped:number}|null;
    paths?:string[];cases?:Array<{file?:string;name?:string;status?:string}>;incomplete?:boolean;completedAt?:string|null;
    reason?:string;head?:string|null;branch?:string|null;recordedAfterGoalCompletion?:boolean};
  missingEvidence?:string[];
  findings?:ReviewFinding[];findingsSummary?:string;findingsReviewer?:string;findingsPublishedAt?:string;
  completedAt?:string|null;
};
type State={label:string;state:string;reason?:string;threadId?:string|null;title?:string|null;model?:string|null;
  permission?:string|null;active?:boolean;taskStatus?:string;repository?:string;
  goal?:{goal:{phase:string;revision:number;objective:string}}|null;review?:ReviewHandoff|null};
const reasonText:Record<string,string>={
  dsh_bridge_unavailable:'Open DeepSeek Harness so CodeForest can reach its session bridge.',
  open_codeforest_in_session:'Open the CodeForest panel in the DeepSeek session for this repository.',
  multiple_open_sessions:'More than one CodeForest panel is open for this repository.',
  no_session_for_repository:'No DeepSeek session is open for this repository.',
  session_unavailable:'The DeepSeek session is not available.',
};
export function useCoder(view:string,enabled:boolean){
  const [coder,set]=useState<State|null>(null);
  const [status,setStatus]=useState<'checking'|'offline'|'unavailable'|'ready'>('checking');
  const [error,setError]=useState('');
  const [tick,update]=useState(0);
  useEffect(()=>{
    let active=true,timer=0;
    if(!enabled){set(null);setStatus('unavailable');return;}
    setStatus(old=>old==='ready'?old:'checking');
    const poll=async()=>{
      let next:State|null=null;
      try{
        const response=await fetch(apiUrl('/api/codeforest/connected-coder'),{method:'POST',headers:{'content-type':'application/json','x-codeforest-view':view},
          body:JSON.stringify({action:'status'})});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'Connection unavailable');
        next=data.coder||null;
        if(active){setStatus(next?'ready':'offline');setError('');set(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);}
      }catch(e){if(active){set(null);setStatus('unavailable');setError((e as Error).message);}}
      if(active)timer=window.setTimeout(poll,next?.active?2500:5000);
    };
    void poll();return ()=>{active=false;clearTimeout(timer);};
  },[view,enabled,tick]);
  return {coder,error,status,enabled,retry:()=>update(x=>x+1)};
}
/** The portable MCP read works in both the DSH surface and the standalone browser. */
export function useReviewAssignment(root:string|undefined,enabled:boolean){
  const [assignment,setAssignment]=useState<ReviewHandoff|null>(null);
  useEffect(()=>{
    let active=true,timer=0;
    if(!enabled||!root){setAssignment(null);return;}
    setAssignment(null);
    const poll=async()=>{
      try{
        let value:{available?:boolean;assignment?:ReviewHandoff};
        if(workspaceHost()){
          value=await apiGet('/api/codeforest/review-assignment');
        }else{
          const response=await fetch(apiUrl('/api/codeforest/mcp'),{method:'POST',headers:{'content-type':'application/json'},
            body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'review_assignment',arguments:{repo:root}}})});
          const payload=await response.json();
          const result=payload?.result;
          if(!response.ok||!result||result.isError)throw Error(String(result?.content?.[0]?.text||payload?.error||'review_unavailable'));
          value=JSON.parse(result.content?.[0]?.text||'{}');
        }
        const next=(value?.available?value.assignment:null) as ReviewHandoff|null;
        if(active)setAssignment(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
      }catch{/* Keep the last verified frozen handoff on a transient read failure. */}
      if(active&&!workspaceHost())timer=window.setTimeout(poll,4000);
    };
    void poll();
    return ()=>{active=false;window.clearTimeout(timer);};
  },[root,enabled]);
  return assignment;
}
function shortSha(value?:string|null){return value?value.slice(0,10):'working tree';}
export function CoderReview({connection,children}:{connection:ReturnType<typeof useCoder>;children?:ReactNode}){
  const {coder,error,status}=connection;
  const ready=coder?.state==='ready';
  const review=coder?.review||null;
  const goal=coder?.goal?.goal||null;
  const objective=review?.goal?.objective?.split('\n').find(Boolean)||goal?.objective?.split('\n').find(Boolean)||'';
  const label=ready?`DeepSeek connected · ${coder?.title||coder?.threadId?.slice(-8)||'open session'}`
    :status==='checking'?'Checking DeepSeek connection…'
    :status==='offline'?'No connected DeepSeek session'
    :status==='unavailable'?'DeepSeek connection unavailable':'DeepSeek unavailable';
  return <details className="cf-access" open>
    <summary>Connections</summary>
    <div className={ready?'cf-counts':'cf-amber'} role="status">{label}</div>
    {!coder&&status!=='checking'&&<p>{!connection.enabled?'Open the local CodeForest workspace for Agent connection details.':
      status==='offline'?'Choose a connected repository below or pair this checkout with CodeForest.':'The local provider could not be reached.'}
      {connection.enabled&&<> <button className="dg-inline-button" onClick={connection.retry}>Retry</button></>}</p>}
    {coder&&<>
      {ready?<p><small>{coder.label} · {coder.model||'model not reported'} · {coder.active?'running':'idle'}{goal?` · Goal ${goal.phase} rev ${goal.revision}`:''}</small></p>
        :<p>{reasonText[coder.reason||'']||coder.reason||'The DeepSeek session is not ready.'}</p>}
      {review?
        <section aria-label="Codex review handoff" className="cf-review-handoff">
          <strong>Codex review ready</strong>
          {objective&&<p>{objective}</p>}
          <small>{review.baseline?.head?shortSha(review.baseline.head):'starting commit missing'}{review.final?.headChanged?' → '+shortSha(review.final?.head):''}{review.final?.head?'':' · final commit missing'} · {review.verification?.state==='recorded'
            ? review.verification.summary?`${review.verification.summary.passed} passed · ${review.verification.summary.failed} failed`
              :review.verification.outcome==='failed'?'Test run failed':'Test run recorded'
            : 'No test evidence recorded'}</small>
          {review.missingEvidence?.length?<small>Missing evidence: {review.missingEvidence.map(item=>item.replaceAll('_',' ')).join(' · ')}</small>:null}
          <p>Open Codex in this repository and say:</p>
          <code className="cf-review-pickup">Use CodeForest MCP. Pick up the latest completed Goal review for this repository.</code>
        </section>
        :<small>No completed DeepSeek task is waiting for Codex review.</small>}
    </>}
    {error&&<p role="alert">{error}</p>}
    {children}
  </details>;
}
