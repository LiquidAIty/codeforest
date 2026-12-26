// Entity: Verification Impact
// Relationship: Consumes runner events, updates per-file results and invalidates affected evidence after Git changes.
// Entity: Change Review
// Relationship: Observes Git and filesystem changes and signals newly changed paths to the open graph.
// Entity: Agent Integration
// Relationship: Reports the active visual selection and receives the agent's requests via the local event stream.
import type {AnchorGroup,Filters} from './relationships';
import {useEffect,useRef,useState} from 'react';
import {apiUrl,apiGet,workspaceHost,type GitStatus,type Proposal} from './api';
import {fileNodeId,type CodeForest} from './graphModel';
import {gitMap,markStaleForChangedPaths,statusByTestFile,type VerificationState} from './verification';
import type {TestItem,TestResult,TestRun} from './TestsView';
import type {Entry} from './repositoryGraph';
import type {LiveWorkSnapshot} from './CliView';

export type Focus={plan?:Proposal;anchors?:string[];navigation?:{mode?:Filters['mode'];filters:Partial<Filters>;lower?:number;upper?:number;all?:boolean;group?:AnchorGroup;unrestricted:boolean;checkAffected?:boolean;keepFocus?:boolean};action:'review'|'check'|'uncheck'|'replace'|'focus'|'propose';pages?:string[];files:string[];tests:string[];entities:string[];file?:string;relatedFile?:string;symbol?:string;relationship?:string};
export type SharedScope={selected:string[];filterEntities:boolean;hiddenExtensions:string[];types:string[];relations:string[]};
export type SharedScopeSource={id:string;label:string;kind:string};
export type GraphRailFile={file:string;hash:string;kind:string;bytes:number;lines:number;memberships:Array<{entity:string;relationship:string;line:number}>;
  imports:Array<{line:number;specifier:string;target:string|null;verified:boolean;names:string[];evidence:string}>;exports:Array<{name:string;line:number}>;
  tests:Array<{name:string;line:number;kind:string;description?:string}>;issues:string[]};
export type GraphRailEvent={kind:'graph-rail';id:number;phase:'start'|'complete'|'error';startedAt:number;endedAt?:number;paths:string[];
  files?:GraphRailFile[];counts?:{files:number;memberships:number;imports:number;exports:number;tests:number};
  codegraph?:{exists:boolean;valid:boolean;stats:unknown};persistence?:{status:string;files:number;changed?:number;error?:string};error?:string;detail?:string};
type Event = (Focus & {kind:'focus'}) | {kind:'inspected';files:string[]}
  | {kind:'connected';scope?:SharedScope|null;scopeRevision?:number;scopeSource?:SharedScopeSource}
  | {kind:'scope-sync';revision:number;scope:SharedScope;source?:SharedScopeSource;at:number}
  | {kind:'case';test:Omit<TestItem,'status'>&{status:TestItem['status']|'running'}}
  | {kind:'run-start';files:string[]} | {kind:'group';files:string[];result:TestRun}
  | {kind:'coverage';file:string;lines:number;total:number} | {kind:'run-end';result:TestResult} | {kind:'run-error';message:string}
  | {kind:'tree-changed';paths:string[];at:number;entries?:Entry[]} | {kind:'graph-sync';inventoryReady?:boolean}
  | {kind:'activity';work:LiveWorkSnapshot|null}
  | {kind:'watch-error';message:string} | GraphRailEvent;
