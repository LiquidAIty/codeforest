// Entity: Change Review
// Relationship: Separates earlier edits, generated output, metadata and Entity paths while comparing planned work in Monaco.
// Entity: Verification Impact
// Relationship: Separates relevant test file outcomes from their graph associations during change review.
import {useEffect,useMemo,useRef,useState} from 'react';
import {apiGet,enc,type GitCommit,type GitDiff,type GitEntry,type GitStatus,type Proposal} from './api';
import {monaco,language} from './editorSupport';
import {fileNodeId} from './graphModel';
import type {Inventory,Projection} from './repositoryGraph';
import type {VerificationState} from './verification';
import type {compareFiles} from './review';

export function DiffLines({ diff }: { diff: string }) {
  return <pre className="dg-diff">{diff.split('\n').map((line, index) => {
    const kind = line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')
      ? 'meta'
      : line.startsWith('@@') ? 'hunk'
        : line.startsWith('+') ? 'add'
          : line.startsWith('-') ? 'del' : 'ctx';
    return <span key={index} className={`dg-diff-line is-${kind}`}>{line || ' '}{'\n'}</span>;
  })}</pre>;
}


type Patch=GitDiff & {original?:string;modified?:string;notice?:string;indexOnly?:boolean};
function Difference({entry,base}:{entry:GitEntry;base:string}){
  const host=useRef<HTMLDivElement>(null);
  const [patch,setPatch]=useState<Patch>();
  const [error,setError]=useState('');
  const file=entry.path;
  useEffect(()=>{
    let stopped=false,dispose=()=>{};
    const parent=host.current!;
    setPatch(undefined);setError('');
    void apiGet<Patch>('/api/codeforest/git/review?path='+enc(file)+'&base='+enc(base)).then(async data=>{
      if(stopped)return;
      setPatch(data);
      if(data.original===undefined||data.modified===undefined||data.original===data.modified)return;
      const m=await monaco(parent);
      if(stopped)return;
      const editor=m.editor.createDiffEditor(parent,{readOnly:true,originalEditable:false,theme:'forest-glass',
        automaticLayout:true,renderSideBySide:true,renderSideBySideInlineBreakpoint:720,enableSplitViewResizing:true,
        diffWordWrap:'on',fontSize:12,lineNumbersMinChars:2,scrollBeyondLastLine:false,minimap:{enabled:false},
        ignoreTrimWhitespace:false,renderOverviewRuler:false,hideUnchangedRegions:{enabled:true,contextLineCount:3}});
      const original=m.editor.createModel(data.original,language(entry.from||file));
      const modified=m.editor.createModel(data.modified,language(file));
      const first=editor.onDidUpdateDiff(()=>{first.dispose();editor.revealFirstDiff();});
      dispose=()=>{first.dispose();editor.dispose();original.dispose();modified.dispose();};
      editor.setModel({original,modified});
    }).catch(e=>{if(!stopped)setError(e.message);});
    return ()=>{stopped=true;dispose();};
  },[file,entry.from,entry.stamp,entry.code,base]);
  const visible=patch?.original!==patch?.modified&&!error;
  return <>
    {error&&<p role="alert">{error}</p>}
    {!patch&&!error&&<small>Reading Git…</small>}
    {patch?.indexOnly&&<small>Staged version · working copy matches baseline</small>}
    {patch?.notice&&<small>{patch.notice}</small>}
    {patch&&!visible&&!patch.notice&&!error&&<small>{entry.from?'Rename · identical content':'No line changes'}</small>}
    <div ref={host} className="cf-difference" hidden={!visible}/>
    {patch?.diff&&<details open={!visible}><summary>Git patch{patch.truncated?' · truncated':''}</summary><DiffLines diff={patch.diff}/></details>}
  </>;
}

