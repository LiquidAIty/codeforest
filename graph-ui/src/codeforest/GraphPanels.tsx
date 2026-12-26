// Entity: Relationship Exploration
// Relationship: Combines graph search, sorting, color keys, native symbols and relationship filters without a document inventory.
import {useState,type ReactNode} from 'react';
import type {EntitySummary} from './api';
import {nodeColor,languageColorForFile} from './GraphCanvas';
import type {MaterialColors} from './codeforestPreferences';
import type {Detail,Lens,Projection} from './repositoryGraph';
import type {GraphNode as NativeNode} from '../codegraph-galaxy/types';
type SetList=(next:Set<string>)=>void;
const flip=(s:Set<string>,v:string)=>{const n=new Set(s);if(n.has(v))n.delete(v);else n.add(v);return n;};
function Check({label,on,change}:{label:string;on:boolean;change:()=>void}){
  return <label className="cf-check"><input type="checkbox" checked={on} onChange={change}/>{label}</label>;
}
function Flags({values,active,set}:{values:string[];active:Set<string>;set:SetList}){
  return <><div className="cf-line"><button className="dg-inline-button" onClick={()=>set(new Set(values))}>All</button>
    <button className="dg-inline-button" onClick={()=>set(new Set())}>None</button></div>
    <div className="cf-flags">{values.map(v=><Check key={v} label={v} on={active.has(v)} change={()=>set(flip(active,v))}/>)}</div></>;
}
type PieDatum={key:string;label:string;count:number;percent:number;color:string;selected:boolean;title:string;members:string[]};
function wedge(start:number,end:number){
  const cx=130,cy=122,R=70,r=39,large=end-start>Math.PI?1:0;
  const point=(radius:number,angle:number)=>[cx+Math.cos(angle)*radius,cy+Math.sin(angle)*radius];
  const [x1,y1]=point(R,start),[x2,y2]=point(R,end),[x3,y3]=point(r,end),[x4,y4]=point(r,start);
  return `M${x1} ${y1} A${R} ${R} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${r} ${r} 0 ${large} 0 ${x4} ${y4} Z`;
}
function PieSelector({label,items,toggle,center}:{label:string;items:PieDatum[];toggle:(item:PieDatum)=>void;center:string}){
  let angle=-Math.PI/2;
  const slices=items.map(item=>{
    const start=angle,end=angle+Math.max(.0001,item.count/Math.max(1,items.reduce((sum,part)=>sum+part.count,0))*Math.PI*2);
    angle=end;
    return {item,start,end,mid:(start+end)/2};
  });
  return <div className="cf-pie-selector" role="group" aria-label={label}>
    <svg viewBox="-12 0 280 230" aria-hidden="false">
      {slices.map(({item,start,end,mid})=>{
        const lx=130+Math.cos(mid)*91,ly=122+Math.sin(mid)*91;
        const side=Math.cos(mid)>.25?'start':Math.cos(mid)<-.25?'end':'middle';
        return <g key={item.key} role="button" tabIndex={0} aria-label={item.title} aria-pressed={item.selected}
          onClick={()=>toggle(item)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle(item);}}}>
          <title>{item.title}</title>
          <path d={wedge(start,end)} fill={item.selected?item.color:'rgba(169,184,175,.18)'}
            stroke="rgba(5,12,8,.72)" strokeWidth="1.6"/>
          <text x={lx} y={ly} textAnchor={side} dominantBaseline="middle">{item.label} {item.percent}%</text>
        </g>;
      })}
      <circle cx="130" cy="122" r="33" fill="rgba(4,11,8,.9)"/>
      <text x="130" y="122" textAnchor="middle" dominantBaseline="middle" className="cf-pie-center">{center}</text>
    </svg>
  </div>;
}