const add=(a:Set<string>,b:string[])=>new Set([...a,...b]);
export function useSignals(root:string|undefined,graph:CodeForest|null,onFocus:(f:Focus)=>void,selection:object,onSaved:(paths:string[],entries:Entry[])=>void,hostRevision=0,onSharedScope?:(scope:SharedScope)=>void){
  const view=useRef(crypto.randomUUID()).current;
  const [connected,setConnected]=useState(false);
  const [git,setGit]=useState<GitStatus|null>(null);
  const [gitError,setGitError]=useState('');
  const [watchError,setWatchError]=useState('');
  const [treeRevision,setTreeRevision]=useState(0);
  const [inventoryRevision,setInventoryRevision]=useState(0);
  const [inspected,setInspected]=useState(new Set<string>());
  const [observedActivity,setObservedActivity]=useState(new Map<string,number>());
  const [fresh,setFresh]=useState(new Set<string>());
  const [flash,setFlash]=useState(new Set<string>());
  const [running,setRunning]=useState(false);
  const [lastRun,setLastRun]=useState<TestResult|null>(null);
  const [error,setError]=useState('');
  const [states,setStates]=useState<Record<string,VerificationState>>({});
  const [items,setItems]=useState<TestItem[]>([]);
  const [coverage,setCoverage]=useState<Record<string,string>>({});
  const [railEvents,setRailEvents]=useState<GraphRailEvent[]>([]);
  const [hookActivity,setHookActivity]=useState<LiveWorkSnapshot|null>(null);
  useEffect(()=>{
    if(!root||!workspaceHost()||!hostRevision)return;
    setTreeRevision(value=>value+1);
    setInventoryRevision(value=>value+1);
  },[root,hostRevision]);
  const live=useRef({graph,onFocus,onSaved,connected,onSharedScope});live.current={graph,onFocus,onSaved,connected,onSharedScope};
  const previous=useRef<GitStatus|null>(null);
  const selected=JSON.stringify({...selection,view,verification:{
    running,summary:lastRun?.summary,stale:Object.values(states).filter(s=>s==='stale').length,
    failedFiles:Object.keys(states).filter(f=>states[f]==='failed').slice(0,50),
  }});
  useEffect(()=>{
    if(!root||!connected)return;
    void fetch(apiUrl('/api/codeforest/selection'),{method:'POST',headers:{'content-type':'application/json'},body:selected}).catch(()=>setConnected(false));
  },[root,connected,selected]);
  const [refreshGit,setRefreshGit]=useState(0);
  useEffect(()=>{
    if(!root)return;
    const host=workspaceHost();
    let active=true,timer:number,force=refreshGit>0;
    const poll=async()=>{
      let delay=4500;
      try{
        const state=await apiGet<GitStatus>('/api/codeforest/git/status');
        if(!active)return;
        const prev=previous.current,now=gitMap(state),old=gitMap(prev);
        const paths=new Set([...now.keys(),...old.keys()].filter(p=>old.get(p)!==now.get(p)));
        const changed=!!prev&&(paths.size>0||prev.head!==state.head||prev.branch!==state.branch||prev.excluded!==state.excluded);
        if(paths.size){
          setFresh(paths);window.clearTimeout(timer);timer=window.setTimeout(()=>setFresh(new Set()),1500);
          const g=live.current.graph;
          if(g)setStates(s=>markStaleForChangedPaths(g,s,paths));
          setCoverage({});
        }
        if(force||!prev||changed)setGit(state);
        if(changed){setTreeRevision(n=>n+1);if(!live.current.connected)setInventoryRevision(n=>n+1);}
        previous.current=state;force=false;setGitError('');
      }catch(e){delay=15000;if(active)setGitError((e as Error).message);}
      if(active&&(!host||host.watchGit))refresh=window.setTimeout(poll,delay);
    };
    let refresh=0;
    void poll();
    return ()=>{active=false;clearTimeout(timer);clearTimeout(refresh);setFresh(new Set());};
  },[root,refreshGit]);
  useEffect(()=>{
    if(!root||workspaceHost())return;
    const stream=new EventSource(apiUrl('/api/codeforest/events?view='+view));
    const observed=new Map<string,TestItem>();
    const working=new Set<string>();
    const status:Record<string,VerificationState>={};
    let pulse=0,update=0;
    let clearFresh=0;
    let closed=false;
    const touched=new Set<string>();
    const markActivity=(files:Iterable<string>,running=false)=>{
      const now=Date.now(),until=running?Infinity:now+5000;
      const paths=new Set([...files].slice(0,8));
      if(!paths.size)return;
      setObservedActivity(old=>new Map([
        ...[...paths].map(file=>[file,until] as const),
        ...[...old].filter(([file,end])=>end>now&&!paths.has(file)),
      ].slice(0,16)));
    };
    const markFresh=(paths:string[])=>{
      setFresh(new Set(paths));
      window.clearTimeout(clearFresh);clearFresh=window.setTimeout(()=>setFresh(new Set()),1500);
    };
    function publish(){
      update=0;
      const next={...status};
      setStates(s=>({...s,...next}));
      setItems([...observed.values()]);
      setFlash(new Set(touched));touched.clear();
      clearTimeout(pulse);pulse=window.setTimeout(()=>setFlash(new Set()),800);
    }
    const schedule=()=>{if(!update)update=window.setTimeout(publish,55);};
    stream.onerror=()=>{markActivity(working);setConnected(false);setRunning(false);setStates(s=>Object.fromEntries(Object.entries(s).map(([k,v])=>[k,v==='running'?'incomplete':v])));};
    stream.onmessage=({data})=>{
      const e=JSON.parse(data) as Event;
      switch(e.kind){
        case 'connected':if(e.scope)live.current.onSharedScope?.(e.scope);setConnected(true);setWatchError('');setRefreshGit(n=>n+1);
          void apiGet<{work:LiveWorkSnapshot|null}>('/api/codeforest/activity')
            .then(data=>{if(!closed)setHookActivity(data.work??null);}).catch(()=>{});
          break;
        case 'scope-sync':live.current.onSharedScope?.(e.scope);break;
        case 'activity':setHookActivity(e.work);break;
        case 'watch-error':setWatchError(e.message);break;
        case 'graph-sync':if(e.inventoryReady)setInventoryRevision(n=>n+1);break;
        case 'tree-changed':{
          if(e.paths.length){
            markFresh(e.paths);
            if(e.entries)live.current.onSaved(e.paths,e.entries);
            const g=live.current.graph;
            if(g)setStates(s=>markStaleForChangedPaths(g,s,new Set(e.paths)));
            setCoverage({});
          }
          setTreeRevision(n=>n+1);setRefreshGit(n=>n+1);break;
        }
        case 'graph-rail':{
          setRailEvents(old=>[...old.filter(event=>event.id!==e.id),e]
            .sort((a,b)=>b.id-a.id).slice(0,16));break;
        }
        case 'focus':if(e.action==='review')setRefreshGit(n=>n+1);live.current.onFocus(e);break;
        case 'inspected':markActivity(e.files);setInspected(a=>add(a,e.files));break;
        case 'coverage':setCoverage(v=>({...v,[e.file]:e.lines+' / '+e.total+' lines observed'}));break;
        case 'run-start':{
          setError('');setRunning(true);setLastRun(null);working.clear();
          for(const file of Object.keys(status))delete status[file];
          for(const file of e.files)working.add(file);
          markActivity(working,true);
          for(const [id,t] of observed)if(working.has(t.file||''))observed.delete(id);
          setStates(old=>Object.fromEntries(Object.entries(old).filter(([file])=>!working.has(file))));
          setItems([...observed.values()]);
          break;
        }
        case 'case':{
          const file=e.test.file;if(!file)break;
          touched.add(fileNodeId(file));
          if(e.test.status==='running'){if(status[file]!=='failed')status[file]='running';}
          else {
            const item=e.test as TestItem;
            const id=file+'\0'+(item.fullName||item.name);
            if(observed.get(id)?.status!=='failed')observed.set(id,item);
            if(status[file]!=='failed')status[file]=item.status==='skipped'?(status[file]==='passed'?'passed':'untested'):item.status;
          }
          schedule();break;
        }
        case 'group':{
          const group={...e.result,files:e.files};
          Object.assign(status,statusByTestFile({runs:[group],tests:group.results}));
          for(const file of e.files)touched.add(fileNodeId(file));
          for(const t of group.results)observed.set((t.file||'')+'\0'+(t.fullName||t.name),t);
          schedule();break;
        }
        case 'run-end':{
          markActivity(working);
          setRefreshGit(n=>n+1);
          setRunning(false);setLastRun(e.result);
          for(const [id,t] of observed)if(working.has(t.file||'') && e.result.tests.some(item=>item.file===t.file))observed.delete(id);
          for(const item of e.result.tests)observed.set((item.file||'')+'\0'+(item.fullName||item.name),item);
          working.clear();
          Object.assign(status,statusByTestFile(e.result));schedule();break;
        }
        case 'run-error':{
          for(const file of working)if(!status[file]||status[file]==='running')status[file]='incomplete';
          markActivity(working);working.clear();
          setRunning(false);setError(e.message);schedule();break;
        }
      }
    };
    return ()=>{closed=true;stream.close();clearTimeout(update);clearTimeout(pulse);clearTimeout(clearFresh);};
  },[root,view]);
  async function run(paths:string[]){
    if(!paths.length||running)return;
    setError('');setRunning(true);
    try{
      const response=await fetch(apiUrl('/api/codeforest/tests/run'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({paths,timeoutMs:180000})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Runner unavailable.');
      if(!connected){setLastRun(result);setItems(result.tests);setStates(old=>({...old,...statusByTestFile(result)}));}
    }catch(e){setError((e as Error).message);}
    finally{setRunning(false);}
  }
  return {view,connected,git,gitError,watchError,treeRevision,inventoryRevision,retryGit:()=>setRefreshGit(n=>n+1),inspected,observedActivity,fresh,flash,running,lastRun,states,items,coverage,error,run,railEvents,activity:hookActivity};
}
