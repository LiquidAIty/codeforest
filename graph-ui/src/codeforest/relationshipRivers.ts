// Entity: Relationship Exploration
// Relationship: Paints LiquidAIty's Relationship Rivers over CodeForest's existing three-dimensional coordinates.
// Source: LiquidAIty client/src/components/knowledge/knowledgeGraphWebGL.ts
import {
  DoubleSide, InstancedBufferAttribute, Mesh, MeshBasicMaterial, PerspectiveCamera,
  QuadraticBezierCurve3, Scene, Shape, ShapeGeometry, Vector3, WebGLRenderer,
} from 'three';
import {Line2} from 'three/addons/lines/Line2.js';
import {LineGeometry} from 'three/addons/lines/LineGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {branchCurve,riverWidthAt,selectRiverTrunks,type RiverRouteCache} from './relationshipRiverRoutes';
import type {CodeForest} from './graphModel';

export const sideDirection = new Vector3(1,.14,.24).normalize();
const riverKey=(source:string,target:string)=>JSON.stringify([source,target]);
const strokeScale=1.4;
const trunkScale=1.15;
const arrowScale=1.55;
// Engraphis captureDepthScene uses PRESETS.custom.curve and 0.82 * linkw
// when a relationship has no provider-supplied material settings.
const captureBend=.1;
const captureWidth=.82;
const codeGraphLayerColor='#60d995';

type Endpoint={node:{id:string;radius:number};mesh:{position:Vector3}};
export type RiverLink={
  id:string;from:Endpoint;to:Endpoint;color:string;width:number;arrowLength:number;
  planeBend:number;bend:number;records:string[];arrowPosition:number;title?:string;family:string;
};
type Arrow={start:Vector3;tip:Vector3};
export type RiverStroke={
  path:Vector3[];members:RiverLink[];width:number;trunk:boolean;startCap:boolean;endCap:boolean;
  arrow?:Arrow;
};

export function riverEndpoint(id:string,position:Vector3,radius:number):Endpoint {
  // Knowledge uses XY for the canopy and Z for elevation. CodeForest uses XZ and Y.
  return {node:{id,radius},mesh:{position:new Vector3(position.x,-position.z,position.y)}};
}
const toWorld=(v:Vector3)=>new Vector3(v.x,v.z,-v.y);

export function codeForestRiverLinks(
  visible:CodeForest,indexed:Array<[string,string,'CALLS'|'IMPORTS']>,position:(id:string)=>Vector3,
  radius:(id:string)=>number,
) {
  const endpoints=new Map<string,Endpoint>();
  const visibleIds=new Set(visible.nodes.map(node=>node.id));
  const endpoint=(id:string)=>{
    let value=endpoints.get(id);
    if(!value){value=riverEndpoint(id,position(id),radius(id));endpoints.set(id,value);}
    return value;
  };
  const pairs=new Set<string>();
  const parallel=new Map<string,number>();
  const links:RiverLink[]=[];
  const append=(source:string,target:string,options:Omit<RiverLink,'from'|'to'|'planeBend'|'bend'|'records'>)=>{
    const key=JSON.stringify([source,target,options.family]);
    const pair=source<target?riverKey(source,target):riverKey(target,source);
    const index=parallel.get(pair)??0;
    parallel.set(pair,index+1);
    const bend=(index%2?1:-1)*(source<target?1:-1)*Math.min(8,3*Math.ceil(index/2));
    pairs.add(key);
    links.push({...options,from:endpoint(source),to:endpoint(target),planeBend:captureBend,bend,records:[key]});
  };
  for(const link of visible.links){
    if(link.kind!=='import'&&link.kind!=='structural')continue;
    const family=link.kind==='import'?'IMPORTS':link.nativeTypes?.slice().sort().join('|')||'structural';
    append(link.source,link.target,{id:link.id,title:link.hover_label,color:link.material_color,
      width:link.visual_width,arrowLength:link.directional_arrow_length,arrowPosition:link.directional_arrow_rel_pos,family});
    if(link.nativeTypes?.includes('CALLS'))pairs.add(JSON.stringify([link.source,link.target,'CALLS']));
  }
  for(const [source,target,family] of indexed){
    const id=JSON.stringify([source,target,family]);
    if(!visibleIds.has(source)||!visibleIds.has(target)||pairs.has(id))continue;
    append(source,target,{id,color:codeGraphLayerColor,width:captureWidth,arrowLength:3,arrowPosition:.9,family});
  }
  return links;
}