type Props={
  plan:Proposal|null;baseline:string;setBaseline:(base:string)=>void;status?:GitStatus|null;error?:string;retryGit:()=>void;
  result:ReturnType<typeof compareFiles>;projection:Projection;inventory:Inventory;
  states:Record<string,VerificationState>;checks:Set<string>;toggle:(file:string)=>void;tests:string[];
  highlight:(files:string[],impact?:boolean)=>void;openSource:(file:string)=>void;openTests:()=>void;
  flags:Set<string>;toggleFlag:(file:string)=>void;
};
type Group='Planned'|'Changed'|'Matched'|'Unexpected'|'Unchanged'|'Verification'|'Compare'|'Earlier';
const tone={Planned:'#c69aff',Changed:'#bad6ea',Matched:'#4be4ee',Unexpected:'#ffbc6a',Unchanged:'#c69aff',Verification:'#8aefbb',Earlier:'#d2bd93',Compare:'#8aefbb'};
const short=(hash?:string)=>hash?.slice(0,8)||'—';
const basename=(path:string)=>path.split('/').pop();
function kind(entry?:GitEntry){
  if(!entry)return 'Unchanged';
  const label=entry.from?'Renamed':entry.deleted?'Deleted':entry.untracked?'Untracked':entry.code.includes('A')?'Added':'Modified';
  return label+(entry.staged?' · staged'+(entry.worktree?.trim()?' + edits':''):'');
}

