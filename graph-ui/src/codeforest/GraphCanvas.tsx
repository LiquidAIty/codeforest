// Entity: Relationship Exploration
// Relationship: Projects the canopy and its dependency elevations using the same orbit camera for picking and navigation.
// Entity: Verification Impact
// Relationship: Draws distinct rings for observed verification and possible downstream impact.
// Entity: Agent Integration
// Relationship: Reveals recent tool targets and their visible, verified graph connections.
import {useLayoutEffect,useRef} from 'react';
import {PerspectiveCamera,Vector3,Matrix4,MOUSE,Quaternion} from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {codeForestMaterial} from './engraphisMaterial';
import {EdgeExposure,overview} from './edgeExposure';
import {codeForestRiverLinks,createRelationshipRivers,planRelationshipRivers,sideDirection,type RiverLink,type RiverPaint,type RiverStroke} from './relationshipRivers';
import {FileLayout} from './fileLayout';
import {dependencyElevation,sideElevations} from './dependencyElevation';
import {fileNodeId,type CodeForest,type GraphNode} from './graphModel';
import type {CodeForestPrefs} from './codeforestPreferences';
import type {Lens,Projection,Detail} from './repositoryGraph';
import type {VerificationState} from './verification';
import {nodeIndicators,STATUS_COLORS as statusColor} from './graphIndicators';
import type {Compass} from './GraphNavigation';
import type {Neighborhood} from './relationships';
import {colorForLabel} from '../codegraph-galaxy/colors';

