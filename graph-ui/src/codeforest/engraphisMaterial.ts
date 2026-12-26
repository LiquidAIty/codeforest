// Entity: Agent Integration
// Relationship: Uses CodeForest's material painter without replacing the host's graph renderer.
import {previousEngraphis} from './engraphisSnapshot';
import '../vendor/engraphis/engraphis-graph.js';

type Painter = {paintKnowledgeMaterial:(context:CanvasRenderingContext2D,x:number,y:number,r:number,node:unknown)=>boolean};
const scope=window as Window & {EngraphisGraph?:Painter};
export const codeForestMaterial=scope.EngraphisGraph!;
if(previousEngraphis===undefined)delete scope.EngraphisGraph;
else scope.EngraphisGraph=previousEngraphis as Painter;