export function ChangesPanel({plan,baseline,setBaseline,status,error,retryGit,result,inventory,projection,states,checks,toggle,tests,highlight,openSource,openTests,flags,toggleFlag}:Props){
  const top=useRef<HTMLElement>(null);
  const [which,setWhich]=useState<Group>(plan?'Compare':'Changed');
  const [selected,setSelected]=useState('');
  const [refs,setRefs]=useState<{commits:GitCommit[];branches:Array<GitCommit&{name:string}>}>({commits:[],branches:[]});
  const [refError,setRefError]=useState('');
  const [revision,setRevision]=useState(0);
  const {planned,changes,matched,unexpected,unchanged,changed}=result;
  const paths=useMemo(()=>new Set([...planned,...changed]),[planned,changed]);
  const relevant=useMemo(()=>[...new Set([...(plan?.tests||[]),...tests,...Object.keys(states),
    ...projection.bundle.tests.filter(t=>paths.has(t.file)||t.linkedFiles?.some(f=>paths.has(f))).map(t=>t.file)])],
    [plan,tests,states,paths,projection]);
  const passed=relevant.filter(f=>states[f]==='passed'),failed=relevant.filter(f=>states[f]==='failed');
  const pending=relevant.length-passed.length-failed.length;
  const pre=new Set(plan?.preexisting);
  const previous=(e?:GitEntry)=>e&&(pre.has(e.path)||!!e.from&&pre.has(e.from));
  const earlier=changed.filter(f=>previous(changes.get(f)));
  const groups={Earlier:earlier,Planned:[...planned],Changed:changed,Matched:matched.filter(f=>!previous(changes.get(f))),Unexpected:unexpected.filter(f=>!previous(changes.get(f))),Unchanged:unchanged,Verification:relevant,Compare:[...paths]};
  const list=groups[which];
  const classification=(file:string)=>previous(changes.get(file))?'Earlier':!changes.has(file)?'Unchanged':!plan?'Changed':planned.has(file)?'Matched':'Unexpected';
  const fileState=(f:string)=>states[f]||'untested';
  const layers=useMemo(()=>{
    const sections=new Map<string,string[]>();
    for(const file of list){
      const names=projection.byId.get(fileNodeId(file))?.entities;
      const group=/^(?:.*\/)?(?:dist|build|coverage|outputs?|generated|out)\/|\.(?:map|tsbuildinfo)$|\.generated\./i.test(file)?'Generated outputs':
        /(?:^|\/)(?:\.codebase-memory|\.github|\.vscode)\/|(?:^|\/)(?:package-lock\.json|[^/]+\.lock|\.gitignore|\.cbmignore)$/i.test(file)?'Metadata':names?.[0]||'Uncategorized';
      const name=previous(changes.get(file))?'Earlier edits / '+group:group;
      if(!sections.has(name))sections.set(name,[]);
      sections.get(name)!.push(file);
    }
    return [...sections].sort(([a],[b])=>a==='Uncategorized'?-1:b==='Uncategorized'?1:a.localeCompare(b));
  },[list,projection,plan,changes]);
  useEffect(()=>{
    let live=true;
    if(revision>0)apiGet<typeof refs>('/api/codeforest/git/refs').then(r=>{if(live){setRefs(r);setRefError('');}}).catch(e=>{if(live)setRefError(e.message);});
    return ()=>{live=false;};
  },[status?.head,revision]);
  function reset(){setSelected('');top.current?.scrollIntoView({block:'start'});}
  function show(name:Group){reset();setWhich(name);highlight(groups[name]);}
  const entry=changes.get(selected);
  const head=refs.commits[0];
  const start=plan?.startCommit;
  const first=start&&refs.commits.find(c=>c.hash===start);
  const counts:Group[]=plan?['Planned','Changed','Unexpected','Matched','Unchanged','Verification']:['Changed','Verification'];
  return <section ref={top} className="cf-comparison" aria-label="Engineering review" data-testid="codeforest-diff-context">
    <div className={'cf-metrics'+(plan?'':' cf-pair')}>{counts.map(name=>{
      const available=name==='Verification'||(name==='Planned'?!!plan:!!status&&(name==='Changed'||!!plan));
      return <button key={name} disabled={!available} aria-pressed={which===name} onClick={()=>show(name)}
        aria-label={name==='Verification'?`Verification · ${passed.length} passed, ${failed.length} failed, ${pending} outstanding test files`:undefined}
        title={name==='Verification'?'Test files · passed / failed / outstanding':name+' files'}>
        {name==='Verification'?'Test files':name==='Planned'?'Scope':name==='Changed'?'Changes':name}<strong style={{color:tone[name]}}>{!available?'—':name==='Verification'?<>{failed.length?<span className="cf-red">{failed.length} failed</span>:passed.length?passed.length+'/'+relevant.length+' passed':pending?pending+' outstanding':'No results'}</>:groups[name].length}</strong>
      </button>;
    })}</div>
    <details><summary>Baseline · {baseline==='HEAD'?'HEAD':short(baseline)}</summary>
    <div className="cf-line">
      <select aria-label="Git baseline" value={baseline} onChange={e=>{reset();setBaseline(e.target.value);}}>
        <option value="HEAD">HEAD · {short(status?.head||head?.hash)} {head?.subject}</option>
        {start&&<option value={start}>Start · {short(start)} {first&&first.subject||status?.subject}</option>}
        {baseline!=='HEAD'&&baseline!==start&&!refs.commits.some(c=>c.hash===baseline)&&!refs.branches.some(c=>c.hash===baseline)&&<option value={baseline}>{short(baseline)} {status?.subject}</option>}
        <optgroup label="Recent commits">{refs.commits.filter(c=>c.hash!==start).map(c=><option key={c.hash} value={c.hash}>{short(c.hash)} {c.subject}</option>)}</optgroup>
        <optgroup label="Branches · tip at selection">{refs.branches.map(c=><option key={c.name} value={c.hash}>{c.name} · {short(c.hash)} {c.subject}</option>)}</optgroup>
      </select>
      <button className="dg-inline-button" aria-label="Refresh Git changes and references" onClick={()=>{retryGit();setRevision(r=>r+1);}}>↻</button>
    </div>
    </details>
    <div className="cf-line cf-switch">
      {!plan&&<button className="dg-inline-button" disabled title="Select files and tests for the task">Scope</button>}
      <button className="dg-inline-button" disabled={!plan||!status} aria-pressed={which==='Compare'} onClick={()=>show('Compare')}>Compare</button>
      <button className="dg-inline-button" disabled={!list.length} onClick={()=>highlight(selected?[selected]:list,true)}>Impact</button>
    </div>
    {(error||refError)&&<p role="alert">{error&&status?'Showing the last Git snapshot. ':''}{error||refError} <button className="dg-inline-button" onClick={()=>{retryGit();setRevision(r=>r+1);}}>Retry</button></p>}
    {!plan?<small>No recorded scope yet. Select files and tests.</small>:<>
      {plan.preexisting===null?<small>Earlier edits unknown.</small>:!!earlier.length&&<button className="dg-inline-button" onClick={()=>show('Earlier')}>Already edited at start · {earlier.length}</button>}
      {(which==='Unexpected'||selected&&classification(selected)==='Unexpected')&&<p className="dg-note">Git reports changes outside the recorded scope. Flagged for review; not rejected. Git cannot identify who made them.</p>}
    </>}
    {!!status?.excluded&&<details><summary>{status.excluded} excluded</summary><small>Private, ignored or unsupported paths are withheld from this comparison.</small></details>}
    {selected?<div className="cf-file-review">
      <button className="dg-inline-button" onClick={reset}>‹ {which} · {list.length}</button>
      <strong>{selected}</strong>
      {entry?.from&&<small>From {entry.from}</small>}
      <div className="cf-line"><span style={{color:tone[classification(selected)]}}>{kind(entry)}{previous(entry)?' · earlier edit':''}</span>
        {!entry?.deleted&&<button className="dg-inline-button" onClick={()=>openSource(selected)}>Source</button>}</div>
      {entry&&status?<Difference entry={entry} base={status.base??status.head}/>:<small>{status?'No change against this baseline.':error?'Comparison unavailable.':'Reading Git…'}</small>}
    </div>:<>
      {which==='Verification'?<div className="cf-line"><button className="dg-inline-button" disabled={!passed.length} onClick={()=>highlight(passed)}>{passed.length} passed</button>
        <button className="dg-inline-button" disabled={!failed.length} onClick={()=>highlight(failed)}>{failed.length} failed</button>
        <button className="dg-inline-button" disabled={!pending} onClick={()=>highlight(relevant.filter(f=>!passed.includes(f)&&!failed.includes(f)))}>{pending} outstanding</button><button className="dg-inline-button" onClick={openTests}>Test results</button></div>
        :which==='Planned'&&plan&&!!plan.tests.length&&<button className="dg-inline-button" onClick={()=>show('Verification')}>{plan.tests.length} scope tests</button>}
      {which==='Planned'&&plan&&<div className="cf-line">{plan.entities.map(n=>{
        const page=inventory.summaries.find(e=>e.name===n)?.page;
        return page?<button key={n} className="dg-inline-button" onClick={()=>openSource(page)}>{n} Wiki</button>:null;
      })}</div>}
      {!list.length&&<p className="dg-note">{which==='Verification'?'No test results or associations yet.':!status?error?'Comparison unavailable.':'Reading Git…':which==='Changed'?'No eligible changes against this baseline.':'No files in this group.'}</p>}
      {layers.map(([name,files])=>{
        const page=inventory.summaries.find(e=>e.name===name)?.page;
        return <div key={name} className="cf-review-group">
          <div className="cf-line"><button className="dg-inline-button" onClick={()=>highlight(files)}>{name} · {files.length}</button>
            {page&&<button className="dg-inline-button" onClick={()=>openSource(page)}>Wiki</button>}</div>
          {files.map(file=>{
            const e=changes.get(file),category=classification(file);
            const other=projection.byId.get(fileNodeId(file))?.entities?.slice(1)||[];
            return <div className="cf-file" key={file}>
              {which!=='Verification'&&<button type="button" className="dg-inline-button cf-flag" aria-pressed={flags.has(file)}
                title={flags.has(file)?'Clear manual review flag':'Flag this file for review'} onClick={()=>toggleFlag(file)}>{flags.has(file)?'Flagged':'Flag'}</button>}
              {which!=='Verification'&&<input type="checkbox" aria-label={'Check '+file} checked={checks.has(file)} onChange={()=>toggle(file)}/>}
              <button className="dg-inline-button cf-review-row" aria-label={(e?'Diff ':'Inspect ')+file} title={file}
                onClick={()=>{setSelected(file);highlight([file]);top.current?.scrollIntoView({block:'start'});}}>
                <b style={{color:which==='Verification'?fileState(file)==='failed'?'#ff8989':fileState(file)==='passed'?'#8aefbb':'#cbbba0':tone[category]}}>{basename(file)}</b>
                <small>{which==='Verification'?fileState(file):[plan?category:'',e?kind(e):'',states[file],...other].filter(Boolean).join(' · ')}</small>
                {file.includes('/')&&<small title={file}>{file.slice(0,file.lastIndexOf('/'))}</small>}
              </button>
            </div>;
          })}
        </div>;
      })}
    </>}
  </section>;
}
