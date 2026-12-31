// Entity: Repository Selection
// Relationship: Resolves and selects an authorized local folder.
// Entity: Application Shell
// Relationship: Exposes folder and appearance controls.
// Settings is a compact customization surface. All values autosave through the shared
// preference stores; diagnostics live in their contextual CodeGraph/Entity views.
import {useState,useEffect} from 'react';
import {apiGet,apiUrl,workspaceHost,type RepoInfo} from './api';
import { LiquidFilmSettings, useLiquidFilmAppearance } from './LiquidFilmSettings';
import { useCodeForestPrefs, type MaterialColors } from './codeforestPreferences';

const COLOR_ROWS: Array<{ key: keyof MaterialColors; label: string }> = [
  { key: 'river', label: 'Relationship rivers' },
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

export default function SettingsView({repo,view,busy,refresh,switchFolder}:{switchFolder:(f:string)=>void;repo:RepoInfo|null;view:string;busy:boolean;refresh:()=>void}) {
  const host=workspaceHost();
  const [prefs, updatePrefs, resetPreferences] = useCodeForestPrefs();
  const film = useLiquidFilmAppearance();
  const [path,setPath]=useState(repo?.root||'');
  const [preview,setPreview]=useState<RepoInfo|null>(null);
  const [problem,setProblem]=useState('');
  const [choosing,setChoosing]=useState(false);
  const [resetting,setResetting]=useState(false);
  const [resetMessage,setResetMessage]=useState('');
  const [resetError,setResetError]=useState('');
  useEffect(()=>setPath(repo?.root||''),[repo?.root]);
  async function resetCodeForest(){
    if(!repo?.root||resetting)return;
    if(!window.confirm('Drop all CodeForest session data for this repository?'))return;
    setResetting(true);setResetMessage('');setResetError('');
    try{
      const response=await fetch(apiUrl('/api/codeforest/session/reset'),{method:'POST',headers:{'content-type':'application/json','x-codeforest-view':view},body:'{}'});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Reset unavailable.');
      setResetMessage('CodeForest session reset.');
      refresh();
    }catch(error){setResetError(error instanceof Error?error.message:'Reset unavailable.');}
    finally{setResetting(false);}
  }
  async function resolveFolder(folder:string){
    setPreview(null);setProblem('');setPath(folder);
    try{
      const next=await apiGet<RepoInfo>('/api/codeforest/repo?repo='+encodeURIComponent(folder));
      setPreview(next);
    }catch{setProblem('Choose an existing local folder.');}
  }
  async function chooseFolder(){
    setProblem('');setChoosing(true);
    try{
      const response=await fetch(apiUrl('/api/codeforest/choose-folder'),{method:'POST',headers:{'content-type':'application/json','x-codeforest-view':view},body:'{}'});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Folder picker unavailable.');
      if(result.root)switchFolder(result.root);
    }catch(error){setProblem(error instanceof Error?error.message:'Folder picker unavailable.');}
    finally{setChoosing(false);}
  }
  const resetDefaults = (): void => { resetPreferences(); film?.update(null); };
  return <div className="dg-settings">
    <details><summary>Repository</summary>
      <small>{host?repo?.name:repo?.root}{repo?.branch?' · '+repo.branch:''}</small>
      {host?<div className="cf-line">
        <select aria-label="Repository" value={repo?.root||''} onChange={event=>switchFolder(event.target.value)}>
          {host.repositories.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <button className="dg-inline-button" disabled={busy} onClick={refresh}>Refresh repository</button>
      </div>:<>
      <form className="cf-line" onSubmit={e=>{e.preventDefault();if(path.trim())void resolveFolder(path.trim().replace(/^"|"$/g,''));}}>
        <input aria-label="Repository path" name="repo" value={path} onChange={e=>{setPath(e.target.value);setProblem('');setPreview(null);}} placeholder="Local folder"/>
        <button className="dg-button" disabled={!path.trim()}>Open path</button>
        <button type="button" className="dg-button" disabled={choosing} onClick={()=>void chooseFolder()}>Choose folder</button>
      </form>
      {preview&&<div className="cf-preview">{preview.root}{preview.branch?' · '+preview.branch:''} {preview.root!==repo?.root?
        <button className="dg-inline-button" onClick={()=>switchFolder(preview.root)}>Open repository</button>:<small>Already open</small>}</div>}
      <div className="cf-line"><button className="dg-inline-button" disabled={busy} onClick={refresh}>Refresh repository</button></div>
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
        <RangeRow label="River thickness" value={prefs.riverThickness} min={50} max={200} display={prefs.riverThickness+'%'} onChange={riverThickness=>updatePrefs({riverThickness})}/>
        <RangeRow label="Label size" value={prefs.labelSize} min={9} max={22} display={prefs.labelSize+' px'} onChange={labelSize=>updatePrefs({labelSize})}/>
        <RangeRow label="Node illumination"  value={prefs.illumination} min={0} max={100} display={`${prefs.illumination}%`} onChange={value => updatePrefs({ illumination: value })} />
        <RangeRow label="Edge opacity" value={prefs.edgeOpacity} min={0} max={100} display={`${prefs.edgeOpacity}%`} onChange={value => updatePrefs({ edgeOpacity: value })} />
        <div className="dg-pref-checks">
          <label><input type="checkbox" checked={prefs.showLabels} onChange={event => updatePrefs({ showLabels: event.target.checked })} />Labels</label>
          <label><input type="checkbox" checked={prefs.transitions} onChange={event => updatePrefs({ transitions: event.target.checked })} />Transitions</label>
        </div>
      </section>
      <details><summary>Colors</summary>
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
    <details><summary>Reset CodeForest</summary>
      <p>Drop this repository's CodeForest session: requests, review handoffs, test evidence and activity. The code graph and files stay.</p>
      <button type="button" className="dg-button" disabled={resetting||busy||!repo?.root} onClick={()=>void resetCodeForest()}>{resetting?'Resetting…':'Reset CodeForest'}</button>
      {resetMessage&&<p role="status">{resetMessage}</p>}
      {resetError&&<p role="alert" className="dg-error">{resetError}</p>}
    </details>
    <div className="dg-settings-actions"><button type="button" className="dg-button" onClick={resetDefaults}>Restore appearance defaults</button></div>
  </div>;
}
