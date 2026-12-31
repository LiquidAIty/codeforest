// Entity: Relationship Exploration
// Relationship: Adapts the LiquidAIty knowledge range handles and five-way compass to the active worktree's relationship distances.
import {useImperativeHandle,useRef,useState,type Ref} from 'react';
import type {Matrix4} from 'three';
import type {CameraAction} from './GraphCanvas';
import type {Filters} from './relationships';
import {sideDirection} from './relationshipRivers';

export type Compass={orient:(matrix:Matrix4)=>void};
type Go=(kind:CameraAction['kind'])=>void;
function Orientation({compass,go}:{compass:Ref<Compass>;go:Go}){
  const [perspective,setPerspective]=useState('');
  const previous=useRef('');
  useImperativeHandle(compass,()=>({orient(matrix){
    const m=matrix.elements;
    const side=m[2]*sideDirection.x+m[6]*sideDirection.y+m[10]*sideDirection.z;
    const view=m[6]>.999?'top':side>.999?'side':'';
    if(view!==previous.current){previous.current=view;setPerspective(view);}
  }}),[]);
  return (
      <div className="knowledge-navigation-compass" role="group" aria-label="Graph navigation controls">
        <button type="button" data-position="north" aria-label="Zoom in" onClick={() => go('in')}>+</button>
        <button type="button" data-position="west" aria-label="Top"
          aria-pressed={perspective === 'top'} onClick={() => go('top')}>T</button>
        <button type="button" data-position="center" aria-label="Fit view" onClick={() => go('fit')}>
          <span className="knowledge-compass-fit" aria-hidden="true" />
        </button>
        <button type="button" data-position="east" aria-label="Side" title="Side"
          aria-pressed={perspective === 'side'} onClick={() => go('side')}>S</button>
        <button type="button" data-position="south" aria-label="Zoom out" onClick={() => go('out')}>−</button>
      </div>
  );
}

function rangeValues(value:Filters,update:(patch:Partial<Filters>)=>void,maximum:number){
  const strength=value.mode==='strength',max=strength?100:Math.max(4,maximum)+1,scale=strength?100:1;
  const bounds=value[value.mode];
  const start=Math.min(Math.round(bounds[0]*scale),strength?max:max-1);
  const end=bounds[1]===null?max:Math.min(Math.round(bounds[1]*scale),strength?max:max-1);
  const set=(a:number,b:number)=>update({unrestricted:false,[value.mode]:[a/scale,!strength&&b===max?null:b/scale]});
  const top=(index:number)=>(max-index)*100/max;
  const describe=(index:number)=>strength?index+'%':index===max?'All':String(index);
  const title=value.mode==='depth'?'Depth':strength?'Strength':'Impact';
  return {strength,max,start,end,set,top,describe,title};
}

export function InspectorRange({value,update,maximum}:{value:Filters;update:(patch:Partial<Filters>)=>void;maximum:number}){
  const {strength,max,start,end,set,describe,title}=rangeValues(value,update,maximum);
  return <div className="cf-dual" role="group" aria-label="Graph range">
    <div className="cf-range-label"><select aria-label="Range" value={value.mode} onChange={event=>update({mode:event.target.value as Filters['mode'],unrestricted:false})}>
      <option value="depth">Depth</option><option value="strength">Strength</option><option value="impact">Impact</option>
    </select>
    <output>{value.unrestricted?'All':describe(start)+' – '+describe(end)}</output>
    <button type="button" className="dg-inline-button" onClick={()=>update({unrestricted:true})}>Reset</button></div>
    <div className="cf-bounds" style={{background:'linear-gradient(to right,#789a9e40 '+start/max*100+'%,#93eac1 '+start/max*100+'% '+end/max*100+'%,#789a9e40 '+end/max*100+'%)'}}>
      <input type="range" min={0} max={max} value={start} aria-label={title+' from'} aria-valuetext={describe(start)}
        style={{zIndex:start===end&&start>0?2:0}} onChange={e=>set(Math.min(strength?max:max-1,end,e.target.valueAsNumber),end)}/>
      <input type="range" min={0} max={max} value={end} aria-label={title+' to'} aria-valuetext={describe(end)}
        onChange={e=>set(start,Math.max(start,e.target.valueAsNumber))}/>
    </div>
  </div>;
}

export default function GraphNavigation({compass,go,value,update,maximum,ticks}:{
  compass:Ref<Compass>;go:Go;value:Filters;update:(settings:Partial<Filters>)=>void;maximum:number;ticks:Map<number,number>;
}){
  const {strength,max,start,end,set,top,describe,title}=rangeValues(value,update,maximum);
  const drag=useRef<{y:number;start:number;end:number;size:number}|null>(null);
  const marks=[];
  for(let i=0;i<=max;i+=Math.max(1,Math.ceil(max/100))){
    const count=ticks.get(i)||0;
    marks.push(<i key={i} data-activity={count?'think':'ordinary'} className={count>1?'active-tick':undefined}
      style={{top:top(i)+'%'}} title={describe(i)+(count?' · '+count+' files':'')}/>);
  }
  return <div className="knowledge-viewport-tools" data-wall-grip="">
    <div className="knowledge-range" role="group" aria-label="Relationship range" title={title+' '+describe(start)+'–'+describe(end)+' · double-click to clear'}
      onDoubleClick={()=>update({unrestricted:true})}>
      <div className="knowledge-range-track" onPointerDown={e=>{
        if(e.target!==e.currentTarget)return;
        const r=e.currentTarget.getBoundingClientRect();
        const n=Math.max(0,Math.min(max,Math.round((r.bottom-6-e.clientY)*max/(r.height-12))));
        if(Math.abs(n-start)<Math.abs(n-end))set(Math.min(n,end,strength?max:max-1),end);
        else set(start,Math.max(start,n));
      }} onPointerMove={e=>{
        const d=drag.current;if(!d)return;
        const delta=Math.max(-d.start,Math.min(max-d.end,Math.round((d.y-e.clientY)*max/d.size)));
        set(d.start+delta,d.end+delta);
      }} onLostPointerCapture={()=>{drag.current=null;}}>
        <div className="knowledge-range-ticks" aria-hidden="true">{marks}
          <span className="knowledge-range-band" style={{top:top(end)+'%',bottom:(100-top(start))+'%'}} onPointerDown={e=>{
            drag.current={y:e.clientY,start,end,size:e.currentTarget.parentElement!.clientHeight};
            e.currentTarget.setPointerCapture(e.pointerId);
          }}/>
        </div>
        <input type="range" min={0} max={max} value={start} aria-label={title+' minimum'} aria-orientation="vertical" aria-valuetext={describe(start)}
          style={{zIndex:start===end&&end>max/2?3:1}}
          onChange={e=>set(Math.min(strength?max:max-1,end,e.target.valueAsNumber),end)}/>
        <input type="range" min={0} max={max} value={end} aria-label={title+' maximum'} aria-orientation="vertical" aria-valuetext={describe(end)}
          style={{zIndex:2}} onChange={e=>set(start,Math.max(start,e.target.valueAsNumber))}/>
      </div>
    </div>
    <Orientation compass={compass} go={go}/>
  </div>;
}
