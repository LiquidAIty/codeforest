// Entity: Relationship Exploration
// Relationship: Settles files in three dimensions around Entity or type groups while retaining their structural springs.
import { Vector3 } from 'three';
import type { CodeForest, GraphNode } from './graphModel';

export type Particle={ id:string; p:Vector3; v:Vector3; home:Vector3; radius:number; mass:number; anchor:boolean };
type Spring={ a:Particle;b:Particle; rest:number; strength:number };
function seed(key:string) {
  let h=2166136261;
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619);
  return (h>>>0)/4294967296;
}
function offset(key:string, radius:number) {
  const phi=seed(key+'-phi')*Math.PI*2, z=seed('z-'+key)*2-1, r=radius*Math.sqrt(1-z*z);
  return new Vector3(Math.cos(phi)*r,Math.sin(phi)*r,z*radius*.74);
}
export function radius(n:GraphNode) {
  const weight=n.nodeImportance?.value??n.visual_size_weight??.25;
  return n.kind==='entity'?10+6*weight:2.7+6.8*Math.sqrt(weight);
}
export class FileLayout {
  readonly bodies=new Map<string,Particle>();
  private springs:Spring[]=[];
  private alpha=1;
  private signature='';
  update(graph:CodeForest,order:'Entity'|'Connections'|'File type'='Entity') {
    const signature=order+';'+graph.nodes.map(n=>n.id).join('|')+';'+graph.links.map(l=>l.id+':'+l.relationship_strength).join('|');
    if(signature===this.signature)return;
    const cold=!this.signature;
    this.signature=signature;
    const ids=new Set(graph.nodes.map(n=>n.id));
    for(const id of this.bodies.keys())if(!ids.has(id))this.bodies.delete(id);
    const anchors=new Map<string,Vector3>();
    const degree=new Map<string,number>();
    if(order==='Connections')for(const link of graph.links){
      for(const id of [link.source,link.target])degree.set(id,(degree.get(id)||0)+1);
    }
    const entities=graph.nodes.filter(n=>n.kind==='entity').sort((a,b)=>
      (degree.get(b.id)||0)-(degree.get(a.id)||0)||a.name.localeCompare(b.name));
    const extent=Math.max(110,Math.sqrt(entities.length)*65);
    entities.forEach((n,i)=>{
      const t=i*2.399963, r=extent*Math.sqrt((i+.5)/entities.length);
      anchors.set(n.name,new Vector3(r*Math.cos(t),r*Math.sin(t),(seed(n.id)-.5)*extent*1.5));
    });
    const parent=new Map<string,string>();
    for(const l of graph.links)if(l.kind==='folder')parent.set(l.target,l.source);
    for (const n of graph.nodes) {
      const anchor=n.kind==='entity';
      const memberships=(n.entities||[]).filter(e=>anchors.has(e));
      const center=anchor?anchors.get(n.name)!.clone():new Vector3();
      if(!anchor&&order==='File type'){
        center.copy(offset(n.fileType||n.kind,extent*1.25));
      }else if(!anchor&&memberships.length){
        for(const name of memberships)center.add(anchors.get(name)!);
        center.divideScalar(memberships.length);
        // A shared file is pulled toward all owners, with its first authored home breaking ties.
        center.lerp(anchors.get(memberships[0])!, .42);
      }else if(!anchor){
        const folder=n.file?.split('/').slice(0,2).join('/')||n.id;
        center.copy(offset(parent.get(n.id)||folder,extent*1.32));
      }
      if(order==='Connections'&&!anchor)center.multiplyScalar(1/Math.sqrt(1+(degree.get(n.id)||0)/6));
      const body=this.bodies.get(n.id);
      const r=radius(n);
      if(body){body.radius=r;body.home.copy(center);continue;}
      const p=center.clone().add(offset(n.id,anchor?1:28+64*seed(n.id)));
      this.bodies.set(n.id,{id:n.id,p,v:new Vector3(),home:center,radius:r,mass:anchor?3:1+r/10,anchor});
    }
    this.springs=graph.links.flatMap(l=>{
      const a=this.bodies.get(l.source),b=this.bodies.get(l.target);
      if(!a||!b||a===b)return [];
      const strength=l.kind==='structural'?l.spring_strength*.019:
        l.kind==='code'?.024:l.kind==='covers'?.015:l.kind==='test'?.003:l.category==='Text overlap'?0:.0014;
      return strength?[{a,b,rest:l.kind==='code'?35:l.rest_length*.62,strength}]:[];
    });
    this.alpha=cold?1:.24;
  }
  resume(){this.alpha=.85;}
  step(attraction:number,repulsion:number) {
    if(this.alpha<.008)return false;
    const cells=new Map<number,Particle[]>();
    const key=(x:number,y:number,z:number)=>x+y*4096+z*16777216;
    const d=new Vector3();
    for(const body of this.bodies.values()){
      const {p,v,home,anchor}=body;
      v.addScaledVector(d.subVectors(home,p),anchor?.16:.014);
      const x=Math.floor(p.x/32),y=Math.floor(p.y/32),z=Math.floor(p.z/32);
      for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
        const near=cells.get(key(i,j,k));if(!near)continue;
        for(const other of near){
          const len=Math.max(.01,d.subVectors(p,other.p).length());
          const gap=(body.radius+other.radius+5)*1.45;
          if(len>Math.max(gap,32))continue;
          const force=Math.min(5,repulsion/100*(.16*Math.max(0,gap-len)+25/(len*len+1)))/len;
          v.addScaledVector(d,force/body.mass);other.v.addScaledVector(d,-force/other.mass);
        }
      }
      const index=key(x,y,z);const list=cells.get(index)||[];list.push(body);cells.set(index,list);
    }
    for(const {a,b,rest,strength} of this.springs){
      const len=Math.max(.01,d.subVectors(b.p,a.p).length());
      const force=Math.min(1.8,(len-rest)*strength*attraction/100)/len;
      a.v.addScaledVector(d,force/a.mass);b.v.addScaledVector(d,-force/b.mass);
    }
    for(const b of this.bodies.values()){
      b.v.multiplyScalar(.65).clampLength(0,7);
      b.p.addScaledVector(b.v,this.alpha);
    }
    this.alpha*=.958;
    return true;
  }
}