export function planRelationshipRivers(links:RiverLink[],cache?:RiverRouteCache):RiverStroke[]{
  const trunks=selectRiverTrunks(links,0,cache);
  const joins=new Map(trunks.flatMap(trunk=>trunk.members.map(member=>[member.id,trunk] as const)));
  const strokes:RiverStroke[]=trunks.map(trunk=>{
    const tip=trunk.path[0].clone().addScaledVector(trunk.heading,-trunk.leader.arrowLength);
    const start=tip.clone().addScaledVector(trunk.heading,trunk.leader.arrowLength*arrowScale);
    return {
      path:trunk.path.map(toWorld),members:trunk.members,width:trunk.width,trunk:true,
      startCap:!trunk.incoming,endCap:false,
      arrow:trunk.incoming?{start:toWorld(start),tip:toWorld(tip)}:undefined,
    };
  });
  for(const link of links){
    const join=joins.get(link.id);
    const from=link.from.mesh.position,to=link.to.mesh.position;
    const middle=from.clone().lerp(to,.5);
    middle.x-=(to.y-from.y)*link.planeBend;
    middle.y+=(to.x-from.x)*link.planeBend;
    if(link.bend){
      const perpendicular=new Vector3(from.y-to.y,to.x-from.x,0);
      if(!perpendicular.lengthSq())perpendicular.set(1,0,0);
      middle.addScaledVector(perpendicular.normalize(),link.bend);
    }
    const curve=join?branchCurve(join.incoming?from:to,join.junction,join.tangent,join.incoming):
      new QuadraticBezierCurve3(from,middle,to);
    const divisions=join?24:link.planeBend||link.bend?16:1;
    curve.arcLengthDivisions=divisions===1?1:32;
    const length=curve.getLength();
    const start=join&&!join.incoming?0:link.from.node.radius;
    const end=length-(join?.incoming?0:link.to.node.radius);
    if(!Number.isFinite(length)||end<=start)continue;
    const at=(distance:number)=>toWorld(curve.getPointAt(Math.min(1,distance/length)));
    const path=Array.from({length:divisions+1},(_,i)=>
      at(start+(end-start)*i/divisions));
    const tip=start+link.arrowLength+(end-start-link.arrowLength)*link.arrowPosition;
    const arrow=!join?.incoming&&link.arrowLength>0&&end-start>=link.arrowLength?{
      start:at(Math.max(start,tip-link.arrowLength*arrowScale)),
      tip:at(tip),
    }:undefined;
    strokes.push({path,members:[link],width:link.width,trunk:false,
      startCap:!join||join.incoming,endCap:!join||!join.incoming,arrow});
  }
  return strokes;
}

function relationshipMaterial() {
  const wire=new LineMaterial({transparent:true,depthWrite:false});
  wire.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 pathCaps;\nvarying vec2 vPathCaps;\n'
      +shader.vertexShader.replace('void main() {','void main() {\nvPathCaps = pathCaps.xy;')
        .replace('offset *= linewidth;','offset *= linewidth * (position.y < 0.5 ? pathCaps.z : pathCaps.w);');
    shader.fragmentShader='varying vec2 vPathCaps;\n'+shader.fragmentShader.replace(
      'gl_FragColor = vec4( diffuseColor.rgb, alpha );',
      `// Round the two ends without stacking transparent caps at every sample.
      if ((vUv.y < -1.0 && vPathCaps.x < 0.5) || (vUv.y > 1.0 && vPathCaps.y < 0.5)) discard;
      float across = abs(vUv.x);
      float highlight = 1.0 - smoothstep(0.0, 0.7, across);
      float feather = clamp(fwidth(vUv.x), 0.12, 0.38);
      float coverage = 1.0 - smoothstep(0.91 - feather, 0.91, across);
      gl_FragColor = vec4(mix(diffuseColor.rgb, vec3(1.0), highlight * 0.08), alpha * coverage);`,
    );
  };
  return wire;
}

export type RiverPaint={opacity:number;width:number;color:string;arrow:boolean};