export function GraphPanel(a:{
  projection:Projection; visible:Set<string>; summaries:EntitySummary[];
  checked:Set<string>;toggleFile:(f:string)=>void;show:(f:string)=>void;curated:boolean;remaining:boolean;onMembership:(c:boolean,r:boolean)=>void;
  selected:Set<string>;entityFilter:boolean;onEntity:SetList;
  hideExtensions:Set<string>;toggleExtension:(extension:string)=>void;categories:string[];hidden:Set<string>;toggleCategory:(s:string)=>void;
  resetSelection:()=>void;
  showEdges:boolean;toggleEdges:()=>void;showEntities:boolean;toggleEntities:()=>void;
  architecture:boolean;documents:boolean;toggleArchitecture:()=>void;toggleDocuments:()=>void;
  mode:string;setMode:(s:string)=>void;pan:boolean;togglePan:()=>void;freeze:boolean;toggleFreeze:()=>void;labels:boolean;toggleLabels:()=>void;

  types:Set<string>;setTypes:SetList;relations:Set<string>;setRelations:SetList;
  lens:Lens;structure:boolean;setStructure:(on:boolean)=>void;density:number;setDensity:(n:number)=>void;
  detailScope:string;setDetailScope:(scope:string)=>void;
  follow:boolean;onFollow:(on:boolean)=>void;onReturn?:()=>void;retry:()=>void;loading:string;
  onDetail:(d:Detail)=>void;ready:boolean;error:string

  colors:MaterialColors;
  range:ReactNode;choose:(id:string)=>void;summary?:ReactNode;
}){
  const [query,search]=useState('');
  const [limit,more]=useState(24);
  const p=a.projection,needle=query.trim().toLowerCase();
  const relations=[...new Set(p.edges.map(e=>e.type))].sort();
  const nodeTypes=[...new Set([...p.byNative.values()].map(n=>n.label).filter(label=>label!=='File'))].sort();
  const found=needle?p.graph.nodes.filter(n=>[n.name,n.file].join(' ').toLowerCase().includes(needle))
    .sort((x,y)=>x.name.localeCompare(y.name)):[];
  const symbols=needle?[...p.byNative.values()].filter(n=>p.owner.has(n.id)&&n.label!=='File'&&n.name?.toLowerCase().includes(needle)):[];
  const show=(n:NativeNode)=>{
    const file=p.owner.get(n.id);if(!file)return;
    if(!a.visible.has(file))a.show(file);
    a.setTypes(new Set([...a.types,n.label]));a.setStructure(true);a.onDetail({node:n,file,id:n.id});
  };
  // The donut is driven by the checked Entities. With none checked it shows the
  // whole repository. Count each file identity once even when several selected
  // Entities share it.
  const entityScope=a.entityFilter;
  const files=new Map<string,(typeof p.graph.nodes)[number]>();
  for(const n of p.graph.nodes){
    if(!n.file)continue;
    if(entityScope&&!n.entities?.some(name=>a.selected.has(name)))continue;
    if(!files.has(n.file))files.set(n.file,n);
  }
  const extensionBuckets=new Map<string,{count:number;sample:(typeof p.graph.nodes)[number]}>();
  for(const [file,node] of files){
    const name=file.split('/').at(-1)||'',dot=name.lastIndexOf('.');
    const extension=dot>0?name.slice(dot).toLowerCase():'Other';
    const bucket=extensionBuckets.get(extension);
    if(bucket)bucket.count++;
    else extensionBuckets.set(extension,{count:1,sample:node});
  }
  const allExtensions=[...extensionBuckets].map(([extension,bucket])=>({type:extension,extensions:[extension],...bucket,
    color:languageColorForFile(bucket.sample.file||'',a.colors)})).sort((left,right)=>right.count-left.count);
  const typeTotal=allExtensions.reduce((sum,item)=>sum+item.count,0)||1;
  const filePies:PieDatum[]=allExtensions.slice(0,5).map(item=>({key:item.type,label:item.type,count:item.count,
    percent:Math.round(item.count/typeTotal*100),color:item.color,selected:item.extensions.some(extension=>!a.hideExtensions.has(extension)),
    title:item.count.toLocaleString()+' '+item.type+' files · '+(item.count/typeTotal*100).toFixed(1)+'%',members:item.extensions}));
  const otherExtensions=allExtensions.slice(5);
  if(otherExtensions.length){
    const count=otherExtensions.reduce((sum,item)=>sum+item.count,0);
    filePies.push({key:'Other',label:'Other',count,percent:Math.round(count/typeTotal*100),color:a.colors.other,
      selected:otherExtensions.some(item=>item.extensions.some(extension=>!a.hideExtensions.has(extension))),
      title:count.toLocaleString()+' other files · '+(count/typeTotal*100).toFixed(1)+'%',members:otherExtensions.flatMap(item=>item.extensions)});
  }
  return <div className="cf-graph-controls">
    {a.summary}
    <input type="search" aria-label="Find on graph" placeholder="Find on graph" className="cf-search" value={query}
      onChange={e=>{search(e.target.value);more(24);}}/>
    {needle&&<div className="cf-found">
      {!found.length&&!symbols.length&&<small>No match. Try a filename or Entity.</small>}
      {found.slice(0,limit).map(n=><div className="cf-file" key={n.id}>
        {n.file&&<input type="checkbox" aria-label={'Check '+n.file} checked={a.checked.has(n.file)} onChange={()=>a.toggleFile(n.file!)}/>}
        <button className="dg-inline-button" style={{color:nodeColor(n,a.colors)}} onClick={()=>n.file?a.show(n.file):a.choose(n.id)}>{n.file||n.name}</button>
      </div>)}
      {symbols.slice(0,limit).map(n=><button className="cf-path dg-inline-button" key={n.id} onClick={()=>show(n)}>{n.name}<small>{n.file_path}</small></button>)}
      {Math.max(found.length,symbols.length)>limit&&<button className="dg-inline-button" onClick={()=>more(limit+40)}>Show more</button>}
    </div>}
    <small className="cf-pie-heading">FILE TYPES</small>
    {filePies.length?<PieSelector label="File types selector" center="files" items={filePies} toggle={item=>{
      const visible=item.members.some(extension=>!a.hideExtensions.has(extension));
      for(const extension of item.members)if((!a.hideExtensions.has(extension))===visible)a.toggleExtension(extension);
    }}/>:<small>No files for the checked Entity selection.</small>}
    <small>Click a file-type slice to show or hide those files.</small>
    {!!a.summaries.length&&<details className="cf-entity-choices" open>
      <summary>Entities · {a.selected.size} / {a.summaries.length}</summary>
      <Flags values={a.summaries.map(v=>v.name)} active={a.selected} set={a.onEntity}/>
    </details>}
    {!!nodeTypes.length&&<details className="cf-cbm-choices" open>
      <summary>CodeGraph node types · {nodeTypes.filter(type=>a.types.has(type)).length} / {nodeTypes.length}</summary>
      <Flags values={nodeTypes} active={a.types} set={a.setTypes}/>
    </details>}
    {!!relations.length&&<details className="cf-cbm-choices" open>
      <summary>CodeGraph edges · {relations.filter(relation=>a.relations.has(relation)).length} / {relations.length}</summary>
      <Flags values={relations} active={a.relations} set={a.setRelations}/>
    </details>}
    <div className="cf-line"><button type="button" className="dg-inline-button" onClick={a.resetSelection}>Reset selection</button></div>
    {a.range}
    <label className="cf-symbols">CodeGraph nodes per file <output>{!a.structure?'Off':a.density>=101?'All':a.density}</output>
      <input type="range" aria-label="CodeGraph nodes per file" min={0} max={101} value={a.structure?Math.min(101,a.density):0}
        onChange={ev=>{const n=ev.target.valueAsNumber;a.setStructure(n>0);if(n)a.setDensity(n===101?Infinity:n);}}/></label>
    <div className="cf-fields">
      <label>Files<select aria-label="Show files" value={a.mode} onChange={e=>a.setMode(e.target.value)}>
        {['All','Checked','Changed','Unchecked changes','Unchanged','Failed','Investigation'].map(s=><option key={s}>{s}</option>)}</select></label>
      <label>CodeGraph nodes for<select aria-label="CodeGraph nodes for" value={a.detailScope} onChange={e=>a.setDetailScope(e.target.value)}>
        {['Selected file','Checked files','Entity','Visible files'].map(v=><option key={v}>{v}</option>)}</select></label>
    </div>
    <div className="cf-flags">
      <Check label="Labels" on={a.labels} change={a.toggleLabels}/>
      <Check label="Follow agent" on={a.follow} change={()=>a.onFollow(!a.follow)}/>
      <Check label="Edges" on={a.showEdges} change={a.toggleEdges}/>
    </div>
    <div className="cf-filter-row">
      <details><summary>Nodes</summary>
        <div className="cf-flags"><Check label="Entities" on={a.showEntities} change={a.toggleEntities}/>
          <Check label="CodeGraph" on={a.curated} change={()=>a.onMembership(!a.curated,a.remaining)}/>
          <Check label="Remaining files" on={a.remaining} change={()=>a.onMembership(a.curated,!a.remaining)}/></div>
      </details>
      <details><summary>Relationships</summary>
        <div className="cf-flags"><Check label="Architecture" on={a.architecture} change={a.toggleArchitecture}/>
          <Check label="Documentation" on={a.documents} change={a.toggleDocuments}/></div>
        <small>CodeGraph categories</small>
        <div className="cf-flags">{a.categories.map(c=><Check key={c} label={c} on={!a.hidden.has(c)} change={()=>a.toggleCategory(c)}/>)}</div>
      </details>
    </div>
    <div className="cf-edit-tools">
      <button aria-pressed={a.pan} onClick={a.togglePan}>{a.pan?'Orbit':'Pan'}</button>
      <button onClick={a.toggleFreeze}>{a.freeze?'Resume':'Freeze'}</button>
      {a.onReturn&&<button onClick={a.onReturn}>Return to investigation</button>}
    </div>
    {a.error?<small className="cf-amber" role="alert">{a.error} <button className="dg-inline-button" onClick={a.retry}>Retry</button></small>:
      !a.ready?<small>{a.loading}</small>:a.structure&&<small>{a.lens.details.length} of {a.lens.available} symbols · {a.lens.edges.length} links</small>}
  </div>;
}
