// Entity: Relationship Exploration
// Relationship: Estimates local projected line occupancy to reduce edge accumulation at overview scale.
type XY={x:number;y:number};
const cell=48;

// Convert a typical node's camera-relative projected radius to a continuous mix.
// Close inspection is exactly the original paint. No repository-size cutoffs.
export function overview(radiusPixels:number){
  const t=Math.max(0,Math.min(1,(9-radiusPixels)/7));
  return t*t*(3-2*t);
}
export class EdgeExposure{
  private cols=0;
  private rows=0;
  private field=new Float32Array(0);
  private mix=0;
  reset(width:number,height:number,radiusPixels:number){
    this.mix=overview(radiusPixels);
    if(!this.mix)return false;
    this.cols=Math.ceil(width/cell)+3;this.rows=Math.ceil(height/cell)+3;
    const size=this.cols*this.rows;
    if(this.field.length<size)this.field=new Float32Array(size);
    else this.field.fill(0,0,size);
    return true;
  }
  // Bilinear deposit and lookup make cell boundaries continuous during camera motion.
  private at(x:number,y:number,weight:number){
    const u=x/cell+1,v=y/cell+1,i=Math.floor(u),j=Math.floor(v);
    if(i<0||i>=this.cols-1||j<0||j>=this.rows-1)return 0;
    const k=j*this.cols+i,p=u-i,q=v-j,n=this.cols,a=this.field;
    if(weight){
      a[k]+=weight*(1-p)*(1-q);a[k+1]+=weight*p*(1-q);
      a[k+n]+=weight*(1-p)*q;a[k+n+1]+=weight*p*q;
      return 0;
    }
    return ((1-p)*a[k]+p*a[k+1])*(1-q)+((1-p)*a[k+n]+p*a[k+n+1])*q;
  }
  add(a:XY,b:XY){
    const dx=b.x-a.x,dy=b.y-a.y;
    const mass=Math.min(1.5,Math.sqrt(dx*dx+dy*dy)/(cell*4));
    for(let i=1;i<8;i+=2)this.at(a.x+dx*i/8,a.y+dy*i/8,mass);
  }
  factor(a:XY,b:XY,strength:number,priority=false){
    if(priority||!this.mix)return 1;
    const dx=b.x-a.x,dy=b.y-a.y;
    const count=(this.at(a.x+dx*.2,a.y+dy*.2,0)+2*this.at(a.x+dx*.5,a.y+dy*.5,0)+this.at(a.x+dx*.8,a.y+dy*.8,0))*.25;
    const importance=Math.max(0,Math.min(1,strength));
    const scale=(.84+.16*importance)/Math.sqrt(1+Math.max(0,count-3)*(.058-.045*importance));
    return 1-this.mix*(1-scale);
  }
}
