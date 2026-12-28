// Entity: Entity Wiki
// Relationship: Opens the matching chapter when a document or Entity is selected and follows its source links.
// Entity: Source Editing
// Relationship: Keeps the worktree’s unsaved drafts across Inspector tabs and routes structural definitions into the editor.
// Entity: CodeGraph
// Relationship: Combines curated and untagged files in one graph and exposes source header review.
// Entity: Relationship Exploration
// Relationship: Keeps the active file, camera history and relationship filters together across Inspector tabs.
// Entity: Change Review
// Relationship: Shares a worktree-local proposal, Git baseline and verification overlays across the graph and Diff.
// Entity: Agent Integration
// Relationship: Shows DeepSeek connection state and the frozen review handoff without controlling a Codex conversation.
// Entity: Application Shell
// Relationship: Keeps the file graph mounted during editing and connects host Activity to graph emphasis and camera follow.
import {CoderReview,useCoder,useReviewAssignment} from './CoderReview';
import NativeGoal,{goalSelectionKey,normalizeGoalSelection,planSelectionKey,readGoalSelection,type NativeGoalProjection,type NativeTodo} from './NativeGoal';
import {useEffect,useMemo,useRef,useState} from 'react';
import {apiGet, apiUrl, bindWorkspace, workspaceHost, type RepoInfo,type GitEntry,type Proposal} from './api';
import {entityNodeId,fileNodeId,type FileType} from './graphModel';
import GraphCanvas,{nodeColor,type GraphOrder,type GraphColor} from './GraphCanvas';
import type {CameraAction,CameraFrame} from './GraphCanvas';
import GraphNavigation,{type Compass} from './GraphNavigation';
import {distances,initialFilters,neighborhood,pathTo,pathways,type AnchorGroup,type Filters} from './relationships';
import ImpactPanel from './ImpactPanel';
import RepositoryEditor,{SourceReader} from './RepositoryEditor';
import Wiki,{Markdown} from './Wiki';
import type {Context,BufferState} from './editorSupport';
import Inspector from './Inspector';
import {compareFiles,observedReview,recordedTestStatuses,useComparison} from './review';
import {ChangesPanel} from './ChangesView';
import TestsPanel from './TestsView';
import SettingsView,{ServiceStatus} from './SettingsView';
import WorkspaceLayout,{InspectorPanelContext} from './WorkspaceLayout';
import {WorkspaceFilm} from './LiquidFilmSettings';
import type {Film} from './liquidFilm';
import {useCodeForestPrefs} from './codeforestPreferences';
import {GraphPaperBackground} from './GraphPaperBackground';
import {buildVerificationProjection} from './verification';
import {projectFiles,lensDetails,type NativeGraph,type Inventory,type Detail} from './repositoryGraph';
import {useSignals,type Focus,type SharedScope} from './useSignals';
import {InspectorRange} from './GraphNavigation';
import {GraphPanel} from './GraphPanels';
import {rememberRepository, resolveStartupRepository} from './repositoryStartup';
import CliView,{type LiveWorkSnapshot,type LiveWorkEntry,type LiveWorkMessage} from './CliView';
import FileContext from './FileContext';
type Tab='Context'|'CLI'|'Review'|'Project';
const empty=new Set<string>();
type View={pose:CameraFrame|null;nodeId:string|null;linkId:string|null;symbol:number|null;tab:Tab;open:boolean;
  anchors:string[];group:AnchorGroup;filters:Filters;mode:string;extra:Set<string>;selected:Set<string>;filterEntities:boolean;
  structure:boolean;detailScope:string;curated:boolean;remaining:boolean};
function changed(current:Set<string>,values:string[],action:string){
  const next=new Set(action==='replace'?[]:current);
  for(const value of values)if(action==='uncheck')next.delete(value);else next.add(value);
  return next;
}
function toggle<T>(values:Set<T>,key:T){
  const next=new Set(values);if(next.has(key))next.delete(key);else next.add(key);return next;
}
function fileExtension(file?:string){
  const name=(file||'').split('/').at(-1)||'';
  const dot=name.lastIndexOf('.');
  return dot>=0?name.slice(dot).toLowerCase():'Other';
}
type Status={nodes:number;edges:number;indexed_at:string;project:string};
function combineWork(...sources:(LiveWorkSnapshot|null|undefined)[]):LiveWorkSnapshot|null{
  const available=sources.filter((source):source is LiveWorkSnapshot=>!!source?.available);
  if(!available.length)return sources.find(Boolean)??null;
  const commands=new Map<string,LiveWorkEntry>(),messages=new Map<string,LiveWorkMessage>();
  for(const source of available){
    for(const command of source.commands)commands.set(command.id,command);
    for(const message of source.messages||[])messages.set(message.id,message);
  }
  const activeCommands=[...commands.values()];
  return {available:true,commands:activeCommands,messages:[...messages.values()],active:activeCommands.filter(command=>command.state==='running').length};
}

export type NativeContext={
  sessionId?:string;sessionTitle?:string;nativeGoal?:NativeGoalProjection|null;nativeTodos?:readonly NativeTodo[]|null;
  liveWork?:LiveWorkSnapshot|null;film?:Film;
  hostRevision?:number;
  shareContext?:(text:string)=>Promise<void>;draftPrompt?:(text:string)=>Promise<void>;
  onRepositoryChange?:(root:string)=>void;
};
export default function CodeForestApp(context:NativeContext={}){
  const [folder,setFolder]=useState('');
  function switchFolder(root:string){
    if(context.onRepositoryChange){context.onRepositoryChange(root);return;}
    if(!workspaceHost()&&!window.__CODEFOREST_API_BASE__){
      const url=new URL(window.location.href);url.searchParams.set('repo',root);
      window.history.replaceState(null,'',url);
    }
    rememberRepository(root);
    bindWorkspace(root);setFolder(root);
  }
  return <Repository key={folder} switchFolder={switchFolder} {...context}/>;
}

