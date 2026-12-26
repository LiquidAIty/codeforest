// Entity: Repository Selection
// Relationship: Resolves a typed folder to its Git worktree, previews the root and offers the installed example.
// Entity: Application Shell
// Relationship: Previews the Git root of a folder and exposes live appearance and index controls.
// Settings is a compact customization surface. All values autosave through the shared
// preference stores; diagnostics live in their contextual CodeGraph/Entity views.
// Entity: Agent Integration
// Relationship: Keeps endpoint health and connection identifiers in expandable diagnostics.
import {useState,useEffect,type ReactNode} from 'react';
import {apiGet,workspaceHost,type RepoInfo} from './api';
import { LiquidFilmSettings, useLiquidFilmAppearance } from './LiquidFilmSettings';
import { useCodeForestPrefs, type MaterialColors } from './codeforestPreferences';

const COLOR_ROWS: Array<{ key: keyof MaterialColors; label: string }> = [
  { key: 'entity', label: 'Entity' }, {key:'python',label:'Python'}, { key: 'typescript', label: 'TypeScript' },{key:'tsx',label:'TSX'}, {key:'js',label:'JavaScript'},
  {key:'css',label:'CSS'}, {key:'html',label:'HTML'}, {key:'json',label:'JSON'}, {key:'other',label:'Other code'}, {key:'config',label:'Config'}, { key: 'markdown', label: 'Markdown' },
];

function RangeRow({ label, value, min, max, step, onChange, display }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void; display?: string;
}) {
  return <label className="dg-pref-range">
    <span>{label}<output>{display ?? value}</output></span>
    <input type="range" aria-label={label} min={min} max={max} step={step ?? 1} value={value} onChange={event => onChange(event.target.valueAsNumber)} />
  </label>;
}

type ServiceCheck={host?:string;chatgpt?:string;liquidaity?:string;tunnel?:string;provider?:string;
  connectedCoders?:number;sourceCurrent?:boolean;revision?:string;lastExternalRequest?:number;monitor?:string};
