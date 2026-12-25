// Entity: Relationship Exploration
// Relationship: Calculates shortest file distances and applies stable strength bounds without changing the graph layout.
// Entity: Verification Impact
// Relationship: Traverses reverse dependencies from implementations and direct failure associations while keeping contextual tests outside hop counts.
import type {CodeForest,GraphLink,GraphNode} from './graphModel';

export type Direction='incoming'|'outgoing'|'both';
export type Bounds=[number,number|null];
export type AnchorGroup='selected'|'checked'|'modified'|'failures'|'files';
export type Filters={
  mode:'depth'|'strength'|'impact'; direction:Direction; depth:Bounds; strength:Bounds; impact:Bounds;
  unrestricted:boolean; isolate:boolean; architecture:boolean; documents:boolean; showTests:boolean;
};
export const initialFilters:Filters={
  mode:'depth',direction:'both',depth:[0,1],strength:[0,1],impact:[0,2],unrestricted:true,
  isolate:false,architecture:false,documents:false,showTests:true,
};
export type Step={from:string;to:string;edge:GraphLink};
const implementation=(n?:GraphNode)=>n?.kind==='file';
const relation=(e:GraphLink)=>e.kind==='covers'?'Test association':e.nativeTypes?.join(' / ')||e.category||e.predicate;
export function pathways(g:CodeForest, direction:Direction,architecture:boolean,documents:boolean,types:Set<string>,impact=false){
  const byId=new Map(g.nodes.map(n=>[n.id,n]));
  const adjacency=new Map<string,Step[]>(),tests=new Map<string,Step[]>();
  function add(from:string,to:string,edge:GraphLink,map=adjacency){
    const group=map.get(from)||[];
    group.push({from,to,edge});map.set(from,group);
  }
  const links:GraphLink[]=[];
  for(const e of g.links){
    const a=byId.get(e.source),b=byId.get(e.target);
    if(!a||!b)continue;
    const structural=e.kind==='structural'||e.kind==='import';
    if(structural&&e.nativeTypes&&!e.nativeTypes.some(t=>types.has(t)))continue;
    if(impact){
      if((structural||e.kind==='covers')&&a.kind==='test'&&implementation(b)){
        add(a.id,b.id,e);add(b.id,a.id,e,tests);
      }else if(structural&&implementation(a)&&implementation(b)){
        add(b.id,a.id,e);
      }else continue;
    }else{
      if(!structural&&!(e.kind==='code'||e.kind==='test'||e.kind==='covers'?architecture:documents))continue;
      if(direction!=='incoming')add(e.source,e.target,e);
      if(direction!=='outgoing')add(e.target,e.source,e);
    }
    links.push(e);
  }
  return {adjacency,links,direction,byId,tests,impact};
}

// Every anchor enters at zero. Visiting each file once gives the shortest unweighted distance.
export function distances(paths:ReturnType<typeof pathways>,anchors:Set<string>){
  const queue=[...anchors];
  const depth=new Map(queue.map(id=>[id,0])),previous=new Map<string,Step>();
  const levels=new Map<number,number>();
  let max=0;
  for(let i=0;i<queue.length;i++){
    const id=queue[i],d=depth.get(id)!;
    levels.set(d,(levels.get(d)||0)+1);
    for(const step of paths.adjacency.get(id)||[]){
      if(depth.has(step.to))continue;
      max=d+1;
      queue.push(step.to);depth.set(step.to,max);previous.set(step.to,step);
    }
  }
  return {depth,max,anchors,previous,levels};
}
export type Walk=ReturnType<typeof distances>;
export function pathTo(walk:Walk,id:string){
  const steps:Step[]=[];
  for(let step=walk.previous.get(id);step;step=walk.previous.get(step.from))steps.push(step);
  return steps.reverse().map(step=>({from:step.from,to:step.to,via:relation(step.edge),evidence:step.edge.evidence?.[0]||step.edge.hover_label}));
}
export function neighborhood(paths:ReturnType<typeof pathways>,walk:Walk,filter:Filters){
  if(filter.unrestricted||(!walk.anchors.size&&filter.mode!=='strength'))return null;
  const nodes=new Set(walk.anchors),links=new Set<string>();
  const [low,high]=filter[filter.mode];
  const within=(v:number)=>v>=low&&v<=(high??Infinity);
  if(filter.mode!=='strength')for(const [id,d] of walk.depth)if(within(d))nodes.add(id);
  const direct=new Set<string>(),entities=new Set<string>(),tests=new Set<string>(),implementations=new Set<string>();
  if(filter.mode==='impact'){
    for(const id of [...nodes]){
      const n=paths.byId.get(id);
      if(n?.kind==='test'){tests.add(id);continue;}
      if(!implementation(n))continue;
      implementations.add(id);
      for(const name of n?.entities||[])entities.add(name);
      for(const step of paths.tests.get(id)||[]){
        tests.add(step.to);
        if(walk.anchors.has(step.to))direct.add(id);
        if(filter.showTests){nodes.add(step.to);links.add(step.edge.id);}
      }
    }
  }
  for(const edge of paths.links){
    if(filter.mode==='strength'){
      if(!within(edge.relationship_strength))continue;
      nodes.add(edge.source);nodes.add(edge.target);
    }else{
      if(!nodes.has(edge.source)||!nodes.has(edge.target))continue;
      const a=walk.depth.get(edge.source),b=walk.depth.get(edge.target);
      if(a===undefined||b===undefined)continue;
      if(filter.mode==='impact'){
        if(paths.byId.get(edge.source)?.kind==='test'?b!==a+1:a!==b+1)continue;
      }else if(paths.direction==='incoming'?a<b:paths.direction==='outgoing'&&a>b)continue;
    }
    links.add(edge.id);
  }
  return {nodes,links,anchors:walk.anchors,isolate:filter.isolate,tests,entities,direct,implementations,
    impact:filter.mode==='impact'?walk:null};
}
export type Neighborhood=ReturnType<typeof neighborhood>;