function Repository({switchFolder,sessionId,sessionTitle,nativeGoal,nativeTodos,liveWork,film,hostRevision}:{switchFolder:(f:string)=>void}&NativeContext){
  const host=workspaceHost();
  const initialized=useRef(false);
  const [repo,setRepo]=useState<RepoInfo|null>(null);
  const [inventory,setInventory]=useState<Inventory|null>(null);
  const [native,setNative]=useState<NativeGraph|null>(null);
  const nativeFilterDefaults=useRef({types:false,relations:false});
  const [index,setIndex]=useState<Status|null>(null);
  const [problem,setProblem]=useState(''),[indexError,setIndexError]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState('Checking index…');
  const [request,setRequest]=useState({revision:0,full:false});
  const [open,setOpen]=useState(()=>{try{return localStorage.getItem('codeforest.inspector.open.v1')!=='false';}catch{return true;}});
  const buffers=useRef(new Map<string,BufferState>()).current;
  const [drafts,setDrafts]=useState<string[]>([]);
  const [wide,setWide]=useState(false);
  const [reading,read]=useState('');
  const [fileView,setFileView]=useState<'node'|'source'>('node');
  const [editing,edit]=useState('');
  const sortBy:GraphOrder='Entity';
  const colorBy:GraphColor='Language';
  const savedEye=useRef<CameraFrame|null>(null);
  const beginEdit=(file:string)=>{savedEye.current=pose.current;setFileView('source');edit(file);setTab('Context');setOpen(true);};
  const finishEditing=()=>{edit('');setFileView('node');setOpen(true);setTab('Context');if(savedEye.current)setCamera({id:++seq.current,kind:'restore',frame:savedEye.current});};
  const [definition,setDefinition]=useState<{file:string;line:number;end?:number}|null>(null);
  useEffect(()=>{
    const leave=(event:BeforeUnloadEvent)=>{if([...buffers.values()].some(b=>b.dirty)){event.preventDefault();event.returnValue=true;}};
    window.addEventListener('beforeunload',leave);
    return ()=>{window.removeEventListener('beforeunload',leave);for(const b of buffers.values())b.model.dispose();buffers.clear();};
  },[buffers]);
  useEffect(()=>{if(!open)setWide(false);},[open]);
  const [tab,setTab]=useState<Tab>('Context');
  const [reviewMode,setReviewMode]=useState<'changes'|'tests'>('changes');
  const [appearance,change]=useCodeForestPrefs();
  const [curated,setCurated]=useState(true),[remaining,setRemaining]=useState(false);
  const [showEntities,setShowEntities]=useState(true),[showEdges,setShowEdges]=useState(true);
  const [filterEntities,setFilterEntities]=useState(false);
  const [selected,setSelected]=useState(new Set<string>());
  const [hideTypes,setHideTypes]=useState(new Set<FileType>());
  const [hideExtensions,setHideExtensions]=useState(new Set<string>());
  const [hideLinks,setHideLinks]=useState(new Set(['Text overlap']));
  const [reviewId,setReviewId]=useState(0);
  const [plan,setPlan]=useState<Proposal|null>(null);
  const [baseline,setBaseline]=useState('HEAD');
  const manualBaseline=useRef('');
  const appliedFrozenBaseline=useRef('');
  const [checked,setChecked]=useState(new Set<string>());
  const [tests,setTests]=useState<Record<string,boolean>>({});
  const [reviewFlags,setReviewFlags]=useState(new Set<string>());
  const [nodeId,setNodeId]=useState<string|null>(null),[linkId,setLinkId]=useState<string|null>(null);
  const [symbol,setSymbol]=useState<number|null>(null);
  const [camera,setCamera]=useState<CameraAction|null>(null);
  const [pan,setPan]=useState(false);
  const [removed,setRemoved]=useState<GitEntry[]>([]);
  const [freeze,setFreeze]=useState(false),[follow,setFollow]=useState(true);
  const [mode,setMode]=useState('All');
  const [structure,setStructure]=useState(false);
  const [detailScope,setDetailScope]=useState('Selected file');
  const [types,setTypes]=useState(new Set<string>());
  const [relationTypes,setRelationTypes]=useState(new Set<string>());
  const [selectionHydrated,setSelectionHydrated]=useState(false);
  const pendingSharedScope=useRef<SharedScope|null>(null);
  const [density,setDensity]=useState(12);
  const [proposalLabels,setProposalLabels]=useState(true);
  const [lastFocus,setLastFocus]=useState<Focus|null>(null);
  const [extra,setExtra]=useState(empty);
  const [structuralEdge,setStructuralEdge]=useState('');
  const [trail,setTrail]=useState<View[]>([]);
  const [ahead,setAhead]=useState<View[]>([]);
  const [filters,setFilters]=useState<Filters>(initialFilters);
  const [group,setGroup]=useState<AnchorGroup>('selected');
  const [anchors,setAnchors]=useState<string[]>([]);
  const [scanScope,setScanScope]=useState('changed');
  const [checkImpact,setCheckImpact]=useState(false);
  const [autoFailure,setAutoFailure]=useState(false);
  const centerFile=useRef<string|null>(null);
  const compass=useRef<Compass>(null),pose=useRef<CameraFrame|null>(null);
  const snapshot=(eye=pose.current):View=>({pose:eye,nodeId,linkId,symbol,tab,open,anchors,group,filters,mode,extra,selected,filterEntities,
    structure,detailScope,curated,remaining});
  function remember(eye=pose.current){
    const entry=snapshot(eye);
    setTrail(v=>[...v.slice(-39),entry]);setAhead([]);
  }
  const seq=useRef(0);
  const focus=(kind:CameraAction['kind'],file?:string)=>setCamera({kind,id:++seq.current,file});
  const root=repo?.root;
  const selectionKey=root?`codeforest.selection.v1:${root}`:'';
  function applySharedScope(scope:SharedScope){
    if(!selectionHydrated){pendingSharedScope.current=scope;return;}
    setSelected(new Set(scope.selected));
    setFilterEntities(scope.filterEntities===true);
    setHideExtensions(new Set(scope.hiddenExtensions));
    setTypes(new Set(scope.types));
    setRelationTypes(new Set(scope.relations));
  }
  useEffect(()=>{
    if(selectionHydrated||!root||!inventory)return;
    const availableTypes=[...new Set((native?.nodes||[]).map(node=>node.label).filter(label=>label!=='File'))];
    const availableRelations=[...new Set((native?.edges||[]).map(edge=>edge.type))];
    let saved:Record<string,unknown>={};
    try{saved=JSON.parse(localStorage.getItem(selectionKey)||'null')||{};}catch{/* selection storage optional */}
    const names=inventory.summaries.map(entity=>entity.name);
    const incoming=pendingSharedScope.current;
    if(incoming){
      pendingSharedScope.current=null;
      setSelected(new Set(incoming.filterEntities?incoming.selected.filter(name=>names.includes(name)):names));
      setFilterEntities(incoming.filterEntities===true);
      setHideExtensions(new Set(incoming.hiddenExtensions));
      setTypes(new Set(native?incoming.types.filter(type=>availableTypes.includes(type)):incoming.types));
      setRelationTypes(new Set(native?incoming.relations.filter(type=>availableRelations.includes(type)):incoming.relations));
      setSelectionHydrated(true);
      return;
    }
    const savedEntityList=Array.isArray(saved.entities)?saved.entities:null;
    const savedEntities=savedEntityList?names.filter(name=>savedEntityList.includes(name)):null;
    setSelected(new Set(savedEntities??names));
    setFilterEntities(savedEntities!==null&&savedEntities.length!==names.length);
    setHideExtensions(new Set(Array.isArray(saved.hiddenExtensions)?saved.hiddenExtensions.filter((value):value is string=>typeof value==='string'):[]));
    const savedTypeList=Array.isArray(saved.types)?saved.types:null;
    nativeFilterDefaults.current.types=!native&&!savedTypeList;
    const savedTypes=savedTypeList?(native?availableTypes.filter(type=>savedTypeList.includes(type)):savedTypeList.filter((value):value is string=>typeof value==='string')):availableTypes;
    setTypes(new Set(savedTypes));
    const savedRelationList=Array.isArray(saved.relations)?saved.relations:null;
    nativeFilterDefaults.current.relations=!native&&!savedRelationList;
    const savedRelations=savedRelationList?(native?availableRelations.filter(type=>savedRelationList.includes(type)):savedRelationList.filter((value):value is string=>typeof value==='string')):availableRelations;
    setRelationTypes(new Set(savedRelations));
    setSelectionHydrated(true);
  },[root,inventory,native,selectionKey,selectionHydrated]);
  useEffect(()=>{
    if(!root||!selectionHydrated)return;
    try{localStorage.setItem(selectionKey,JSON.stringify({entities:[...selected],hiddenExtensions:[...hideExtensions],types:[...types],relations:[...relationTypes]}));}
    catch{/* selection storage optional */}
  },[root,selectionKey,selectionHydrated,selected,hideExtensions,types,relationTypes]);
  useEffect(()=>{
    let live=true;
    resolveStartupRepository().then(info=>{
      if(!live)return;bindWorkspace(info.root);rememberRepository(info.root);setRepo(info);
    }).catch(e=>{if(live)setProblem(e.message);});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{try{localStorage.setItem('codeforest.inspector.open.v1',String(open));}catch{/* host storage optional */}},[open]);
  useEffect(()=>{
    if(!root)return;
    let live=true;
    const refresh=request.revision?'?refresh=1':'';
    const inventoryRead=()=>apiGet<Inventory>('/api/codeforest/graph'+refresh).then(data=>{
      if(!live||data.repo!==root)return;
      if(!initialized.current){
        initialized.current=true;
        if(!data.summaries.length){setCurated(false);setRemaining(true);}
        else setSelected(new Set(data.summaries.map(entity=>entity.name)));
      }
      setInventory(data);setProblem('');
      if(!request.revision)setIndexError(data.indexAvailable===false?'No Code Based Memory index for this folder. Use Index repository in Settings.':'Code Based Memory structure not loaded. Use Refresh repository in Settings.');
    }).catch(e=>{if(live)setProblem(e.message);});
    void inventoryRead();
    if(!request.revision)return ()=>{live=false;};
    async function readIndex(){
      setBusy(true);setIndexError('');setLoading(request.full?'Rebuilding index…':'Checking index…');
      try{
        if(!host&&request.full){
          const r=await fetch(apiUrl('/api/codeforest/index'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({full:request.full})});
          const info=await r.json();
          if(!live)return;
          if(!r.ok||info.status!=='ready')throw new Error(info.error||'Index '+info.status);
          setIndex(info);
          await inventoryRead();
        }
        setLoading('Loading graph relationships…');
        const layoutQuery=new URLSearchParams();
        if(request.full)layoutQuery.set('refresh','1');
        if(appearance.nodeBudget)layoutQuery.set('maxNodes',String(appearance.nodeBudget));
        const data=await apiGet<NativeGraph>('/api/codeforest/codegraph-layout'+(layoutQuery.size?'?'+layoutQuery.toString():''));
        if(!live||data.repo!==root)return;
        if(nativeFilterDefaults.current.types)setTypes(new Set(data.nodes.map(node=>node.label).filter(label=>label!=='File')));
        if(nativeFilterDefaults.current.relations)setRelationTypes(new Set(data.edges.map(edge=>edge.type)));
        nativeFilterDefaults.current={types:false,relations:false};
        setNative(data);setIndexError('');
      }catch(e){if(live)setIndexError((e as Error).message);}
      finally{if(live)setBusy(false);}
    }
    void readIndex();return ()=>{live=false;};
  },[root,request,appearance.nodeBudget,host]);
  const projection=useMemo(()=>inventory?projectFiles(inventory,native,removed):null,[inventory,native,removed]);
  const graph=projection?.graph||null;
  const node=projection?.byId.get(nodeId||'')||null;
  const link=graph?.links.find(l=>l.id===linkId)||null;
  const activeFile=node?.file;
  const activeCodegraphNodes=useMemo(()=>activeFile&&projection?new Set((projection.byFile.get(activeFile)||[]).map(n=>n.id)):new Set<number>(),
    [activeFile,projection]);
  const activeCodegraphEdgeStats=useMemo(()=>{
    const types=new Map<string,number>();let total=0;
    if(native)for(const edge of native.edges)if(activeCodegraphNodes.has(edge.source)||activeCodegraphNodes.has(edge.target)){
      total++;types.set(edge.type,(types.get(edge.type)||0)+1);
    }
    return {total,types:[...types].sort((left,right)=>right[1]-left[1])};
  },[native,activeCodegraphNodes]);
  const activeCodeGraphLinks=useMemo(()=>node&&graph?graph.links.filter(link=>link.source===node.id||link.target===node.id):[],
    [node,graph]);
  const activeCodegraphSymbols=useMemo(()=>activeFile&&projection?(projection.byFile.get(activeFile)||[]).filter(item=>item.label!=='File'):[],
    [activeFile,projection]);
  const activeFileBasename=activeFile?.split('/').at(-1)||'';
  const activeFileExtension=activeFileBasename.includes('.')?'.'+activeFileBasename.split('.').at(-1):'';
  const proposedTests=Object.keys(tests).filter(f=>tests[f]);
  const allEntityNames=inventory?.summaries.map(entity=>entity.name)||[];
  const selectionFilterActive=filterEntities||hideExtensions.size>0;
  const membership=new Map<string,string[]>();
  for(const item of graph?.nodes||[])if(item.file&&item.kind!=='entity')membership.set(item.file,item.entities||[]);
  const allowedScopeFile=(file:string)=>!hideExtensions.has(fileExtension(file))
    &&(!filterEntities||(membership.get(file)||[]).some(name=>selected.has(name)));
  const selectionContext={
    files:[...new Set([
      ...(selectionFilterActive&&graph?graph.nodes.filter(item=>item.file&&item.kind!=='entity'&&allowedScopeFile(item.file)).map(item=>item.file!):[]),
      ...[...checked].filter(allowedScopeFile),
    ])],
    tests:proposedTests.filter(allowedScopeFile),
    entities:filterEntities?[...selected]:allEntityNames,
    fileTypes:(graph?.nodes||[]).filter(item=>item.file&&item.kind!=='entity'&&allowedScopeFile(item.file)&&selectionFilterActive)
      .map(item=>fileExtension(item.file!)).filter((value,index,all)=>all.indexOf(value)===index).sort(),
    ...(types.size!==[...new Set(native?.nodes.map(item=>item.label).filter(label=>label!=='File')||[])].length?{cbmNodeTypes:[...types]}:{}),
    ...(relationTypes.size!==[...new Set(native?.edges.map(edge=>edge.type)||[])].length?{cbmRelations:[...relationTypes]}:{}),
  };
  const goalStorageKey=nativeGoal?goalSelectionKey(sessionId||'local',nativeGoal.goal.id):'';
  const savedGoalScope=goalStorageKey?readGoalSelection(goalStorageKey):null;
  const savedOrdinaryScope=!nativeGoal&&root?readGoalSelection(planSelectionKey(sessionId||'local',root)):null;
  const reviewPlan=useMemo<Proposal|null>(()=>savedGoalScope?{
    files:[...savedGoalScope.files],tests:[...savedGoalScope.tests],entities:[...savedGoalScope.entities],
    startCommit:savedGoalScope.head||plan?.startCommit||'',preexisting:plan?.preexisting??null,
  }:plan??(savedOrdinaryScope?{
    files:[...savedOrdinaryScope.files],tests:[...savedOrdinaryScope.tests],entities:[...savedOrdinaryScope.entities],
    startCommit:savedOrdinaryScope.head||'HEAD',preexisting:null,
  }:null),[savedGoalScope,savedOrdinaryScope,plan]);
  const reviewFlagKey=root?`codeforest.goal-flags.v1:${root}:${nativeGoal?.goal.id||'no-goal'}`:'';
  useEffect(()=>{
    const next=new Set<string>();
    try{
      const raw=reviewFlagKey?localStorage.getItem(reviewFlagKey):null;
      if(raw)for(const value of JSON.parse(raw) as unknown[])if(typeof value==='string')next.add(value);
    }catch{/* local review notes are optional */}
    setReviewFlags(next);
  },[reviewFlagKey]);
  function toggleReviewFlag(file:string){
    setReviewFlags(current=>{
      const next=toggle(current,file);
      try{if(reviewFlagKey)localStorage.setItem(reviewFlagKey,JSON.stringify([...next]));}catch{/* local review notes are optional */}
      return next;
    });
  }
  function choose(id:string,zoom=true){
    if(editing)edit('');
    const next=projection?.byId.get(id);if(!next)return;
    setFileView('node');
    remember();
    if(next.kind==='test'&&signals.states[next.file||'']==='failed' && (filters.mode!=='impact'||filters.unrestricted)){
      setFilters(v=>({...v,mode:'impact',impact:[0,1],unrestricted:false}));setGroup('selected');setAnchors([next.id]);
      setMode('All');
    }else if(filters.mode!=='impact'||filters.unrestricted||!anchorIds.size){
      setGroup('selected');setAnchors([next.id]);
    }
    setNodeId(next.id);setLinkId(null);setSymbol(null);setStructuralEdge('');setOpen(true);setDefinition(null);read('');
    setTab('Context');
    if(next.file)read(next.file);
    if(next.file&&root&&host?.inspectFile)void host.inspectFile(root,next.file)
      .then(()=>{})
      .catch(error=>setIndexError(error instanceof Error?error.message:'File relationships unavailable.'));
    if(zoom)focus('focus',next.id);
  }
  function openNode(id:string){
    choose(id);
  }
  function reveal(file:string,zoom=true){
    const target=projection?.byId.get(fileNodeId(file));
    if(target?.kind==='entity')setShowEntities(true);
    if(target?.fileType)setHideTypes(prev=>{const next=new Set(prev);next.delete(target.fileType!);return next;});
    setExtra(old=>new Set([...old,file]));setMode('All');choose(fileNodeId(file),zoom);
  }
  function receive(e:Focus,manual=false){
    if(editing){setLastFocus(e);return;}
    const preserveView=!manual&&tab!=='Context';
    if(e.action==='review'){
      if(follow){
        const paths=[...result.planned,...result.changed,...(plan?.tests||[]),...Object.keys(signals.states)];
        setMode('Investigation');setExtra(new Set(paths));setHideTypes(new Set());setShowEntities(true);
        setGroup('files');setAnchors([]);setFilters(initialFilters);setLinkId(null);setSymbol(null);setNodeId(null);
        if(!paths.length)setMode('All');
      setReviewId(id=>id+1);if(manual){setTab('Review');setReviewMode('changes');setOpen(true);}focus('fit');
      }
      return;
    }
    setLastFocus(e);
    if(e.action==='propose'){
      setProposalLabels(true);
      if(!manual){
        if(e.plan){setPlan(e.plan);setBaseline(e.plan.startCommit||'HEAD');}
        setChecked(new Set(e.files));setTests(Object.fromEntries(e.tests.map(f=>[f,true])));
        setSelected(new Set(e.entities));setFilterEntities(e.entities.length>0);
      }
      if(!follow&&!manual)return;
      remember();setMode('Investigation');setExtra(new Set([...e.files,...e.tests,...(e.pages||[])]));
      setCurated(true);setShowEntities(true);setShowEdges(true);setHideTypes(new Set());setStructure(false);
      setFilters(initialFilters);setGroup('selected');setAnchors([]);setNodeId(null);setLinkId(null);setSymbol(null);
      if(manual){setTab('Context');setOpen(true);}focus('fit');return;
    }
    if(e.action!=='focus'&&!manual){
      setChecked(current=>changed(current,e.files,e.action));
      setTests(prev=>Object.fromEntries([...changed(new Set(Object.keys(prev).filter(f=>prev[f])),e.tests,e.action)].map(f=>[f,true])));
    }
    if(!follow&&!manual)return;
    setDefinition(null);read('');
    if(e.navigation){
      const nav=e.navigation;
      remember();
      const primary=e.file||e.files[0]||e.tests[0]||e.relatedFile;
      const requested=e.anchors?.length?e.anchors.map(fileNodeId):primary?[fileNodeId(primary)]:e.entities.map(entityNodeId);
      const first=primary?fileNodeId(primary):requested[0]||nodeId;
      const resolved=projection?.byId.get(first||'')?.id||first;
      if(requested.length)setAnchors(requested.map(id=>projection?.byId.get(id)?.id||id));
      setGroup(nav.group||(requested.length>1?'files':'selected'));
      setMode('All');setSelected(empty);setFilterEntities(false);
      if(nav.group==='modified'||nav.group==='failures'||nav.group==='checked'){setRemaining(true);setCurated(true);}
      setExtra(new Set([...e.files,...e.tests,...(e.anchors||[]),...(primary?[primary]:[])]));
      if(e.entities.length){setCurated(true);setShowEntities(true);}
      setFilters(v=>{
        const key=nav.mode||v.mode;
        const next={...v,...nav.filters,mode:key,unrestricted:nav.unrestricted};
        if(nav.lower!=null||nav.upper!=null||nav.all)next[key]=[nav.lower??0,nav.all?null:nav.upper??(key==='strength'?1:null)];
        return next;
      });
      setCheckImpact(!!nav.checkAffected&&nav.mode==='impact');
      if(resolved&&!nav.keepFocus){
        if(!preserveView)setNodeId(resolved);setLinkId(null);setSymbol(null);focus('focus',resolved);
      }
      if(nav.unrestricted){setNodeId(null);setLinkId(null);setSymbol(null);setStructure(false);setAnchors([]);}
      if(e.symbol){
      setDetailScope('Selected file');setStructure(true);
        const hit=native?.nodes.find(n=>n.qualified_name===e.symbol);
        if(hit){setSymbol(hit.id);setTypes(t=>new Set([...t,hit.label]));}
      }
      if(manual){setTab('Context');setOpen(true);}return;
    }
    remember();setGroup('selected');setFilters(v=>({...v,unrestricted:true}));
    const detail=e.symbol&&native?.nodes.find(n=>n.qualified_name===e.symbol);
    const file=e.file||(detail&&detail.file_path)||(e.action!=='uncheck'?(e.files[0]||e.tests[0]):undefined);
    const targets=e.action==='check'?[...checked,...proposedTests,...e.files,...e.tests]:
      e.action==='uncheck'?[...checked,...proposedTests].filter(f=>!e.files.includes(f)&&!e.tests.includes(f)):[...e.files,...e.tests];
    if(file)targets.push(file);if(e.relatedFile)targets.push(e.relatedFile);
    setExtra(new Set(targets));
    const entities=changed(selected,e.entities,e.action==='focus'?'replace':e.action);
    setSelected(entities);setFilterEntities(!!entities.size);
    setMode(targets.length?'Investigation':'All');
    if(entities.size){setCurated(true);setShowEntities(true);}
    if(!targets.length&&entities.size){setNodeId(null);focus('fit');}
    setAnchors(file?[fileNodeId(file)]:e.entities.map(entityNodeId));
    if(file){
      const id=fileNodeId(file);
      if(!preserveView)setNodeId(id);setLinkId(null);setSymbol(detail?detail.id:null);
      focus('focus',id);
    }
    if(detail||e.relationship||e.symbol){
      setStructure(true);setDetailScope('Visible files');
      if(detail)setTypes(prev=>new Set([...prev,detail.label]));
      if(e.relationship)setRelationTypes(prev=>new Set([...prev,e.relationship!]));
    }
    if(manual){setTab('Context');setOpen(true);}
  }
  useEffect(()=>{
    if(!native||!follow||!lastFocus?.symbol)return;
    const match=native.nodes.find(n=>n.qualified_name===lastFocus.symbol);
    if(match&&match.file_path===lastFocus.file){
      setSymbol(match.id);setTypes(prev=>new Set([...prev,match.label]));
    }
  },[native,lastFocus]);
  const selectionTarget=node?{kind:node.kind,id:node.id,name:node.name,file:node.file||null,entities:node.entities||[]}
    :link?{kind:'relationship',id:link.id,label:link.label,predicate:link.predicate,source:projection?.byId.get(link.source)?.name||link.source,target:projection?.byId.get(link.target)?.name||link.target}:null;
  const selectionSource=sessionId?{id:sessionId,label:sessionTitle||'CodeForest',kind:sessionTitle==='Builder'?'builder':'agent'}:null;
  const signals=useSignals(root,graph,receive,{
    tab,plan,baseline,...selectionContext,activeFile,follow,selectionTarget,
    ...(selectionHydrated?{scope:{selected:[...selected],filterEntities,hiddenExtensions:[...hideExtensions],types:[...types],relations:[...relationTypes]}}:{}),
    ...(selectionSource?{source:selectionSource}:{}),
  },(paths,entries)=>{
    const changed=new Set(paths);
    const known=new Set(inventory?.inventory.map(file=>file.file));
    const added=entries.filter(entry=>!known.has(entry.file));
    if(added.length)setExtra(old=>new Set([...old,...added.map(entry=>entry.file)]));
    setInventory(old=>old&&{...old,inventory:[...old.inventory.filter(entry=>!changed.has(entry.file)),...entries]});
  },hostRevision,applySharedScope);
  useEffect(()=>{
    if(!root||!signals.connected||!liveWork?.available)return;
    const source={id:sessionId||'view:'+signals.view,label:sessionTitle||'CodeForest',
      kind:sessionTitle==='Builder'?'builder':'agent'};
    const timer=window.setTimeout(()=>{
      void fetch(apiUrl('/api/codeforest/activity/publish'),{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({repo:root,source,work:liveWork})}).catch(()=>{});
    },120);
    return ()=>window.clearTimeout(timer);
  },[root,signals.connected,signals.view,sessionId,sessionTitle,liveWork]);
  const scopeCaptureGuard=useRef('');
  function captureScope(){
    if(!root)return;
    const capturedAt=Date.now();
    const scope=normalizeGoalSelection(selectionContext);
    const head=signals.git?.head||'HEAD';
    setPlan({...scope,startCommit:head,preexisting:signals.git?.entries?.map(entry=>entry.path)??null});
    setBaseline(head);
    try{localStorage.setItem(planSelectionKey(sessionId||'local',root),JSON.stringify({
      ...scope,capturedAt,repo:root,...(signals.git?.branch?{branch:signals.git.branch}:{}),head,
    }));}catch{/* scope capture remains available in this view */}
  }
  const workStarted=signals.observedActivity.size>0||signals.railEvents.length>0||signals.inspected.size>0||Object.keys(signals.states).length>0;
  useEffect(()=>{
    if(!workStarted||!root||reviewPlan)return;
    const key=(sessionId||'local')+':'+root;
    if(scopeCaptureGuard.current===key)return;
    scopeCaptureGuard.current=key;
    captureScope();
  },[workStarted,reviewPlan,root,sessionId]);
  const railEdited=useMemo(()=>new Set(signals.railEvents.flatMap(event=>event.paths||[])),[signals.railEvents]);
  const latestRail=signals.railEvents[0];
  useEffect(()=>{
    if(!latestRail||latestRail.phase==='error'||!latestRail.paths.length)return;
    setExtra(old=>{const next=new Set(old);let changed=false;for(const file of latestRail.paths)if(!next.has(file)){next.add(file);changed=true;}return changed?next:old;});
    setRemaining(true);setCurated(true);setShowEntities(true);
    if(mode!=='All'&&mode!=='Investigation')setMode('All');
  },[latestRail?.id,latestRail?.phase]);
  const connection=useCoder(signals.view,!host&&signals.connected&&!window.__CODEFOREST_API_BASE__&&tab==='Project');
  const reviewAssignment=useReviewAssignment(root,tab==='Review'&&!nodeId&&!linkId&&!structuralEdge);
  const frozenReview=reviewAssignment&&reviewAssignment.goal?.phase==='complete'&&
    (!nativeGoal||(nativeGoal.goal.id===reviewAssignment.goal.id&&nativeGoal.goal.revision===reviewAssignment.goal.revision))
    ?reviewAssignment:null;
  const frozenReviewKey=frozenReview?`${frozenReview.id}:${frozenReview.goal?.revision||''}`:'';
  useEffect(()=>{
    if(!frozenReviewKey){appliedFrozenBaseline.current='';return;}
    const baselineHead=frozenReview?.baseline?.head;
    if(!frozenReviewKey||!baselineHead)return;
    if(manualBaseline.current==='pending'){
      manualBaseline.current=frozenReviewKey;appliedFrozenBaseline.current=frozenReviewKey;return;
    }
    if(manualBaseline.current===frozenReviewKey||appliedFrozenBaseline.current===frozenReviewKey)return;
    appliedFrozenBaseline.current=frozenReviewKey;
    setBaseline(baselineHead);
  },[frozenReviewKey,frozenReview?.baseline?.head]);
  function selectBaseline(value:string){
    manualBaseline.current=frozenReviewKey||'pending';
    setBaseline(value);
  }
  function resetSelection(){
    setSelected(new Set(inventory?.summaries.map(entity=>entity.name)||[]));
    setFilterEntities(false);setHideExtensions(new Set());
    setTypes(new Set(native?.nodes.map(node=>node.label).filter(label=>label!=='File')||[]));
    setRelationTypes(new Set(native?.edges.map(edge=>edge.type)||[]));
  }
  const recordedStates=useMemo(()=>recordedTestStatuses(frozenReview?.verification),[frozenReview?.verification]);
  const reviewStates=useMemo(()=>({...recordedStates,...signals.states}),[recordedStates,signals.states]);
  useEffect(()=>{
    if(reviewPlan?.startCommit&&!frozenReviewKey&&manualBaseline.current!=='pending')setBaseline(reviewPlan.startCommit);
  },[reviewPlan?.startCommit,frozenReviewKey]);
  const hostWork=useMemo(()=>combineWork(liveWork,signals.activity),[liveWork,signals.activity]);
  const observedRequest=(hostWork?.messages||[]).find(message=>message.kind==='user');
  const originalRequestText=nativeGoal?.goal.objective||observedRequest?.text||'';
  function workFile(value:string){
    const prefix=(root||'').replaceAll('\\','/')+'/';
    const path=value.replaceAll('\\','/');
    const file=(path.toLowerCase().startsWith(prefix.toLowerCase())?path.slice(prefix.length):path).replace(/^\.\//,'');
    return projection?.byId.has(fileNodeId(file))?file:null;
  }
  const rawObserved=observedReview(hostWork,signals.inspected);
  const safeObserved=observedReview(signals.activity,[]);
  const observed={reads:[...new Set([...rawObserved.reads.flatMap(file=>{const value=workFile(file);return value?[value]:[];}),...safeObserved.reads])],
    edits:[...new Set([...rawObserved.edits.flatMap(file=>{const value=workFile(file);return value?[value]:[];}),...safeObserved.edits])]};
  const activeWork=useMemo(()=>{
    if(!hostWork?.available||!root)return [];
    const now=Date.now();
    return hostWork.commands.flatMap(entry=>{
      if(entry.state!=='running'&&(!entry.endedAt||now-entry.endedAt>5000))return [];
      const files=entry.files?.flatMap(value=>{const file=workFile(value);return file?[file]:[];})||[];
      return files.length?[{...entry,files}]:[];
    });
  },[hostWork,projection,root]);
  const [workClock,setWorkClock]=useState(0);
  useEffect(()=>{
    const next=Math.min(...activeWork.flatMap(entry=>entry.endedAt&&entry.endedAt+5000>workClock?[entry.endedAt+5000]:[]));
    if(!Number.isFinite(next))return;
    const timer=window.setTimeout(()=>setWorkClock(next),Math.max(0,next-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[activeWork,workClock]);
  const currentWork=activeWork.filter(entry=>entry.state==='running'||(entry.endedAt??0)+5000>workClock);
  const activity=new Map<string,number>();
  for(const entry of [...currentWork].reverse()){
    for(const file of entry.files){
      const id=fileNodeId(file);
      if(!activity.has(id)&&activity.size<8)activity.set(id,entry.state==='running'?Infinity:entry.endedAt!+5000);
    }
  }
  for(const [file,until] of signals.observedActivity){
    const id=fileNodeId(file);
    if(activity.size<8&&until>Date.now()&&projection?.byId.has(id))activity.set(id,Math.max(activity.get(id)||0,until));
  }
  const activityEdits=new Set(currentWork.filter(entry=>entry.fileEffect==='edit'&&entry.state==='running').flatMap(entry=>entry.files));
  const activityReads=new Set(currentWork.filter(entry=>entry.fileEffect==='read'&&entry.state==='running').flatMap(entry=>entry.files));
  const activityWritten=new Set(currentWork.filter(entry=>entry.fileEffect==='edit'&&entry.state==='complete').flatMap(entry=>entry.files));
  const newFiles=useMemo(()=>new Set((signals.git?.entries||[]).filter(entry=>entry.untracked&&!entry.deleted).map(entry=>entry.path)),[signals.git]);
  const comparison=useComparison(signals.git,baseline);
  const result=useMemo(()=>compareFiles(reviewPlan,comparison.status?.entries||[]),[reviewPlan,comparison.status]);
  useEffect(()=>{
    if(!comparison.status)return;
    const missing=comparison.status.entries.filter(e=>e.deleted||!inventory?.inventory.some(n=>n.file===e.path));
    setRemoved(old=>old.length===missing.length&&old.every((e,j)=>e.path===missing[j].path)?old:missing);
  },[comparison.status,inventory]);
  useEffect(()=>{
    if(!root||signals.inventoryRevision===0)return;
    let current=true;
    const timer=window.setTimeout(()=>{
      const refresh=signals.connected?'':'?refresh=1';
      void apiGet<Inventory>('/api/codeforest/graph'+refresh).then(data=>{
        if(current&&data.repo===root){setInventory(data);}
      }).catch(e=>{if(current)setProblem(e.message);});
    },35);
    return ()=>{current=false;clearTimeout(timer);};
  },[root,signals.inventoryRevision]);
  const edits=useMemo(()=>new Set(result.changed),[result]);
  const outOfScope=useMemo(()=>[...result.unexpected],[result]);
  const tabLens=useMemo(()=>{
    if(!graph||nodeId||linkId||structuralEdge)return null;
    const files=new Set<string>();
    if(tab==='CLI'){
      for(const entry of activeWork)for(const file of entry.files)files.add(file);
      for(const file of signals.observedActivity.keys())files.add(file);
      for(const file of signals.fresh)files.add(file);
      for(const file of edits)files.add(file);
      if(files.size)for(const link of graph.links){
        const a=link.source.startsWith('file:')?link.source.slice(5):'',b=link.target.startsWith('file:')?link.target.slice(5):'';
        if(files.has(a))files.add(b);if(files.has(b))files.add(a);
      }
      return files.size?files:null;
    }
    if(tab==='Review'){
      for(const file of result.changed)files.add(file);
      for(const file of result.unexpected)files.add(file);
      for(const file of result.planned)files.add(file);
      for(const file of Object.keys(signals.states))files.add(file);
      return files;
    }
    return null;
  },[graph,tab,nodeId,linkId,structuralEdge,activeWork,signals.observedActivity,signals.fresh,edits,result,signals.states]);
  const verification=useMemo(()=>graph?buildVerificationProjection(graph,signals.states,signals.items):null,[graph,signals.states,signals.items]);
  const eligible=useMemo(()=>{
    if (!graph)return {nodes:[],links:[]};
    const nodes=graph.nodes.filter(n=>{
      if(tabLens&&!(tab==='CLI'&&n.kind==='entity')&&(!n.file||!tabLens.has(n.file)))return false;
      if(n.kind==='entity'){
        if(!showEntities||hideTypes.has('Wiki'))return false;
        if(!n.file)return curated&&(!filterEntities||selected.has(n.name))&&(mode==='All'||mode==='Investigation'&&selected.has(n.name));
        if(mode==='All'&&!extra.has(n.file)&&(!curated||filterEntities&&!selected.has(n.name)))return false;
      }
      const file=n.file!;
      if(n.kind!=='entity'&&hideExtensions.has(fileExtension(file)))return false;
      if(mode==='All'&&n.kind!=='entity'&&!extra.has(file)){
        if(n.curated?!curated:!remaining)return false;
        if(filterEntities&&!n.entities?.some(e=>selected.has(e)))return false;
      }
      if(hideTypes.has(n.fileType!))return false;
      if(n.file&&railEdited.has(n.file))return true;
      if(mode==='Investigation')return extra.has(file);
      if(mode==='Checked')return checked.has(file);
      if(mode==='Changed')return edits.has(file);
      if(mode==='Unchecked changes')return edits.has(file)&&!checked.has(file);
      if(mode==='Unchanged')return checked.has(file)&&!edits.has(file);
      if(mode==='Failed')return verification?.statuses[n.id]==='failed';
      return true;
    });
    const ids=new Set(nodes.map(n=>n.id));
    const links=showEdges?graph.links.filter(l=>ids.has(l.source)&&ids.has(l.target)&&!hideLinks.has(l.category||'')):[];
    const used=new Set(links.flatMap(l=>[l.source,l.target]));
    return {nodes:mode==='All'?nodes:nodes.filter(n=>n.file||used.has(n.id)),links};
  },[graph,tab,tabLens,curated,remaining,filterEntities,selected,extra,hideTypes,hideExtensions,showEdges,showEntities,hideLinks,mode,railEdited,
      mode==='Checked'||mode==='Unchanged'||mode==='Unchecked changes'?checked:null,
      ['Changed','Unchecked changes','Unchanged'].includes(mode)?edits:null,mode==='Failed'?verification:null]);
  const failures=useMemo(()=>new Set(Object.keys(signals.states).filter(f=>signals.states[f]==='failed')),[signals.states]);
  const impact=filters.mode==='impact';
  const anchorIds=useMemo(()=>{
    const ids=new Set<string>();
    const selectedIds=new Set(group==='checked'?[...checked].map(fileNodeId):group==='modified'?[...edits].map(fileNodeId):
      group==='failures'?[...failures].map(fileNodeId):anchors.length?anchors:nodeId?[nodeId]:[]);
    const names=new Set([...selectedIds].map(id=>projection?.byId.get(id)).filter(n=>n?.kind==='entity').map(n=>n!.name));
    if(!selectedIds.size&&filterEntities&&group==='selected')for(const name of selected)names.add(name);
    for(const n of eligible.nodes){
      if(selectedIds.has(n.id)||n.kind==='entity'&&names.has(n.name)||n.kind==='file'&&n.entities?.some(name=>names.has(name)))ids.add(n.id);
    }
    return ids;
  },[eligible,projection,group,anchors,group==='modified'?edits:null,group==='checked'?checked:null,group==='failures'?failures:null,
      anchors.length?null:nodeId,selected,filterEntities]);
  const paths=useMemo(()=>pathways(eligible,filters.direction,filters.architecture||filters.mode==='strength',
    filters.documents||filters.mode==='strength',relationTypes,impact),
    [eligible,filters.direction,filters.architecture,filters.documents,filters.mode,relationTypes]);
  const walk=useMemo(()=>distances(paths,anchorIds),[paths,anchorIds]);
  const range=useMemo(()=>neighborhood(paths,walk,filters),[paths,walk,filters]);
  const visible=useMemo(()=>range?.isolate?{
    nodes:eligible.nodes.filter(n=>range.nodes.has(n.id)||n.id===nodeId),
    links:eligible.links.filter(e=>range.links.has(e.id))
  }:eligible,[eligible,range?.isolate?range:null,nodeId]);
  const affectedTests=useMemo(()=>{
    const direct=new Set<string>(),suggested=new Set<string>();
    if(range?.impact){
      for(const id of range.tests){const f=paths.byId.get(id)?.file;if(f)direct.add(f);}
      for(const test of projection?.bundle.tests||[])if(!direct.has(test.file)&&test.entities?.some(e=>range.entities.has(e)))suggested.add(test.file);
    }
    return {direct:[...direct],suggested:[...suggested]};
  },[range,projection,paths]);
  function selectAffected(){
    setTests(Object.fromEntries(affectedTests.direct.map(f=>[f,true])));
  }
  useEffect(()=>{
    if(checkImpact&&native&&range?.impact){selectAffected();setCheckImpact(false);}
  },[checkImpact,native,range]);
  const historyFailures=useRef(new Set<string>());
  useEffect(()=>{
    const fresh=[...failures].find(f=>!historyFailures.current.has(f));
    historyFailures.current=failures;
    if(editing||!fresh||!autoFailure||!follow||!projection)return;
    const id=fileNodeId(fresh);remember();setMode('All');setExtra(old=>new Set([...old,fresh]));
    setGroup('failures');setAnchors([id]);setNodeId(id);setLinkId(null);setTab('Context');setOpen(true);
    setFilters(v=>({...v,mode:'impact',impact:[0,1],unrestricted:false}));focus('focus',id);
  },[failures]);
  const path=useMemo(()=>nodeId&&range?.impact?pathTo(range.impact,nodeId):[],[nodeId,range]);
  const stats=useMemo(()=>{
    if(!range)return null;
    const files=[...range.nodes].map(id=>paths.byId.get(id)?.file).filter((f):f is string=>!!f);
    return {files,links:range.links.size,entities:[...range.entities],tests:affectedTests.direct,possibleTests:affectedTests.suggested,
      path:path.map(s=>({from:paths.byId.get(s.from)?.file,to:paths.byId.get(s.to)?.file,via:s.via}))};
  },[range,paths,path,affectedTests]);
  useEffect(()=>{
    if(!root||!signals.connected)return;
    const timer=window.setTimeout(()=>void fetch(apiUrl('/api/codeforest/selection'),{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({view:signals.view,navigation:{...filters,unrestricted:!range,group,ready:!!native,max:walk.max,
        anchors:[...anchorIds].map(id=>paths.byId.get(id)?.file||id),...stats}})}).catch(()=>{}),130);
    return ()=>clearTimeout(timer);
  },[root,signals.connected,filters,stats,anchorIds,group,native,walk]);
  const review=useMemo(()=>inventory?.inventory.filter(e=>!!e.header&&(scanScope==='all'||(scanScope==='selected'?checked:edits).has(e.file)))||[],[inventory,edits,checked,scanScope]);
  const missing=useMemo(()=>inventory?.inventory.filter(e=>e.header==='missing'||e.header==='malformed')||[],[inventory]);
  const visibleFiles=useMemo(()=>new Set(visible.nodes.flatMap(n=>n.file?[n.file]:[])),[visible]);
  const fileCount=visibleFiles.size;
  const lastFollowedWork=useRef('');
  const target=currentWork.at(-1);
  const targetFile=target?.files.find(file=>visibleFiles.has(file));
  useEffect(()=>{
    if(!follow||editing||freeze||!target||!targetFile||lastFollowedWork.current===target.id)return;
    lastFollowedWork.current=target.id;
    setCamera({kind:'focus',id:++seq.current,file:fileNodeId(targetFile)});
  },[follow,editing,freeze,target,targetFile]);
  const expanded=useMemo(()=>{
    const files=new Set<string>();
    if(structure&&projection)for(const file of visibleFiles){
      if(detailScope==='Visible files' || detailScope==='Checked files'&&checked.has(file)
        || detailScope==='Selected file'&&file===activeFile
        || detailScope==='Entity'&&projection.byId.get(fileNodeId(file))?.entities?.some(e=>selected.has(e)))files.add(file);
    }
    return files;
  },[structure,projection,visibleFiles,detailScope,checked,activeFile,selected]);
  const lens=useMemo(()=>projection&&expanded.size?lensDetails(projection,expanded,types,showEdges?relationTypes:empty,density,symbol??undefined):
    {details:[],edges:[],available:0},[projection,expanded,types,relationTypes,density,symbol,showEdges]);
  const detail=symbol===null?undefined:projection?.byNative.get(symbol);
  function selectDetail(d:Detail){
    remember();read('');if(!impact)setAnchors([fileNodeId(d.file)]);
    setNodeId(fileNodeId(d.file));setLinkId(null);setSymbol(d.id);setDefinition(null);setTab('Context');setOpen(true);
    setStructuralEdge('');focus('focus',fileNodeId(d.file));
  }
  function pickLink(id:string){
    if(editing)edit('');
    remember();read('');setStructuralEdge('');
    if(id.startsWith('native:')){
      const [,a,t,b]=id.split(':');const n=projection?.byNative.get(Number(a)),m=projection?.byNative.get(Number(b));
      setNodeId(null);setLinkId(null);setSymbol(null);setStructuralEdge((n?.qualified_name||n?.name)+' → '+t+' → '+(m?.qualified_name||m?.name));
      setTab('Context');
    }else{setNodeId(null);setLinkId(id);setTab('Context');}
    setOpen(true);
  }
  const openDocument=(file:string,line?:number,end?:number)=>{
    reveal(file);
    read(file);setFileView('source');setTab('Context');setDefinition(line?{file,line,end}:null);
  };
  const editorContext:Context|null=projection&&root?{
    root,view:signals.view,projection,buffers,open:openDocument,
    dirty:()=>{
      const next=[...buffers.keys()].filter(f=>buffers.get(f)?.dirty);
      setDrafts(old=>old.join('\n')===next.join('\n')?old:next);
    },
    refreshed:newFile=>{
      void apiGet<Inventory>('/api/codeforest/graph').then(data=>{
        if(data.repo!==root)return;
        setInventory(data);
        if(newFile){
          const id=fileNodeId(newFile);setMode('All');setExtra(v=>new Set([...v,newFile]));
        setShowEntities(true);setNodeId(id);setLinkId(null);setSymbol(null);read(newFile);setTab('Context');beginEdit(newFile);focus('focus',id);
        }
      }).catch(e=>setProblem(e.message));
    }
  }:null;
  const goalScope=new Set<string>(reviewPlan?[...reviewPlan.files,...reviewPlan.tests]:[]);
  const aiOwnsEditing=!!editing&&nativeGoal?.goal.phase==='active'&&goalScope.has(editing);
  const currentStatus=node&&verification?.statuses[node.id];
  const activeEvidence=node&&verification?.evidence[node.id]||[];
  const noData=problem||(!inventory?'Reading repository…':'');
  const checkedFile=(f:string)=>setChecked(s=>toggle(s,f));
  const viewGit=signals.git;
  const activeGitEntry=activeFile?viewGit?.entries.find(entry=>entry.path===activeFile||entry.from===activeFile):undefined;
  const activeGitLabel=!viewGit?'Git status loading…':!activeGitEntry?'Clean':activeGitEntry.deleted?'Deleted':activeGitEntry.untracked?'Untracked':
    activeGitEntry.from?'Renamed':activeGitEntry.staged?'Staged':'Modified';
  function highlight(files:string[],impactMode=false,inspect=true){
    if(!files.length)return;
    remember();setFollow(false);setMode('All');setExtra(new Set(files));
    setRemaining(true);setCurated(true);setFilterEntities(false);setShowEntities(true);setHideTypes(new Set());
    setNodeId(inspect&&files.length===1?fileNodeId(files[0]):null);setLinkId(null);setSymbol(null);
    setGroup('files');setAnchors(files.map(fileNodeId));
    setFilters({...initialFilters,mode:impactMode?'impact':'depth',depth:[0,0],impact:[0,1],unrestricted:false});
    focus('fit');
  }
  const categories=useMemo(()=>[...new Set(graph?.links.map(l=>l.category||'')||[])],[graph]);
  function clearSelection(){
    if(editing)edit('');
    setFileView('node');
    read('');setDefinition(null);setNodeId(null);setLinkId(null);setSymbol(null);setStructuralEdge('');
  }
  const updateTab=(t:Tab)=>{if(t==='Context'&&tab==='Context'&&!editing)clearSelection();setTab(t);setOpen(true);};
  function travel(back:boolean,escape=false){
    const stack=back?trail:ahead;
    let index=stack.length-1;
    if(escape)while(index>0&&stack[index].nodeId===nodeId)index--;
    const previous=stack[index];if(!previous)return;
    const current=snapshot();
    (back?setTrail:setAhead)(stack.slice(0,index));
    (back?setAhead:setTrail)(v=>[...v,current]);
    setFollow(false);setNodeId(previous.nodeId);setLinkId(previous.linkId);setSymbol(previous.symbol);
    setOpen(previous.open);setTab(previous.tab);setFilters(previous.filters);setGroup(previous.group);setAnchors(previous.anchors);
    setMode(previous.mode);setExtra(previous.extra);setSelected(previous.selected);setFilterEntities(previous.filterEntities);
    setStructure(previous.structure);setDetailScope(previous.detailScope);setCurated(previous.curated);setRemaining(previous.remaining);
    if(previous.pose)setCamera({id:++seq.current,kind:'restore',frame:previous.pose});
  }
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{
      if(open||editing||(event.target instanceof Element&&event.target.closest('.cf-editor,.cf-wiki'))||event.key!=='Escape'||!trail.length||event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)return;
      event.preventDefault();event.stopImmediatePropagation();travel(true,true);
    };
    window.addEventListener('keydown',escape,true);return ()=>window.removeEventListener('keydown',escape,true);
  });
  function adjust(patch:Partial<Filters>){
    if(patch.unrestricted===false&&!anchorIds.size&&(patch.mode||filters.mode)!=='strength'){
      const id=centerFile.current||eligible.nodes.find(n=>n.kind==='file')?.id;
      if(id){setGroup('selected');setAnchors([id]);}
    }
    if(mode==='Investigation'&&patch.unrestricted!==true)setMode('All');
    if(patch.mode==='impact'&&filters.mode!=='impact'&&nodeId&&group==='selected')setAnchors([nodeId]);
    setFilters(prev=>({...prev,...patch}));
  }
  function startImpact(id:string){
    remember();setGroup('selected');setAnchors([id]);setMode('All');
    adjust({mode:'impact',unrestricted:false,impact:[0,2]});focus('focus',id);
  }
  function navigate(kind:CameraAction['kind']){
    remember();setFollow(false);focus(kind,kind==='focus'?nodeId||undefined:undefined);
  }
  function anchorSource(next:AnchorGroup){
    setMode('All');setGroup(next);if(next==='modified'||next==='failures'||next==='checked'){setRemaining(true);setCurated(true);setFilterEntities(false);}if(next==='selected')setAnchors(nodeId?[nodeId]:[]);
    adjust({unrestricted:false});
  }
  const presenting=lastFocus?.action==='propose'&&mode==='Investigation';
  const inspected=!!(node||link||structuralEdge);
  const markdown=(file:string)=>/\.(mdx?|markdown|wiki)$/i.test(file);
  const readerFile=activeFile&&fileView==='source'&&activeFile===reading?reading:'';
  const contextLabel='Scope';
  const projectTabs:Array<{id:Tab;label:string}>=[
    {id:'Context',label:contextLabel},{id:'CLI',label:'Activity'},{id:'Review',label:'Review'},{id:'Project',label:'Settings'},
  ];
  const panel=<>
    {!inspected&&<div role="tablist" className="cf-tabs" aria-label="Inspector">
      {projectTabs.map(({id,label},i)=><button key={id} id={'cf-tab-'+id} role="tab" aria-selected={tab===id} aria-controls="cf-panel"
        tabIndex={tab===id?0:-1} onClick={()=>updateTab(id)} onKeyDown={e=>{
          const step=['ArrowRight','ArrowDown'].includes(e.key)?1:['ArrowLeft','ArrowUp'].includes(e.key)?-1:0;
          if(!step&&e.key!=='Home'&&e.key!=='End')return;
          e.preventDefault();e.stopPropagation();
          const next=e.key==='Home'?0:e.key==='End'?projectTabs.length-1:(i+step+projectTabs.length)%projectTabs.length;
          updateTab(projectTabs[next].id);e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
        }}>{label}</button>)}
    </div>}
    {drafts.length>0&&<div className="cf-drafts">{drafts.map(f=><button key={f} title={'Unsaved · '+f} onClick={()=>{beginEdit(f);}}>● {f.split('/').at(-1)}</button>)}</div>}
    <div key={inspected?'file:'+(nodeId||linkId||structuralEdge)+readerFile:tab} id="cf-panel" role={inspected?undefined:'tabpanel'} aria-labelledby={inspected?undefined:'cf-tab-'+tab}>
    {!projection&&tab!=='Project'&&<small>{problem||'Reading repository…'}</small>}
      {!inspected&&tab==='CLI'&&<CliView live={hostWork} goal={nativeGoal?.goal||null} goalDetail={nativeGoal?<NativeGoal goal={nativeGoal} todos={nativeTodos} sessionId={sessionId} root={root} branch={signals.git?.branch} head={signals.git?.head} hasPlan={!!plan}
        selection={selectionContext} changedFiles={[...edits]}
        inspectedFiles={[...signals.inspected]} verification={Object.values(signals.states).reduce<Record<string,number>>((counts,status)=>{counts[status]=(counts[status]||0)+1;return counts;}, {})}
        onOpen={openDocument}/>:null} fileAction={value=>{
        const file=workFile(value);return file?()=>openNode(fileNodeId(file)):undefined;
      }}/>}
    {projection&&inventory&&<>
      {tab==='Context'&&!inspected&&lastFocus?.action==='propose'&&<section aria-label="Proposed changes">
        <div className="cf-line"><strong>Proposed changes</strong><button className="dg-inline-button" onClick={()=>receive(lastFocus,true)}>Show</button></div>
        <div className="cf-counts">{checked.size} files · {proposedTests.length} tests</div>
        {lastFocus.entities.map(name=>{
          const members=lastFocus.files.filter(f=>projection.byId.get(fileNodeId(f))?.entities?.includes(name));
          const chosen=members.filter(f=>checked.has(f));
          return <div key={name} className="cf-file">
            <input type="checkbox" aria-label={'Propose '+name} disabled={!members.length} checked={!!members.length&&members.length===chosen.length}
              ref={input=>{if(input)input.indeterminate=!!chosen.length&&chosen.length!==members.length;}}
              onChange={e=>{const add=e.target.checked;setChecked(prev=>changed(prev,members,add?'check':'uncheck'));}}/>
            <button title={'Open '+name+' Wiki'} className="dg-inline-button" onClick={()=>choose(entityNodeId(name))}>{name}</button>
            <small>{chosen.length}/{members.length}</small></div>;
        })}
      </section>}
      {tab==='Review'&&reviewMode==='tests'&&!inspected&&impact&&<button className="dg-inline-button" onClick={()=>setTab('Context')}>Adjust impact range</button>}
      {!inspected&&range?.impact&&(tab==='Context'||tab==='Review')&&<details><summary>Impact paths</summary><ImpactPanel range={range} byId={paths.byId} states={verification?.statuses||{}} path={path}
        failures={failures} select={id=>choose(id)} depth={d=>adjust({impact:[d,d]})} bounds={filters.impact}
        onTests={()=>{setTab('Review');setReviewMode('tests');}}/></details>}

      {inspected&&<section className="cf-object" style={{'--object-color':node?nodeColor(node,appearance.colors,colorBy):appearance.colors.entity} as React.CSSProperties}>
        <div className="cf-line">
          <button className="dg-inline-button" onClick={()=>editing===activeFile?finishEditing():clearSelection()}>‹ {editing===activeFile?'Close code':'Back to '+contextLabel}</button>
        </div>
        {activeFile&&!editing&&<div className="cf-file-tabs" role="tablist" aria-label="File inspector">
          <button type="button" role="tab" id="cf-file-tab-node" aria-controls="cf-panel" aria-selected={fileView==='node'}
            tabIndex={fileView==='node'?0:-1} onClick={()=>setFileView('node')}>Node</button>
          <button type="button" role="tab" id="cf-file-tab-source" aria-controls="cf-panel" aria-selected={fileView==='source'}
            tabIndex={fileView==='source'?0:-1} onClick={()=>{setFileView('source');if(!reading)read(activeFile);}}>Source</button>
        </div>}
        {editing&&editorContext&&editing===activeFile
          ? <RepositoryEditor key={'source:'+editing} ctx={{...editorContext,open:(file,line,end)=>{
              if(buffers.get(editing)?.dirty){window.alert('Save the current draft before opening another file.');return;}
              setDefinition(line?{file,line,end}:null);edit(file);
            }}} file={editing}
            line={definition?.file===editing?definition.line:detail?.start_line} end={definition?.file===editing?definition.end:detail?.end_line}
            treeRevision={signals.treeRevision}
            readOnly={aiOwnsEditing}
            wide={wide}
            preview={markdown(editing)?text=><Markdown file={editing} text={text} ctx={{...editorContext,open:file=>{
              if(!buffers.get(editing)?.dirty)edit(file);else window.alert('Save the current draft before following a link.');
            }}}/>:undefined}
            onReturn={finishEditing}/>
          : readerFile&&editorContext?(markdown(readerFile)?
              <Wiki ctx={editorContext} file={readerFile} inventory={inventory} checked={checked} selected={selected} edit={host?undefined:beginEdit}/>:
              host&&!host.editorOrigin?<SourceReader ctx={editorContext} file={readerFile} line={definition?.line??detail?.start_line}/>:
              <RepositoryEditor key={'source:'+readerFile} ctx={{...editorContext,open:(file,line,end)=>{
                setDefinition(line?{file,line,end}:null);read(file);
              }}} file={readerFile}
                line={definition?.file===readerFile?definition.line:detail?.start_line}
                end={definition?.file===readerFile?definition.end:detail?.end_line}
                treeRevision={signals.treeRevision} readOnly wide={wide} onEdit={host?undefined:()=>beginEdit(readerFile)} onReturn={()=>setFileView('node')}/>)
          : <>
            {structuralEdge&&<div className="cf-path">{structuralEdge}</div>}
            {activeFile ? <>
              <div className="cf-node-heading"><strong>{activeFileBasename}</strong><small>{activeFileExtension}{activeFileExtension?' · ':''}{node?.fileType||'Other'}</small></div>
              <div className="cf-file-address">{activeFile}</div>
              <p className="cf-node-counts"><b>CodeGraph nodes</b> {activeCodegraphNodes.size.toLocaleString()} <span>·</span> <b>CodeGraph edges</b> {activeCodegraphEdgeStats.total.toLocaleString()} <span>·</span> {node?.fileType||'Other'}</p>
              {node?.file&&graph&&<FileContext node={node} graph={graph} bundle={projection.bundle} rail={signals.railEvents}
                onSelectNode={id=>{const f=projection.byId.get(id)?.file;if(f)openNode(id);else choose(id);}}
                onSelectEntity={name=>{const entry=projection.byId.get(entityNodeId(name));if(entry)openNode(entry.id);else choose(entityNodeId(name));}}/>}
              <p className="cf-node-git"><b>Git</b> {activeGitLabel}</p>
              <details className="cf-node-detail">
                <summary>CodeGraph relationships · {activeCodeGraphLinks.length}</summary>
                {activeCodeGraphLinks.length?<ul>{activeCodeGraphLinks.slice(0,24).map(link=>{
                  const other=node&&link.source===node.id?link.target:link.source;
                  return <li key={link.id}><button type="button" className="dg-inline-button" onClick={()=>openNode(other)}>{link.label||link.predicate||link.kind}</button>
                    <small>{link.category||link.kind} · {projection.byId.get(other)?.name||other}</small></li>;
                })}</ul>:<small>No additional CodeGraph relationships.</small>}
                {activeCodeGraphLinks.length>24&&<small>{activeCodeGraphLinks.length-24} more in the graph</small>}
              </details>
              <details className="cf-node-detail">
                <summary>CodeGraph nodes · {activeCodegraphSymbols.length}</summary>
                {activeCodegraphSymbols.length?<ul>{activeCodegraphSymbols.slice(0,24).map(item=><li key={item.id}><small>{item.label}</small> <code>{item.name}</code></li>)}</ul>
                  :<small>No CodeGraph symbol nodes for this file in the loaded index.</small>}
                {activeCodegraphSymbols.length>24&&<small>{activeCodegraphSymbols.length-24} more CodeGraph nodes</small>}
              </details>
              {activeCodegraphEdgeStats.types.length>0&&<p className="cf-node-edges"><b>CodeGraph edges</b> {activeCodegraphEdgeStats.types.slice(0,8).map(([type,count],index)=>
                <span key={type}>{index>0?' · ':''}{type} {count.toLocaleString()}</span>)}</p>}
              <div className="cf-line">
                <label><input type="checkbox" checked={checked.has(activeFile)} onChange={()=>checkedFile(activeFile)}/> Checked</label>
                {node?.kind==='file'&&<button className="dg-inline-button" onClick={()=>startImpact(node.id)}>Impact</button>}
                {node&&<button className="dg-inline-button" onClick={()=>{remember();setFollow(false);focus('neighborhood',node.id);}}>Neighbors</button>}
              </div>
              {signals.coverage[activeFile]&&<small>{signals.coverage[activeFile]}</small>}
              {detail&&<strong className="cf-path">{detail.label} · {detail.name}</strong>}
              {native&&<select aria-label="File symbols" value={symbol??''} onChange={event=>{
                const n=projection.byNative.get(Number(event.target.value));if(n)selectDetail({file:activeFile,id:n.id,node:n});
              }}><option value="">Symbols in this file</option>{projection.byFile.get(activeFile)?.filter(n=>n.label!=='File').map(n=>
                <option key={n.id} value={n.id}>{n.name} · {n.label}</option>)}</select>}
              {indexError&&<small className="cf-amber">{indexError}</small>}
            </> : <>
              {detail&&<strong className="cf-path">{detail.label} · {detail.name}</strong>}
              {(node||link)&&<Inspector key={node?.id||link?.id} indexPending={!native&&busy} node={node} link={link} graph={graph} bundle={projection.bundle} gitStatus={viewGit}
                verification={currentStatus&&currentStatus!=='untested'?{status:currentStatus,tests:activeEvidence}:null}
                onSelectNode={id=>{const f=projection.byId.get(id)?.file;if(f)reveal(f);else choose(id);}}
                onSelectEntity={name=>{const entry=projection.byId.get(entityNodeId(name));if(entry?.file)reveal(entry.file);else choose(entityNodeId(name));}}/>}
            </>}
          </>}
      </section>}
      {tab==='Context'&&!inspected&&<section className="cf-graph-dock" aria-label="Graph controls"><GraphPanel projection={projection} visible={visibleFiles} summaries={inventory.summaries}
        summary={<div className="cf-context-counts">
          <strong>{fileCount.toLocaleString()} files · {visible.links.length.toLocaleString()} relationships</strong>
          {range&&stats&&<small>{stats.files.length.toLocaleString()} in range · {stats.links.toLocaleString()} relationships{impact?' · '+stats.entities.length+' entities':''}</small>}
          {index?<small>Code Based Memory: {index.nodes.toLocaleString()} nodes · {index.edges.toLocaleString()} edges</small>:<small>Code Based Memory: unavailable</small>}
        </div>}
        checked={checked} toggleFile={checkedFile} show={reveal}
        curated={curated} remaining={remaining} onMembership={(c,r)=>{setCurated(c);setRemaining(r);setExtra(empty);setMode('All');}}
        selected={filterEntities?selected:new Set(inventory.summaries.map(e=>e.name))} entityFilter={filterEntities}
        onEntity={next=>{
          const active=next.size!==inventory.summaries.length;
          setAnchors([]);setGroup('selected');setNodeId(null);setLinkId(null);setSymbol(null);setFilterEntities(active);setSelected(next);setCurated(true);setShowEntities(true);setExtra(empty);setMode('All');
          if(next.size)focus('fit');
        }}
        hideExtensions={hideExtensions} toggleExtension={t=>setHideExtensions(v=>toggle(v,t))} resetSelection={resetSelection}
        architecture={filters.architecture} documents={filters.documents}
        toggleArchitecture={()=>adjust({architecture:!filters.architecture})} toggleDocuments={()=>adjust({documents:!filters.documents})}
        categories={categories} hidden={hideLinks} toggleCategory={t=>setHideLinks(v=>toggle(v,t))}
        showEdges={showEdges} toggleEdges={()=>setShowEdges(!showEdges)}
        showEntities={showEntities} toggleEntities={()=>setShowEntities(!showEntities)}
        mode={mode} setMode={next=>{setMode(next);if(next==='All')setExtra(empty);focus('fit');}}
        pan={pan} togglePan={()=>setPan(!pan)} freeze={freeze} toggleFreeze={()=>setFreeze(!freeze)}
        labels={presenting?proposalLabels:appearance.showLabels} toggleLabels={()=>presenting?setProposalLabels(!proposalLabels):change({showLabels:!appearance.showLabels})}
        colors={appearance.colors} choose={choose}
        range={<InspectorRange value={filters} update={adjust} maximum={walk.max}/>}
        types={types} setTypes={setTypes} relations={relationTypes} setRelations={setRelationTypes}
        lens={lens} structure={structure} setStructure={setStructure} density={density} setDensity={setDensity}
        detailScope={detailScope} setDetailScope={setDetailScope}
                onDetail={selectDetail} follow={follow} onFollow={setFollow}
        onReturn={lastFocus?()=>receive(lastFocus,true):undefined} ready={!!native} error={indexError} loading={loading} retry={()=>setRequest(r=>({revision:r.revision+1,full:false}))}/>
      <>
        <div className="cf-edit-tools">
        <button disabled={!trail.length} aria-label="Previous view" onClick={()=>travel(true)}>←</button>
        <button disabled={!ahead.length} aria-label="Next view" onClick={()=>travel(false)}>→</button>
        <button disabled={!nodeId} onClick={()=>navigate('focus')}>Focus</button>
        <button onClick={()=>navigate('close')}>Close-up</button>
        <button onClick={()=>navigate('front')}>Front</button>
        <button onClick={()=>navigate('perspective')}>Perspective</button>
      </div>

        <div className="cf-traversal">
        {filters.mode==='depth'&&<select aria-label="Relationship direction" value={filters.direction} onChange={e=>adjust({direction:e.target.value as Filters['direction'],unrestricted:false})}>
          <option value="both">Callers and dependencies</option><option value="incoming">Files that use this</option><option value="outgoing">Files this uses</option>
        </select>}
        <div className="cf-line"><label><input type="checkbox" checked={filters.isolate} onChange={()=>adjust({isolate:!filters.isolate,unrestricted:false})}/> Hide unrelated files</label></div>
        <div className="cf-line"><button className="dg-inline-button" onClick={()=>adjust({...initialFilters})}>Show everything</button>
          <button className="dg-inline-button" onClick={()=>adjust({[filters.mode]:initialFilters[filters.mode],unrestricted:false})}>Reset range</button></div>
      <div className="cf-line">
        <label>From <select aria-label="Relationship anchors" value={group} onChange={e=>anchorSource(e.target.value as AnchorGroup)}>
          <option value="selected">Selection</option><option value="checked">Checked files</option>
          <option value="modified">Modified files</option><option value="failures">Failed tests</option>
          {group==='files'&&<option value="files">Agent files</option>}
        </select></label>
        {impact&&<label><input type="checkbox" checked={filters.showTests} onChange={()=>adjust({showTests:!filters.showTests})}/> Tests</label>}
      </div>

        </div>
      </></section>}
      {!inspected&&tab==='Review'&&frozenReview&&<div className="cf-line cf-frozen-review" role="status" aria-label="Frozen review evidence">
        <strong>Frozen review</strong>
        <small>{frozenReview.baseline?.head?frozenReview.baseline.head.slice(0,8):'baseline missing'} → {frozenReview.final?.head?frozenReview.final.head.slice(0,8):'final missing'}</small>
        <small>{frozenReview.verification?.state==='recorded'
          ?frozenReview.verification.summary?`${frozenReview.verification.summary.passed} passed · ${frozenReview.verification.summary.failed} failed`
            :'tests recorded'
          :'No recorded test evidence'}</small>
      </div>}
      {!inspected&&tab==='Review'&&originalRequestText&&<details className="cf-review-request"><summary>{nativeGoal?'Original request':'Observed request'}</summary><p>{originalRequestText}</p></details>}
      {!inspected&&tab==='Review'&&<div className="dg-layer-filter cf-review-switch" role="group" aria-label="Review options">
        <button type="button" className={reviewMode==='changes'?'is-active':''} aria-pressed={reviewMode==='changes'} onClick={()=>setReviewMode('changes')}>Changes</button>
        <button type="button" className={reviewMode==='tests'?'is-active':''} aria-pressed={reviewMode==='tests'} onClick={()=>setReviewMode('tests')}>Tests</button>
      </div>}
      {!inspected&&tab==='Review'&&reviewMode==='tests'&&<>
        <TestsPanel showSelected={()=>{highlight(selectionContext.tests);setTab('Context');}} bundle={projection.bundle} selected={selectionContext.entities} checked={tests} setChecked={setTests}
          statuses={reviewStates} recordedEvidence={frozenReview?.verification||null} running={signals.running} result={signals.lastRun} error={signals.error} run={host?undefined:()=>signals.run(proposedTests)}
          onOpenTest={file=>openDocument(file)} onShowGraph={()=>{highlight(failures.size?[...failures]:Object.keys(signals.states),!!failures.size);setTab('Context');}}/>
        <div className="cf-line"><label><input type="checkbox" checked={autoFailure} onChange={()=>setAutoFailure(!autoFailure)}/> Focus failures while following</label></div>
        {range?.impact&&<><button className="dg-inline-button" onClick={selectAffected}>Select affected tests · {affectedTests.direct.length}</button>
          {!!affectedTests.suggested.length&&<details><summary>Same Entity only · {affectedTests.suggested.length}</summary>
            <small>Additional candidates without a verified file association</small>
            {affectedTests.suggested.map(f=><label key={f} className="cf-file"><input type="checkbox" checked={!!tests[f]} onChange={()=>setTests(v=>({...v,[f]:!v[f]}))}/>{f}</label>)}</details>}</>}
        <div className="cf-line"><button className="dg-inline-button" onClick={()=>{const files=projection.bundle.tests.filter(t=>t.linkedFiles?.some(f=>checked.has(f)||f===activeFile)||t.entities?.some(e=>selectionContext.entities.includes(e)));setTests(Object.fromEntries(files.map(t=>[t.file,true])));}}>Select related tests</button></div>

      </>}
      {!inspected&&tab==='Review'&&reviewMode==='changes'&&<>
        <small>{observed.reads.length} reported reads · {observed.edits.length} reported edits</small>
        <details open><summary>Observed activity</summary>
          <small>Reported events may be incomplete. Before and after content is unavailable unless captured by the host.</small>
          <div>{savedOrdinaryScope&&!plan?'Scope captured after activity began':'Scope'}: {reviewPlan?.files.length?reviewPlan.files.join(', '):'Not recorded'}</div>
          <div>Investigated: {observed.reads.length?observed.reads.join(', '):'No reads reported'}</div>
          <div>Edits: {observed.edits.length?observed.edits.join(', '):'No edits reported'}</div>
        </details>
        {reviewPlan&&outOfScope.length>0&&<div className="cf-review-scope" role="status">
          <strong>{outOfScope.length} changed outside the recorded scope</strong>
          <small>Flagged for attention, never automatically rejected.</small>
          <div className="cf-line">{outOfScope.map(file=><button key={file} type="button" className="dg-inline-button cf-scope-file"
            aria-pressed={reviewFlags.has(file)} onClick={()=>toggleReviewFlag(file)}>
            {reviewFlags.has(file)?'Flagged':'Flag'} · {file.split('/').pop()}
          </button>)}</div>
        </div>}
        <details><summary>Git comparison (optional)</summary><ChangesPanel key={reviewId} plan={reviewPlan} baseline={baseline} setBaseline={selectBaseline} status={comparison.status}
          error={signals.gitError||comparison.error} retryGit={signals.retryGit} result={result} projection={projection} inventory={inventory}
          states={reviewStates} checks={checked} toggle={checkedFile} tests={proposedTests} highlight={(files,impactMode)=>highlight(files,impactMode,false)}
          openSource={openDocument} openTests={()=>{setTab('Review');setReviewMode('tests');}} flags={reviewFlags} toggleFlag={toggleReviewFlag}/></details>
        <details><summary>CodeGraph · {review.length} to review · {review.filter(e=>e.header!=='review').length} need pairs</summary>
          <div className="cf-line"><select aria-label="CodeGraph scan" value={scanScope} onChange={e=>setScanScope(e.target.value)}>
            <option value="changed">Git changes</option><option value="selected">Checked files</option><option value="all">Repository</option>
          </select></div>
          <small>Check the feature and its file-specific Relationship. Imported files may need no tags.</small>
          {review.map(e=><button key={e.file} className="dg-inline-button cf-path" onClick={()=>openDocument(e.file)}>{e.header==='review'?'Review':e.header==='missing'?'Missing':'Malformed'} · {e.file}</button>)}
        </details>
      </>}
    </>}
    {!inspected&&tab==='Project'&&<>
      {!host&&<CoderReview connection={connection}><ServiceStatus/></CoderReview>}
      <SettingsView switchFolder={folder=>{if(!drafts.length||window.confirm('Discard '+drafts.length+' unsaved drafts and switch repository?'))switchFolder(folder);}} repo={repo} indexInfo={index} indexError={indexError} busy={busy} loading={loading} refresh={full=>{setRequest(r=>({revision:r.revision+1,full}));if(host)signals.retryGit();}} sessionId={sessionId} sessionTitle={sessionTitle}>
      {inventory&&<details><summary>CodeGraph · {missing.length} missing or malformed</summary>
        <small>Optional. Ask the coding agent to review a file, Git changes, or the whole repository. Put each feature's Entity and Relationship together before imports.</small>
        {missing.map(e=><button key={e.file} className="dg-inline-button cf-path" onClick={()=>reveal(e.file)}>{e.file}</button>)}</details>}
      {inventory&&<details><summary>File coverage · {inventory.inventory.length}</summary>
        <p>{inventory.summaries.length} Entities · {inventory.summaries.filter(e=>e.page).length} pages</p>
        <p>{native?projection?.byFile.size+' indexed · '+(inventory.inventory.length-(projection?.byFile.size||0))+' unmatched':indexError?'Structure unavailable':'Waiting for structural records'}</p>
        {Object.entries(inventory.excluded).map(([k,v])=><div key={k}>{k} · {v}</div>)}
        <p>{inventory.unresolved} unresolved references or missing annotations</p>
        {projection?.unmatched.map(f=><div key={f}>{f}</div>)}</details>}
      </SettingsView>
    </>}
    </div>
  </>;
  return <WorkspaceFilm projectId={root||'codeforest'} hostFilm={film} className="dg-root" data-testid="codeforest-root" data-dg-motion={appearance.transitions?'on':'off'}>
    <InspectorPanelContext.Provider value={{open,wide,toggleWide:()=>setWide(v=>!v),onOpen:()=>setOpen(true),onClose:()=>setOpen(false)}}>
      <nav className="dg-rail" aria-label="CodeForest navigation">
        <button className={'dg-rail-repo'+(open?' is-active':'')} data-wall-grip="" aria-label="CodeForest Inspector" aria-expanded={open}
          onClick={()=>{
            if(node||link||structuralEdge){clearSelection();setOpen(true);}
            else setOpen(v=>!v);
          }} title="CodeForest Inspector"><svg viewBox="0 0 64 64" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <path d="M32 4.5L55.5 18V46L32 59.5L8.5 46V18Z" strokeWidth="4.75"/>
          <path d="M29 20L25 44 M39 20L35 44 M21 27H44 M20 37H43" strokeWidth="4.1"/>
        </svg></button>
      </nav>
      <main className="dg-main"><WorkspaceLayout inspector className="dg-graph-view" contentClassName="dg-stage" contentLabel="CodeForest graph" sideLabel="Inspector" side={panel}>
        <GraphPaperBackground background={appearance.background} intensity={appearance.paperIntensity}/>
        {projection&&<GraphCanvas sortBy={sortBy} colorBy={colorBy} root={root!} projection={projection} visible={visible} pan={pan} lens={lens} prefs={presenting?{...appearance,showLabels:proposalLabels}:appearance} freeze={freeze||!!editing}
          centerFile={centerFile} compass={compass} pose={pose} range={range} onGesture={remember}
          onFrame={id=>{remember();setFollow(false);focus('neighborhood',id);}}
          node={nodeId} edge={linkId} symbol={symbol} camera={camera} checked={plan?result.planned:checked} hasPlan={!!plan} inspected={signals.inspected}
          changes={edits} fresh={signals.fresh} activity={activity} writing={activityEdits} reading={activityReads} written={activityWritten}
          newFiles={newFiles} flash={signals.flash} verification={verification?.statuses}
          onSelect={openNode} onLink={pickLink} onDetail={selectDetail}
          onBackground={()=>{if(!editing){remember();if(!impact)setAnchors([]);clearSelection();}}} onManual={()=>setFollow(false)}/>}
        {projection&&<GraphNavigation compass={compass} go={navigate} value={filters} update={adjust} maximum={walk.max} ticks={filters.mode==='strength'?new Map():walk.levels}/>}
        {noData&&<div className="dg-empty"><span>{noData}</span></div>}
      </WorkspaceLayout></main>
    </InspectorPanelContext.Provider>
  </WorkspaceFilm>;
}