export function ServiceStatus(){
  const [check,set]=useState<ServiceCheck>();
  useEffect(()=>{
    let active=true,timer=0;
    const poll=async()=>{
      try{
        const next=await apiGet<ServiceCheck>('/api/codeforest/connection-health');
        if(active)set(next);
      }catch{if(active)set({monitor:'unavailable'});}
      if(active)timer=window.setTimeout(poll,15000);
    };
    void poll();
    return ()=>{active=false;clearTimeout(timer);};
  },[]);
  if(!check)return null;
  if(check.monitor==='local')return <small>ChatGPT · local only</small>;
  if(check.monitor)return <small>Plugin status · {check.monitor}</small>;
  return <details>
    <summary>LiquidAIty · {check.liquidaity||'unchecked'}</summary>
    <small>MCP · {check.host||'unchecked'}　Source · {check.sourceCurrent===true?'current':check.sourceCurrent===false?'stale':'unknown'} {check.revision?.slice(0,8)}<br/>
      LiquidAIty · {check.liquidaity||'unchecked'}　Tunnel · {check.tunnel||'unchecked'}<br/>
      CodeForest · {check.provider||'unchecked'}　Coders · {check.connectedCoders??0}<br/>
      {check.lastExternalRequest?'Last authenticated request · '+new Date(check.lastExternalRequest*1000).toLocaleTimeString():'No authenticated request observed yet'}
    </small>
  </details>;
}
export default function SettingsView({repo,sessionId,sessionTitle,indexInfo,indexError,busy,loading,refresh,switchFolder,children}:{sessionId?:string;sessionTitle?:string;children?:ReactNode;switchFolder:(f:string)=>void;repo:RepoInfo|null;indexInfo:{edges:number;nodes:number;indexed_at:string}|null;
  indexError:string;busy:boolean;loading:string;refresh:(full:boolean)=>void}) {
  const host=workspaceHost();
  const [prefs, updatePrefs, resetPreferences] = useCodeForestPrefs();
  const film = useLiquidFilmAppearance();
  const [path,setPath]=useState(repo?.root||'');
  const [preview,setPreview]=useState<RepoInfo|null>(null);
  const [problem,setProblem]=useState('');
  useEffect(()=>setPath(repo?.root||''),[repo?.root]);
  async function resolveFolder(folder:string){
    setPreview(null);setProblem('');setPath(folder);
    try{
      const next=await apiGet<RepoInfo>('/api/codeforest/repo?repo='+encodeURIComponent(folder));
      setPreview(next);
    }catch{setProblem('Choose a folder inside a local Git worktree.');}
  }
  const [build,setBuild]=useState<{source:string;bundle?:string;current:boolean;standalone?:boolean}>();
  useEffect(()=>{if(!host)void apiGet<NonNullable<typeof build>>('/api/codeforest/build').then(setBuild).catch(()=>{});},[host]);
  const totalNodes=indexInfo?.nodes||0;
  const maxNodes=Math.max(500,Math.min(10000,totalNodes||10000));
  const nodeBudget=Math.min(maxNodes,Math.max(500,prefs.nodeBudget??(totalNodes?Math.min(totalNodes,2000):2000)));
  const resetDefaults = (): void => { resetPreferences(); film?.update(null); };
  return <div className="dg-settings">
    <details><summary>Repository</summary>
      <small>{host?repo?.name:repo?.root} · {repo?.branch||(host?'branch unavailable':'detached')}</small>
      {sessionId&&<small title={sessionId}>{host?'Builder':'DeepSeek'} · {sessionTitle||sessionId.slice(-8)}</small>}
      {host?<div className="cf-line">
        <select aria-label="Repository" value={repo?.root||''} onChange={event=>switchFolder(event.target.value)}>
          {host.repositories.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <button className="dg-inline-button" disabled={busy} onClick={()=>refresh(false)}>Refresh repository</button>
      </div>:<>
      <div className="cf-line">
        {repo?.codeForestRoot&&repo.root!==repo.codeForestRoot&&<button className="dg-inline-button" onClick={()=>void resolveFolder(repo.codeForestRoot!)}>CodeForest source</button>}</div>
      <form className="cf-line" onSubmit={e=>{e.preventDefault();if(path.trim())void resolveFolder(path.trim().replace(/^"|"$/g,''));}}>
        <input aria-label="Repository path" name="repo" value={path} onChange={e=>{setPath(e.target.value);setProblem('');setPreview(null);}} placeholder="Local Git folder"/>
        <button className="dg-button" disabled={!path.trim()}>Choose folder</button>
      </form>
      {preview&&<div className="cf-preview">{preview.root} · {preview.branch||'detached'} {preview.root!==repo?.root?
        <button className="dg-inline-button" onClick={()=>switchFolder(preview.root)}>Open repository</button>:<small>Already open</small>}</div>}
      <div className="cf-line">{repo?.exampleRoot&&repo.exampleRoot!==repo.root&&<button className="dg-inline-button" onClick={()=>switchFolder(repo.exampleRoot!)}>CodeForest example</button>}
        <button className="dg-inline-button" disabled={busy} onClick={()=>refresh(false)}>Refresh repository</button></div>
      </>}
      {problem&&<p className="dg-error">{problem}</p>}
    </details>
    <details><summary>Liquid Film</summary><LiquidFilmSettings /></details>
    <details><summary>Graph Appearance</summary>
      <section className="dg-settings-card">
        <RangeRow label="Attraction" min={5} max={200} value={prefs.attraction} onChange={attraction=>updatePrefs({attraction})}/>
        <RangeRow label="Repulsion" min={5} max={200} value={prefs.repulsion} onChange={repulsion=>updatePrefs({repulsion})}/>
        <RangeRow label="Label density" min={1} max={100} value={prefs.labelDensity} onChange={labelDensity=>updatePrefs({labelDensity})}/>
        <RangeRow label="Paper intensity" value={prefs.paperIntensity} min={0} max={100} display={`${prefs.paperIntensity}%`} onChange={value => updatePrefs({ paperIntensity: value })} />
        <label className="dg-pref-color"><span>Background</span><input className="cf-hex" aria-label="Background hex" key={prefs.background} defaultValue={prefs.background} onBlur={e=>{if(/^#[0-9a-f]{6}$/i.test(e.target.value))updatePrefs({background:e.target.value});}}/><input type="color" aria-label="Background color" value={prefs.background} onChange={event => updatePrefs({ background: event.target.value })} /></label>
        <RangeRow label="Node size" value={prefs.nodeSize} min={30} max={200} display={prefs.nodeSize+'%'} onChange={nodeSize=>updatePrefs({nodeSize})}/>
        <RangeRow label="Relationship arrows" value={prefs.markers} min={0} max={200} display={prefs.markers?prefs.markers+'%':'Off'} onChange={markers=>updatePrefs({markers})}/>
        <RangeRow label="Label size" value={prefs.labelSize} min={9} max={22} display={prefs.labelSize+' px'} onChange={labelSize=>updatePrefs({labelSize})}/>
        <RangeRow label="Node illumination"  value={prefs.illumination} min={0} max={100} display={`${prefs.illumination}%`} onChange={value => updatePrefs({ illumination: value })} />
        <RangeRow label="Edge opacity" value={prefs.edgeOpacity} min={0} max={100} display={`${prefs.edgeOpacity}%`} onChange={value => updatePrefs({ edgeOpacity: value })} />
        <div className="dg-pref-checks">
          <label><input type="checkbox" checked={prefs.showLabels} onChange={event => updatePrefs({ showLabels: event.target.checked })} />Labels</label>
          <label><input type="checkbox" checked={prefs.transitions} onChange={event => updatePrefs({ transitions: event.target.checked })} />Transitions</label>
        </div>
      </section>
      <details><summary>Colors by file type</summary>
        <div className="dg-pref-colors">
          {COLOR_ROWS.map(row => <label key={row.key} className="dg-pref-color">
            <span>{row.label}</span>
            <input className="cf-hex" aria-label={row.label+' hex'} key={prefs.colors[row.key]} defaultValue={prefs.colors[row.key]} onBlur={e=>{
              if(/^#[0-9a-f]{6}$/i.test(e.target.value))updatePrefs({colors:{...prefs.colors,[row.key]:e.target.value}});
            }}/>
            <input type="color" aria-label={`${row.label} material color`} value={prefs.colors[row.key]}
              onChange={event => updatePrefs({ colors: { ...prefs.colors, [row.key]: event.target.value } })} />
          </label>)}
        </div>
      </details>
    </details>
    <details><summary>Advanced Diagnostics</summary>
      <RangeRow label="CodeGraph nodes loaded" value={nodeBudget} min={Math.min(500,maxNodes)} max={maxNodes} step={500}
        onChange={nodeBudget=>updatePrefs({nodeBudget})}
        display={totalNodes?nodeBudget.toLocaleString()+' of '+totalNodes.toLocaleString():nodeBudget.toLocaleString()}/>
      <div className="cf-line"><small>{indexError || (busy?loading:indexInfo?'Code Based Memory · '+indexInfo.nodes.toLocaleString()+' nodes · '+indexInfo.edges.toLocaleString()+' edges · '+new Date(indexInfo.indexed_at).toLocaleString():'Code Based Memory unavailable')}</small>

        {!host&&<button className="dg-inline-button" disabled={busy} onClick={()=>{if(window.confirm('Full reindex of '+repo?.root+'?'))refresh(true);}}>Reindex repository…</button>}
      </div>
      {build&&<small>CodeForest {build.source}{!build.standalone&&(build.current?' · DeepSeek bundle current':' · Rebuild the DeepSeek bundle')}</small>}
      {children}
      <div className="dg-settings-actions"><button type="button" className="dg-button" onClick={resetDefaults}>Restore appearance defaults</button></div>
    </details>
  </div>;
}