export function createRelationshipRivers() {
  const canvas=document.createElement('canvas');
  const renderer=new WebGLRenderer({canvas,alpha:true,antialias:true});
  const scene=new Scene();
  const arrowShape=new Shape().moveTo(0,.5).lineTo(-1/3.2,-.5).lineTo(0,-.3).lineTo(1/3.2,-.5).closePath();
  const arrowGeometry=new ShapeGeometry(arrowShape);
  const axis=new Vector3(),side=new Vector3(),normal=new Vector3(),up=new Vector3();
  const arrows=new Map<RiverStroke,Mesh<ShapeGeometry,MeshBasicMaterial>>();
  const lines=new Map<RiverStroke,Line2>();
  function clear(){
    for(const line of lines.values()){
      line.geometry.dispose();line.material.dispose();
    }
    for(const arrow of arrows.values())arrow.material.dispose();
    scene.clear();lines.clear();arrows.clear();
  }
  return {
    canvas,
    resize(width:number,height:number,ratio:number){
      renderer.setPixelRatio(ratio);renderer.setSize(width,height,false);
    },
    setRoutes(strokes:RiverStroke[]){
      clear();
      for(const stroke of strokes){
        const geometry=new LineGeometry().setPositions(stroke.path.flatMap(p=>p.toArray()));
        const count=stroke.path.length-1;
        const caps=new InstancedBufferAttribute(new Float32Array(count*4).fill(1),4);
        geometry.setAttribute('pathCaps',caps);
        for(let i=0;i<count;i++)caps.setXY(i,i===0&&stroke.startCap?1:0,i===count-1&&stroke.endCap?1:0);
        const line=new Line2(geometry,relationshipMaterial());
        lines.set(stroke,line);scene.add(line);
        if(stroke.arrow){
          const arrow=new Mesh(arrowGeometry,new MeshBasicMaterial({side:DoubleSide,transparent:true,depthWrite:false}));
          arrows.set(stroke,arrow);scene.add(arrow);
        }
      }
    },
    draw(camera:PerspectiveCamera,paint:(link:RiverLink)=>RiverPaint,overview:number,thickness:number){
      normal.set(0,0,1).applyQuaternion(camera.quaternion);
      for(const [stroke,line] of lines){
        const leader=stroke.members.reduce((a,b)=>a.width>=b.width?a:b);
        const main=paint(leader);
        const paints=stroke.members.map(paint);
        line.visible=paints.some(value=>value.opacity>0);
        const opacity=Math.max(...paints.map(value=>value.opacity));
        const width=strokeScale*(stroke.trunk?stroke.width*trunkScale*(1+.5*overview):main.width);
        const sharedWeight=stroke.width/Math.max(...stroke.members.map(member=>member.width));
        const overviewOpacity=stroke.trunk?Math.min(1,Math.max(.16,(sharedWeight-1)*1.2)):.19;
        const strokeOpacity=opacity*(1-overview*(1-overviewOpacity));
        line.material.color.set(main.color);
        line.material.opacity=strokeOpacity;
        line.material.linewidth=width*thickness;
        if(stroke.trunk){
          const endScale=Math.min(1,Math.max(...paints.map(value=>value.width))*strokeScale/width);
          const caps=line.geometry.getAttribute('pathCaps');
          if(line.userData.endScale!==endScale){
            line.userData.endScale=endScale;
            for(let i=0;i<caps.count;i++){
              caps.setZ(i,riverWidthAt(i/caps.count,1,endScale));
              caps.setW(i,riverWidthAt((i+1)/caps.count,1,endScale));
            }
            caps.needsUpdate=true;
          }
        }
        const arrow=arrows.get(stroke);
        if(!arrow||!stroke.arrow)continue;
        arrow.visible=line.visible&&paints.some(value=>value.arrow);
        if(!arrow.visible)continue;
        axis.subVectors(stroke.arrow.tip,stroke.arrow.start);
        side.crossVectors(axis,normal);
        const span=side.length();
        if(!span){arrow.visible=false;continue;}
        side.normalize();up.crossVectors(normal,side);
        arrow.matrix.makeBasis(side,up,normal).scale(arrow.scale.set(span,span,span));
        arrow.matrix.setPosition(arrow.position.copy(stroke.arrow.start).lerp(stroke.arrow.tip,.5));
        arrow.matrixAutoUpdate=false;arrow.matrixWorldNeedsUpdate=true;
        arrow.material.color.set(main.color);arrow.material.opacity=strokeOpacity;
      }
      renderer.render(scene,camera);
    },
    dispose(){clear();arrowGeometry.dispose();renderer.dispose();renderer.forceContextLoss();},
  };
}