export type CameraFrame={eye:Vector3;target:Vector3;dx:number;dy:number};
export type CameraAction={id:number;file?:string;frame?:CameraFrame;kind:'fit'|'focus'|'home'|'in'|'out'|'close'|'top'|'front'|'side'|'perspective'|'neighborhood'|'restore'};
export type CanvasProps={
  indexedRivers:boolean;
  centerFile:React.RefObject<string|null>;compass:React.RefObject<Compass|null>;pose:React.RefObject<CameraFrame|null>;range:Neighborhood;
  onFrame:(id:string)=>void;onGesture:(frame:CameraFrame)=>void;
  sortBy:GraphOrder;colorBy:GraphColor;root:string;pan:boolean;projection:Projection; visible:CodeForest;lens:Lens; prefs:CodeForestPrefs; freeze:boolean;
  node:string|null; edge:string|null; symbol:number|null; camera:CameraAction|null;
  hasPlan:boolean;checked:Set<string>; inspected:Set<string>; changes:Set<string>; fresh:Set<string>; writing:Set<string>; reading:Set<string>; written:Set<string>; newFiles:Set<string>;
  verification?:Record<string,VerificationState>;flash:Set<string>;activity:ReadonlyMap<string,number>;
  onSelect:(id:string)=>void;onLink:(id:string)=>void;onDetail:(item:Detail)=>void;
  onBackground:()=>void;onManual:()=>void;
};
type Point={x:number;y:number;z:number;r:number};
type Hit=Point&{key:string;detail?:Detail;title:string};
type Segment={a:Point;b:Point;id:string;title:string};
type LabelHit={x:number;y:number;w:number;h:number;key:string;title:string};
export type GraphColor='Role'|'Language';
export type GraphOrder='Entity'|'Connections'|'File type';
function languageColorFor(file:string,colors:CodeForestPrefs['colors']){
  const name=file.split('/').at(-1)?.toLowerCase()||'';
  if(/\.(?:md|mdx|markdown)$/.test(name))return colors.markdown;
  if(/\.pyi?$/.test(name))return colors.python;
  if(/\.tsx$/.test(name))return colors.tsx;
  if(/\.(?:ts|mts|cts)$/.test(name))return colors.typescript;
  if(/\.(?:js|jsx|mjs|cjs)$/.test(name))return colors.js;
  if(/\.css$/.test(name))return colors.css;
  if(/\.html?$/.test(name))return colors.html;
  if(/\.jsonc?$/.test(name))return colors.json;
  if(/\.(?:ya?ml|toml|ini|cfg|conf)$/.test(name))return colors.config;
  return colors.other;
}
export function languageColorForFile(file:string,colors:CodeForestPrefs['colors']){
  return languageColorFor(file,colors);
}
export function nodeColor(node:GraphNode,colors:CodeForestPrefs['colors'],_by:GraphColor='Language'){
  if(node.kind==='entity')return colors.entity;
  if(node.file)return languageColorFor(node.file,colors);
  return node.fileType?languageColorFor('.'+node.fileType.toLowerCase(),colors):colors.other;
}
function surface(color:string,background:string){
  const image=document.createElement('canvas');image.width=image.height=96;
  const ctx=image.getContext('2d')!;
  codeForestMaterial.paintKnowledgeMaterial(ctx,48,48,39,{material_kind:'joined-cyber',material_role:'CODE_MATERIAL',color,material_surface:background});
  return image;
}
function install(canvas:HTMLCanvasElement,props:()=>CanvasProps) {
  const ctx=canvas.getContext('2d')!;
  const camera=new PerspectiveCamera(45,1,.1,50000);
  camera.position.set(725,520,1050);
  const controls=new OrbitControls(camera,canvas);
  controls.minDistance=16;controls.maxDistance=18000;
  controls.enableDamping=false;
  controls.zoomToCursor=true;
  controls.screenSpacePanning=true;
  const layout=new FileLayout();
  let groves:ReturnType<typeof dependencyElevation>|undefined;
  let rivers:ReturnType<typeof createRelationshipRivers>|null|undefined;
  let riverVisible:CodeForest|undefined, riverIndexed:boolean|undefined, riverNodeSize:number|undefined;
  let riverStrokes:RiverStroke[]=[];
  let routed=new Set<string>(), shared=new Set<string>();
  let elevations=new Map<string,number>();
  const spatialPosition=(id:string)=>{
    const point=layout.bodies.get(id)?.p;
    const y=elevations.get(id);
    return point&&y!==undefined?point.clone().setY(y):point;
  };
  const exposure=new EdgeExposure();
  const cameraKey='codeforest.camera.'+props().root;
  // Only view geometry survives a reload in this tab. No file or selection history.
  const remember=()=>{
    if(first)return;
    try{sessionStorage.setItem(cameraKey,[...camera.position.toArray(),...controls.target.toArray(),offsetX,offsetY].join(','));}catch{/* optional */}
  };
  const restore=()=>{
    try{
      const v=sessionStorage.getItem(cameraKey)?.split(',').map(Number);
      if(!v||![6,8].includes(v.length)||!v.every(Number.isFinite))return false;
      offsetX=v[6]||0;offsetY=v[7]||0;shiftView();
      camera.position.fromArray(v);controls.target.fromArray(v,3);controls.update();return true;
    }catch{return false;}
  };
  controls.addEventListener('end',remember);
  let offsetX=0,offsetY=0;
  let width=0,height=0,dirty=true,frame=0,first=true,actionId=-1;
  let order:GraphOrder|undefined,activeGraph:CodeForest|undefined, forceKey='', materials='';
  let samples=0,totalMs=0;
  let rippleAt=0,previousWalk:Neighborhood;
  let rippleLayer=0;
  let hits:Hit[]=[],lines:Segment[]=[];
  let labelHits:LabelHit[]=[];
  const sprites=new Map<string,HTMLCanvasElement>();
  const request=()=>{dirty=true;if(!frame)frame=requestAnimationFrame(draw);};
  const shiftView=()=>camera.setViewOffset(width,height,width*offsetX,height*offsetY,width,height);
  const resize=()=>{
    const nextWidth=canvas.clientWidth,nextHeight=canvas.clientHeight;
    if(!nextWidth||!nextHeight)return;
    const ratio=Math.min(devicePixelRatio||1,1.75);
    const nextPixelsWidth=Math.floor(nextWidth*ratio),nextPixelsHeight=Math.floor(nextHeight*ratio);
    if(width===nextWidth&&height===nextHeight&&canvas.width===nextPixelsWidth&&canvas.height===nextPixelsHeight)return;
    width=nextWidth;height=nextHeight;
    canvas.width=nextPixelsWidth;canvas.height=nextPixelsHeight;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    rivers?.resize(width,height,ratio);
    if(!first&&props().node&&(offsetX||offsetY))frameSpace();
    shiftView();request();
  };
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  controls.addEventListener('change',request);
  const capture=():CameraFrame=>({eye:camera.position.clone(),target:controls.target.clone(),dx:offsetX,dy:offsetY});
  const place=(v:CameraFrame)=>{
    camera.position.copy(v.eye);controls.target.copy(v.target);
    offsetX=v.dx;offsetY=v.dy;shiftView();controls.update();
  };
  let transition:{start:number;from:CameraFrame;to:CameraFrame}|null=null;
  let prior:CameraFrame|undefined, wheelAt=-Infinity;
  const manual=()=>{transition=null;props().onManual();};
  const wheel=()=>{
    if(performance.now()-wheelAt>320)props().onGesture(capture());
    wheelAt=performance.now();manual();
  };
  canvas.addEventListener('wheel',wheel,{passive:true,capture:true});
  let press:{x:number;y:number}|null=null,dragged=false;
  const down=(ev:PointerEvent)=>{transition=null;prior=capture();press={x:ev.clientX,y:ev.clientY};dragged=false;};
  const pick=(ev:MouseEvent)=>{
    const rect=canvas.getBoundingClientRect(),x=ev.clientX-rect.left,y=ev.clientY-rect.top;
    let closest:Hit|undefined,dist=Infinity;
    for(const h of hits){
      const d=Math.hypot(x-h.x,y-h.y);
      if(d<Math.max(5,h.r+2)&&d<dist){dist=d;closest=h;}
    }
    if(closest)return {hit:closest,title:closest.title};
    for(const label of labelHits){
      if(x>=label.x&&x<=label.x+label.w&&y>=label.y&&y<=label.y+label.h)
        return {hit:{x:label.x,y:label.y,z:0,r:0,key:label.key,title:label.title},title:label.title};
    }
    let segment:Segment|undefined;
    for(const s of lines){
      const vx=s.b.x-s.a.x,vy=s.b.y-s.a.y;
      const t=Math.min(1,Math.max(0,((x-s.a.x)*vx+(y-s.a.y)*vy)/(vx*vx+vy*vy||1)));
      const d=Math.hypot(s.a.x+t*vx-x,s.a.y+t*vy-y);
      if(d<3&&d<dist){dist=d;segment=s;}
    }
    return {segment,title:segment?.title||''};
  };
  let hovered='',hoverEdge='';
  const hover=(key='',title='',edge='')=>{
    if(hovered===key&&hoverEdge===edge){canvas.title=title;canvas.style.cursor=title?'pointer':'grab';return;}
    hovered=key;hoverEdge=edge;canvas.title=title;canvas.style.cursor=title?'pointer':'grab';request();
  };
  const leave=()=>hover();
  const move=(ev:PointerEvent)=>{
    if(press&&ev.buttons){
      if(!dragged&&Math.hypot(press.x-ev.clientX,press.y-ev.clientY)>4){dragged=true;leave();manual();if(prior)props().onGesture(prior);}
      return;
    }
    const item=pick(ev);hover(item.hit?.key,item.title,item.segment?.id);
  };
  let lastPicked='';
  const click=(ev:MouseEvent)=>{
    press=null;if(dragged)return;
    if(ev.detail===2&&lastPicked){leave();props().onFrame(lastPicked);return;}
    const item=pick(ev);
    lastPicked=item.hit?.detail?fileNodeId(item.hit.detail.file):item.hit?.key||'';
    leave();
    if(item.hit?.detail)props().onDetail(item.hit.detail);
    else if(item.hit)props().onSelect(item.hit.key);
    else if(item.segment)props().onLink(item.segment.id);
    else props().onBackground();
  };
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerleave',leave);
  canvas.addEventListener('wheel',leave,{passive:true});
  canvas.addEventListener('click',click);
  // Reserve the actual uncovered camera area, including the on-canvas navigation.
  function frameSpace(){
    const box=canvas.getBoundingClientRect();
    const panel=canvas.closest('.dg-workspace')?.querySelector('aside[data-open="true"]')?.getBoundingClientRect();
    const h=Math.max(50,height-76);
    let w=width,v=h,left=0,top=0;
    if(panel){
      const spaces=[
        [0,0,panel.left-box.left,h],[panel.right-box.left,0,box.right-panel.right,h],
        [0,0,width,panel.top-box.top],[0,panel.bottom-box.top,width,h-panel.bottom+box.top]
      ];
      const best=spaces.sort((a,b)=>Math.min(b[2],b[3])-Math.min(a[2],a[3]))[0];
      if(Math.min(best[2],best[3])>=85)[left,top,w,v]=best;
    }
    offsetX=Math.max(-.32,Math.min(.32,.5-(left+w/2)/width));
    offsetY=Math.max(-.32,Math.min(.32,.5-(top+v/2)/height));
    return Math.max(.12,Math.min(w,v)/height);
  }
  function fit(p:CanvasProps,action?:CameraAction){
    const axis=camera.position.clone().sub(controls.target).normalize();
    const kind=action?.kind, file=action?.file;
    const position=file && spatialPosition(file);
    if(action?.frame){place(action.frame);return;}
    if(kind==='in'||kind==='out'){
      camera.position.sub(controls.target).multiplyScalar(kind==='in'?.77:1.3).add(controls.target);
    }else if(kind==='top'||kind==='front'||kind==='side'||kind==='perspective'){
      const views={top:[0,1,.000001],front:[0,0,1],side:sideDirection.toArray(),perspective:[.85,.65,1]};
      const distance=controls.getDistance();
      axis.fromArray(views[kind]).normalize();
      camera.position.copy(controls.target).addScaledVector(axis,distance);
    }else if(position&&kind==='focus'){
      const distances=p.visible.links.flatMap(l=>{
        const other=l.source===file?l.target:l.target===file?l.source:null;
        const nearby=other&&spatialPosition(other);
        return nearby?[nearby.distanceTo(position)]:[];
      }).sort((a,b)=>a-b);
      const local=distances[Math.floor(distances.length*.4)]||65;
      const distance=Math.max(145,Math.min(340,local*2.65,controls.getDistance()));
      controls.target.copy(position);
      camera.position.copy(position).addScaledVector(axis,distance);
      frameSpace();
    }else{
      if(kind==='home')axis.set(0,0,1);
      let members=kind==='fit'?p.projection.graph.nodes:p.visible.nodes;
      if(kind==='neighborhood'&&file){
        const group=new Set([file]);
        for(const l of p.visible.links){
          if(l.source===file)group.add(l.target);
          if(l.target===file)group.add(l.source);
        }
        members=members.filter(n=>group.has(n.id));
      }
      const points=members.map(n=>spatialPosition(n.id)!);
      if(!points.length)return;
      const center=points.reduce((a,b)=>a.add(b),new Vector3()).divideScalar(points.length);
      const radius=points.reduce((r,v)=>Math.max(r,v.distanceTo(center)),52);
      const area=kind==='fit'||kind==='neighborhood'?frameSpace():Math.min(1,camera.aspect);
      if(!kind||kind==='home'||kind==='close')offsetX=offsetY=0;
      const distance=radius*1.06/Math.sin(camera.fov*Math.PI/360)/area;
      controls.target.copy(center);camera.position.copy(center).addScaledVector(axis,kind==='close'?Math.min(distance,Math.max(150,distance*.19)):distance);
    }
    shiftView();controls.update();
  }
  function navigate(p:CanvasProps,action:CameraAction){
    const from=capture();
    fit(p,action);
    if(action.kind==='restore'){transition=null;remember();return;}
    if(!p.prefs.transitions||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      transition=null;remember();return;
    }
    transition={start:performance.now(),from,to:capture()};
    place(from);
  }
  function animate(){
    if(!transition)return;
    const {from,to,start}=transition;
    const x=Math.min(1,(performance.now()-start)/300);
    if(x===1){transition=null;place(to);remember();return;}
    const t=x*x*(3-2*x);
    const eye=from.eye.clone().sub(from.target),end=to.eye.clone().sub(to.target);
    const radius=eye.length()*(1-t)+end.length()*t;
    const rotation=new Quaternion().setFromUnitVectors(eye.normalize(),end.normalize());
    const target=from.target.clone().lerp(to.target,t);
    eye.applyQuaternion(new Quaternion().slerp(rotation,t)).multiplyScalar(radius).add(target);
    place({eye,target,dx:from.dx+(to.dx-from.dx)*t,dy:from.dy+(to.dy-from.dy)*t});
    request();
  }
  const projected=new Vector3(),matrix=new Matrix4();
  function point(pos:Vector3,r:number):Point {
    projected.copy(pos).applyMatrix4(matrix);
    const scale=height*1.207/Math.max(15,camera.position.distanceTo(pos));
    return {x:(1+projected.x)*width/2,y:(1-projected.y)*height/2,z:projected.z,r:Math.max(1.35,Math.min(40,scale*r))};
  }
  const circle=(p:Point,r:number)=>{ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);};
  function draw(){
    frame=0;
    if(!dirty||!width||!height)return;
    dirty=false;
    const begin=performance.now();
    const state=props(), {prefs,projection,visible,lens}=state;
    controls.mouseButtons.LEFT=state.pan?MOUSE.PAN:MOUSE.ROTATE;
    const graphChanged=activeGraph!==projection.graph;
    const orderChanged=order!==state.sortBy;
    if(graphChanged||orderChanged){order=state.sortBy;layout.update(projection.graph,order);activeGraph=projection.graph;}
    if(graphChanged)groves=dependencyElevation(projection.graph,projection.elevationPairs);
    const nextForces=[prefs.attraction,prefs.repulsion].join('/');
    if(nextForces!==forceKey){forceKey=nextForces;layout.resume();}
    const moving=!state.freeze&&layout.step(prefs.attraction,prefs.repulsion);
    if(graphChanged||orderChanged||moving)riverVisible=undefined;
    if(groves&&(graphChanged||orderChanged||moving))elevations=sideElevations(groves,id=>layout.bodies.get(id)!.p.y);
    if(first&&visible.nodes.length){if(!restore())fit(state);first=false;}
    if(state.camera&&actionId!==state.camera.id){actionId=state.camera.id;leave();navigate(state,state.camera);}
    animate();
    camera.updateMatrixWorld();
    state.pose.current=capture();
    state.compass.current?.orient(camera.matrixWorldInverse);
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const nextMaterials=JSON.stringify([prefs.colors,prefs.background]);
    if(materials!==nextMaterials){materials=nextMaterials;sprites.clear();}
    hits=[];lines=[];labelHits=[];ctx.clearRect(0,0,width,height);
    const points=new Map<string,Point>(),detailPoints=new Map<number,Point>();
    const onScreen=(a:Point)=>a.z<1&&a.z>-1&&a.x>=-42&&a.x<width+42&&a.y>=-42&&a.y<height+42;
    for(const n of visible.nodes){
      const body=layout.bodies.get(n.id)!;
      const v=point(spatialPosition(n.id)!,body.radius*prefs.nodeSize/100);
      points.set(n.id,v);
      if(onScreen(v))hits.push({...v,key:n.id,title:n.file||n.name});
    }
    let best=Infinity;state.centerFile.current=null;
    for(const h of hits){
      if(projection.byId.get(h.key)?.kind!=='file')continue;
      const d=Math.hypot(h.x-width/2,h.y-height/2);
      if(d<best){best=d;state.centerFile.current=h.key;}
    }
    const direction=(a:Point,b:Point,color:string,thickness:number,arrow:number,alpha:number,dash:number[]|null=null,glow=false)=>{
      if(prefs.edgeOpacity<=0||a.z>=1||b.z>=1)return;
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(len<a.r+b.r||Math.max(a.x,b.x)<0||Math.min(a.x,b.x)>width||Math.max(a.y,b.y)<0||Math.min(a.y,b.y)>height)return;
      ctx.globalAlpha=alpha*prefs.edgeOpacity/100;
      ctx.strokeStyle=color;ctx.lineWidth=thickness;ctx.setLineDash(dash||[]);
      if(glow){ctx.shadowColor=color;ctx.shadowBlur=11;}
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      const size=arrow*prefs.markers/100;
      if(size>0&&len>a.r+b.r+size*2){
        const x=b.x-dx/len*(b.r+1),y=b.y-dy/len*(b.r+1);
        ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(x,y);
        ctx.lineTo(x-size*(dx-.52*dy)/len,y-size*(dy+.52*dx)/len);
        ctx.lineTo(x-size*(dx+.52*dy)/len,y-size*(dy-.52*dx)/len);ctx.fill();
      }
      if(glow){ctx.shadowBlur=0;ctx.shadowColor='transparent';}
    };
    const near=new Set<string>();
    if(hovered&&!hovered.startsWith('symbol:')&&!points.has(hovered))leave();
    const hot=hovered;
    const selected=hot?hovered:state.node&&points.has(state.node)?state.node:null;
    const focusEdge=hot?null:hoverEdge||state.edge;
    const focusSymbol=hot?(hovered.startsWith('symbol:')?Number(hovered.slice(7)):null):state.symbol;
    const range=state.range;
    const work=new Map<string,number>();
    const adjacentWork=new Map<string,number>();
    const workEdges=new Map<string,number>();
    const now=Date.now();
    let fading=false;
    for(const [id,until] of state.activity){
      const point=points.get(id);
      if(!point||range&&!range.nodes.has(id)||until<=now)continue;
      work.set(id,Math.min(1,(until-now)/2400));
      fading||=Number.isFinite(until);
    }
    if(work.size){
      const candidates=visible.links.flatMap(link=>{
        if(range&&!range.links.has(link.id))return [];
        const alpha=Math.max(work.get(link.source)||0,work.get(link.target)||0);
        if(!alpha)return [];
        const priority=link.kind==='code'||link.kind==='covers'||link.kind==='test'?3:
          link.kind==='structural'||link.kind==='import'?2:link.category==='Authored'?1:0;
        const other=work.has(link.source)?link.target:link.source;
        const point=points.get(other);
        return priority&&point&&onScreen(point)?[{link,other,alpha,priority}]:[];
      }).sort((a,b)=>b.priority-a.priority||b.alpha-a.alpha||b.link.relationship_strength-a.link.relationship_strength);
      for(const {link,other,alpha} of candidates){
        if(workEdges.size>=10)break;
        if(adjacentWork.has(other))continue;
        workEdges.set(link.id,alpha);
        adjacentWork.set(other,alpha);
      }
    }
    if(fading)request();
    if(range?.impact&&previousWalk!==range){
      rippleLayer=previousWalk?.impact===range.impact?0:1;
      rippleAt=performance.now();previousWalk=range;
    }
    const elapsed=performance.now()-rippleAt;
    const ripple=range?.impact&&prefs.transitions&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(ripple&&elapsed<Math.min(2000,range!.impact!.max*120+340))request();
    const livePulse=state.fresh.size>0&&prefs.transitions&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(livePulse)request();
    const beat=(performance.now()%1200)/1200;
    const dim=!!(hot||!range&&selected||focusEdge);
    const relate=!!(hot||!range||focusEdge);
    const nominalRadius=height*camera.projectionMatrix.elements[5]*3/Math.max(1,controls.getDistance());
    const tilt=Math.abs(camera.matrixWorldInverse.elements[6]);
    const riverBlend=Math.min(1,Math.max(0,(.999-tilt)/.22));
    const useRivers=!moving&&riverBlend>0&&prefs.edgeOpacity>0;
    if(useRivers&&rivers===undefined){
      try{
        rivers=createRelationshipRivers();
        rivers.resize(width,height,canvas.width/width);
      }catch{rivers=null;}
    }
    if(useRivers&&rivers&&(riverVisible!==visible||riverIndexed!==state.indexedRivers||riverNodeSize!==prefs.nodeSize)){
      const indexed=state.indexedRivers?projection.riverEvidence:[];
      riverStrokes=planRelationshipRivers(codeForestRiverLinks(visible,indexed,
        id=>spatialPosition(id)!,id=>layout.bodies.get(id)!.radius*prefs.nodeSize/100));
      routed=new Set(riverStrokes.flatMap(stroke=>stroke.members.map(member=>member.id)));
      shared=new Set(riverStrokes.filter(stroke=>stroke.trunk).flatMap(stroke=>stroke.members.map(member=>member.id)));
      rivers.setRoutes(riverStrokes);
      riverVisible=visible;
      riverIndexed=state.indexedRivers;
      riverNodeSize=prefs.nodeSize;
    }
    const riverFrame=useRivers&&rivers?riverBlend:0;
    const distant=overview(nominalRadius*.5)*riverFrame;
    const paints=new Map<string,RiverPaint>();
    if(exposure.reset(width,height,nominalRadius)&&prefs.edgeOpacity>0){
      for(const l of visible.links){
        const a=points.get(l.source),b=points.get(l.target);
        if(a&&b&&a.z<1&&b.z<1)exposure.add(a,b);
      }
    }
    for(const l of visible.links){
      const a=points.get(l.source),b=points.get(l.target);
      if(!a||!b||prefs.edgeOpacity===0||a.z>=1||b.z>=1)continue;
      const within=range?.links.has(l.id);
      if(range?.isolate&&!within)continue;
      const lit=l.id===focusEdge||((selected===l.source||selected===l.target)&&(relate||within));
      if(lit){near.add(l.source);near.add(l.target);}
      const step=range?.impact?.depth.get(l.source);
      const wave=!!(ripple&&within&&step!==undefined&&step>=rippleLayer&&elapsed>step*120&&elapsed<step*120+235);
      const pulse=(l.kind==='covers'||l.kind==='test')&&(state.flash.has(l.source)||state.flash.has(l.target));
      const strong=l.kind==='structural'||l.kind==='import';
      const failed=(l.kind==='covers'||l.kind==='test')&&
        (state.verification?.[l.source]==='failed'||state.verification?.[l.target]==='failed');
      const workAlpha=workEdges.get(l.id)||0;
      const priority=lit||pulse||wave||failed||workAlpha>0||!!(within&&range?.impact)||
        (state.inspected.has(l.source.slice(5))&&state.inspected.has(l.target.slice(5)));
      const fade=exposure.factor(a,b,l.relationship_strength,priority);
      const color=l.kind==='code'?prefs.colors.entity:l.kind==='doc'||l.kind==='reference'?prefs.colors.doc:l.kind==='skill'?prefs.colors.skill:l.kind==='test'||l.kind==='covers'?prefs.colors.test:l.material_color;
      const highlight=selected===l.source?'#8effcb':'#ffd58b';
      const impactColor=range?.impact&&within?(range.anchors.has(l.source)?'#ffa75c':'#eabe70'):color;
      const lineAlpha=lit||pulse?.98:dim?.014:range?within?.78:.009:strong?.17:l.kind==='code'?.19:.07;
      const throughRiver=riverFrame>0&&routed.has(l.id);
      const colorAtFocus=wave?'#ffe4ac':lit?highlight:pulse?'#adffdf':impactColor;
      if(throughRiver){
        const opacity=priority||within?Math.max(lineAlpha,workAlpha*.78):
          dim?.06:range?.009:shared.has(l.id)?.4:.4-.32*distant;
        paints.set(l.id,{opacity:opacity*riverFrame*prefs.edgeOpacity/100,
          color:focusEdge===l.id?'#eff7f7':priority||within?colorAtFocus:prefs.colors.river,
          width:focusEdge===l.id?Math.max(2,l.visual_width*1.6):l.visual_width*(selected?(lit?1.7:.35):1),
          arrow:prefs.markers>0});
      }
      const baseOpacity=Math.max(lineAlpha,workAlpha*.78)*fade;
      const secondary=!strong&&!priority&&!within&&!dim?1-distant*.92:1;
      if(!throughRiver||riverFrame<1)direction(a,b,colorAtFocus,wave?2.45:lit||pulse?1.65:Math.max(.45,l.visual_width*.56),
        lit?Math.max(7,l.directional_arrow_length):l.directional_arrow_length,
        baseOpacity*secondary*(throughRiver?1-riverFrame:1),l.line_dash,l.kind==='import');
      if(!throughRiver&&(!range||within||lit)&&(onScreen(a)||onScreen(b)))lines.push({a,b,id:l.id,title:l.hover_label});
    }
    if(rivers&&riverFrame){
      const paint=(link:RiverLink):RiverPaint=>{
        const existing=paints.get(link.id);
        if(existing)return existing;
        const source=link.from.node.id,target=link.to.node.id;
        const lit=selected===source||selected===target;
        const active=Math.max(work.get(source)||0,work.get(target)||0);
        const opacity=link.title?0:lit?.85:dim?.04:range?.02:shared.has(link.id)?.4:.4-.397*distant;
        return {opacity:Math.max(opacity,active*.52)*riverFrame*prefs.edgeOpacity/100,
          color:active?'#97dbb7':prefs.colors.river,width:link.width*(selected?(lit?1.7:.35):1),
          arrow:prefs.markers>0&&(lit||shared.has(link.id)||distant<.6)};
      };
      rivers.draw(camera,paint,dim?0:distant,prefs.riverThickness/100);
      ctx.globalAlpha=1;
      ctx.drawImage(rivers.canvas,0,0,width,height);
      for(const stroke of riverStrokes){
        const member=stroke.members.find(link=>link.id===focusEdge&&link.title)
          ||stroke.members.find(link=>link.title&&paint(link).opacity>0);
        if(!member?.title)continue;
        let a=point(stroke.path[0],0);
        for(let i=1;i<stroke.path.length;i++){
          const b=point(stroke.path[i],0);
          if(a.z<1&&b.z<1&&(onScreen(a)||onScreen(b)))lines.push({a,b,id:member.id,title:member.title});
          a=b;
        }
      }
    }
    const perFile=new Map<string,number>(),index=new Map<string,number>();
    for(const d of lens.details)perFile.set(d.file,(perFile.get(d.file)||0)+1);
    for(const d of lens.details){
      const host=points.get(fileNodeId(d.file));if(!host)continue;
      const i=index.get(d.file)||0;index.set(d.file,i+1);
      const count=perFile.get(d.file)!;
      const angle=i*2.39996+(d.node.label.charCodeAt(0)%5);
      const owner=layout.bodies.get(fileNodeId(d.file))!;
      const origin=spatialPosition(owner.id)!;
      const r=owner.radius+11+Math.sqrt(i+1)*Math.min(8,85/Math.sqrt(count));
      const z=2*((i+.5)/count)-1;
      const scale=r*Math.sqrt(1-z*z);
      const v=point(new Vector3(origin.x+scale*Math.cos(angle),origin.y+scale*Math.sin(angle),origin.z+z*r),2);
      v.r=state.symbol===d.id?5:Math.min(5,Math.max(2.6,v.r));
      detailPoints.set(d.id,v);
      if(onScreen(v))hits.push({...v,key:'symbol:'+d.id,detail:d,title:d.node.label+' · '+d.node.name+' · '+d.file});
    }
    const endpoint=(id:number)=>detailPoints.get(id)||points.get(fileNodeId(projection.owner.get(id)||''));
    for(const e of lens.edges){
      const a=endpoint(e.source),b=endpoint(e.target);
      if(!a||!b||a===b||!prefs.edgeOpacity)continue;
      const id='native:'+e.source+':'+e.type+':'+e.target;
      const key=(n:number)=>detailPoints.has(n)?'symbol:'+n:fileNodeId(projection.owner.get(n)||'');
      const lit=focusSymbol===e.source||focusSymbol===e.target||focusEdge===id||selected===key(e.source)||selected===key(e.target);
      if(lit){near.add(key(e.source));near.add(key(e.target));}
      const included=!range||[e.source,e.target].every(id=>range.nodes.has(fileNodeId(projection.owner.get(id)||'')));
      if(!included&&range?.isolate)continue;
      direction(a,b,lit?'#f7d79b':e.type==='CALLS'?'#89eac5':'#97bccc',lit?1.4:.8,lit?6:3,
        (lit?.92:dim||!included?.035:.48)*exposure.factor(a,b,.4,lit||!!(range?.impact&&included)));
      lines.push({a,b,id,title:e.type});
    }
    let opacity=1;
    const ring=(h:Point,extra:number,color:string,dashed=false)=>{
      ctx.globalAlpha=opacity;ctx.setLineDash(dashed?[3,2]:[]);circle(h,h.r+extra);
      ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.stroke();ctx.setLineDash([]);
    };
    const labels=[] as Hit[];
    const anchor=(node:GraphNode)=>node.kind==='entity'||node.etype==='Category';
    const emphasized=(h:Hit)=>h.key===selected||h.detail?.id===focusSymbol||near.has(h.key);
    hits.sort((a,b)=>Number(emphasized(a))-Number(emphasized(b))||b.z-a.z);
    for(const h of hits){
      const n=projection.byId.get(h.key);
      const key=h.detail?fileNodeId(h.detail.file):h.key;
      const muted=range&&!range.nodes.has(key)&&key!==selected;
      opacity=dim&&!emphasized(h)?(hot?.10:.24):muted&&!hot?.085:1;
      ctx.setLineDash([]);
      if(!n&&h.detail){
        ctx.globalAlpha=opacity;circle(h,h.r);ctx.fillStyle=colorForLabel(h.detail.node.label);ctx.fill();
        if(state.symbol===h.detail.id)ring(h,2,'#f3ae5f');
        if(emphasized(h)||!muted&&!dim&&lens.details.length<26)labels.push(h);
        continue;
      }
      if(!n)continue;
      const f=n.file||'';
      const color=nodeColor(n,prefs.colors,state.colorBy);
      const direct=work.get(n.id)||0, related=adjacentWork.get(n.id)||0;
      const checked=state.checked.has(f), changed=state.changes.has(f);
      ctx.globalAlpha=(.3+.7*prefs.illumination/100)*opacity;
      if(h.r<2.7){circle(h,h.r);ctx.fillStyle=color;ctx.fill();}
      else{
        if(!sprites.has(color))sprites.set(color,surface(color,prefs.background));
        const radius=h.r*1.23;
        ctx.drawImage(sprites.get(color)!,h.x-radius,h.y-radius,radius*2,radius*2);
      }
      if(n.curated&&h.r>=4)ring(h,.9,'rgba(246,211,134,.36)');
      if(checked||changed||state.inspected.has(f))ring(h,2,changed?(checked?'#4be4ee':state.hasPlan?'#ffb34a':'#87bfff'):checked?'#c190ff':'#79befe',checked&&!changed);
      const status=state.verification?.[n.id];
      if(status&&statusColor[status])ring(h,4.5,statusColor[status],status==='stale'||status==='incomplete');
      if(range?.impact&&!muted&&n.kind==='file'){
        const d=range.impact.depth.get(h.key);
        if(d!==undefined&&d>0)ring(h,7,range.direct.has(h.key)?'#ff9044':d<3?'#f4c46c':'#e2c087a8',!range.direct.has(h.key));
      }
      if(state.fresh.has(f)||state.flash.has(n.id)){
        ring(h,6,'#8cf4f1');
        if(livePulse)ring(h,6+beat*9,`rgba(140,244,241,${((1-beat)*.55).toFixed(2)})`);
      }
      if(state.writing.has(f))ring(h,8.5,'#ffca68');
      if(state.writing.has(f)&&state.fresh.has(f)&&livePulse)ring(h,8.5+beat*7,`rgba(255,202,104,${((1-beat)*.6).toFixed(2)})`);
      if(direct||related){
        const base=opacity;
        opacity=Math.max(direct,related*.65);
        ring(h,direct?5:3,direct?'#8cf4f1':color);
        opacity=base;
      }
      if(range?.anchors.has(n.id)&&!hot)ring(h,8,'#ffdb96',true);
      if(selected===n.id)ring(h,10,'#ff9a44');
      // Selection dims unrelated nodes, but zoomed names remain readable and keep
      // competing for label space instead of collapsing the graph to one caption.
      if(emphasized(h)||direct||related||!muted&&(prefs.showLabels||anchor(n)||h.r>=4||range&&range.nodes.size<=30))labels.push(h);
    }
    ctx.globalAlpha=1;ctx.font='500 '+prefs.labelSize+'px system-ui';ctx.textBaseline='middle';
    const score=(h:Hit)=>h.key===selected||h.detail?.id===focusSymbol?1000:
      (work.get(h.key)||0)>.12?300:near.has(h.key)?200:
      (adjacentWork.get(h.key)||0)>.12?150:h.detail?60:projection.byId.get(h.key)?.kind==='entity'?55+h.r:h.r;
    const occupied:LabelHit[]=[];
    const fits=(box:LabelHit)=>box.x>=2&&box.y>=2&&box.x+box.w<=width-2&&box.y+box.h<=height-2&&
      !occupied.some(b=>box.x<b.x+b.w+3&&box.x+box.w+3>b.x&&box.y<b.y+b.h+2&&box.y+box.h+2>b.y);
    const paint=(name:string,x:number,y:number)=>{
      ctx.strokeText(name,x,y);
      ctx.fillText(name,x,y);
    };
    for(const h of labels.sort((a,b)=>score(b)-score(a))){
      if(occupied.length>=prefs.labelDensity)break;
      const node=projection.byId.get(h.key);
      const name=h.detail?.node.name||node?.name||'';
      const direct=work.get(h.key)||0,related=adjacentWork.get(h.key)||0;
      const connected=emphasized(h)||direct>0||related>0||near.has(h.key);
      // Curved labels are focus-only: the hovered/selected node and its visible
      // connections. The rest of the graph keeps its readable straight labels.
      const curved=!!node&&h.r>=5&&connected;
      const size=curved?Math.min(prefs.labelSize,Math.max(10,h.r*.6+7)):prefs.labelSize;
      ctx.font='500 '+size+'px system-ui';
      const w=ctx.measureText(name).width;
      const alpha=Math.max(work.get(h.key)||0,adjacentWork.get(h.key)||0);
      const persistent=emphasized(h)||prefs.showLabels||curved;
      ctx.globalAlpha=persistent||!alpha?1:alpha;
      ctx.strokeStyle='rgba(7,13,15,.92)';ctx.lineWidth=3;
      ctx.fillStyle=curved?nodeColor(node,prefs.colors,state.colorBy):'#e5f6ec';
      if(curved){
        const half=w/2+4;
        const bend=Math.min(9,h.r*.5,w*.12);
        // The LiquidAIty label bows around the node and can flip above it when space is tight.
        const placement=[1,-1].map(side=>{
          const y=h.y+side*(h.r+size*.6+5);
          return {side,y,box:{x:h.x-half,y:y-size*.65+(side<0?-bend:0),w:2*half,h:size*1.3+bend,key:h.key,title:h.title}};
        }).find(({box})=>fits(box));
        if(placement){
          const {side,y,box}=placement;
          let left=-w/2;
          for(const glyph of name){
            const advance=ctx.measureText(glyph).width;
            const middle=left+advance/2, u=middle/half;
            ctx.save();
            ctx.translate(h.x+middle,y+side*bend*(1-u*u));
            ctx.rotate(Math.atan(-2*side*bend*u/half));
            paint(glyph,-advance/2,0);
            ctx.restore();
            left+=advance;
          }
          occupied.push(box);labelHits.push(box);
          continue;
        }
      }
      const x=Math.max(2,Math.min(width-w-2,h.x+h.r+5)),y=h.y;
      const box={x,y:y-size*.65,w,h:size*1.3,key:h.key,title:h.title};
      if(!fits(box))continue;
      occupied.push(box);paint(name,x,y);
      if(node)labelHits.push(box);
    }
    ctx.globalAlpha=1;
    ctx.font='700 8px system-ui';ctx.textBaseline='middle';
    for(const h of labels){
      const n=projection.byId.get(h.key);if(!n)continue;
      const shown=nodeIndicators(state,n);if(!shown.length)continue;
      const text=shown.map(item=>item.text).join(' · '),w=ctx.measureText(text).width;
      const x=Math.max(2,Math.min(width-w-2,h.x+h.r+5)),y=h.y+prefs.labelSize+6;
      const box={x:x-2,y:y-7,w:w+4,h:14,key:n.id,title:(n.file||n.name)+' · '+text};
      if(!fits(box))continue;
      ctx.strokeStyle='rgba(7,13,15,.92)';ctx.lineWidth=3;ctx.fillStyle=shown[0].color;
      paint(text,x,y);occupied.push(box);labelHits.push(box);
    }
    samples++;totalMs+=performance.now()-begin;
    const subject=selected&&layout.bodies.has(selected)?selected:visible.nodes[0]?.id;
    const location=subject&&spatialPosition(subject);
    canvas.setAttribute('aria-description', '3D perspective · '+visible.nodes.length+' nodes · '+(totalMs/samples).toFixed(1)+' ms/draw · camera '+camera.position.toArray().map(x=>x.toFixed(1)).join(', ')+' · '+(location?subject+' XYZ '+location.toArray().map(x=>x.toFixed(1)).join(', '):''));
    if(moving||livePulse)request();
  }
  resize();request();
  return {request,dispose:()=>{
    rivers?.dispose();
    cancelAnimationFrame(frame);observer.disconnect();controls.removeEventListener('change',request);controls.removeEventListener('end',remember);controls.dispose();
    canvas.removeEventListener('wheel',wheel,true);canvas.removeEventListener('pointerdown',down);
    canvas.removeEventListener('pointerleave',leave);canvas.removeEventListener('wheel',leave);
    canvas.removeEventListener('pointermove',move);canvas.removeEventListener('click',click);
  }};
}

export default function GraphCanvas(props:CanvasProps){
  const canvas=useRef<HTMLCanvasElement>(null);
  const latest=useRef(props);latest.current=props;
  const instance=useRef<ReturnType<typeof install>|null>(null);
  useLayoutEffect(()=>{
    instance.current=install(canvas.current!,()=>latest.current);
    return ()=>{instance.current?.dispose();instance.current=null;};
  },[]);
  useLayoutEffect(()=>{instance.current?.request();},[
    props.projection,props.visible,props.lens,props.prefs,props.root,props.sortBy,props.colorBy,props.pan,
    props.freeze,props.indexedRivers,props.range,props.node,props.edge,props.symbol,props.camera,props.hasPlan,
    props.checked,props.inspected,props.changes,props.fresh,props.activity,props.writing,props.reading,
    props.written,props.newFiles,props.flash,props.verification,
  ]);
  return <div className="dg-graph-host" data-testid="codeforest-graph-host">
    <canvas ref={canvas} aria-label="CodeForest canvas" style={{width:'100%',height:'100%',touchAction:'none'}}/>
  </div>;
}
