// Entity: Relationship Exploration
// Relationship: Maps active read/write, review, new-file and verification state into graph indicator captions.
import type {GraphNode} from './graphModel';
import type {VerificationState} from './verification';

export type NodeIndicator={text:string;color:string};
export const STATUS_COLORS:Partial<Record<VerificationState,string>>={passed:'#81efac',failed:'#ff787c',running:'#65c5fc',stale:'#e7b063',incomplete:'#c8ad79'};
type IndicatorState={checked:Set<string>;inspected:Set<string>;fresh:Set<string>;writing:Set<string>;reading:Set<string>;written:Set<string>;newFiles:Set<string>;verification?:Record<string,VerificationState>};

export function nodeIndicators(state:IndicatorState,node:GraphNode):NodeIndicator[]{
  const file=node.file||'';
  if(!file)return [];
  const shown:NodeIndicator[]=[];
  if(state.writing.has(file))shown.push({text:'writing',color:'#ffca68'});
  const status=state.verification?.[node.id];
  if(status==='failed')shown.push({text:'failed test',color:STATUS_COLORS.failed!});
  else if(status==='running')shown.push({text:'tests running',color:STATUS_COLORS.running!});
  else if(status==='stale')shown.push({text:'stale test',color:STATUS_COLORS.stale!});
  else if(status==='incomplete')shown.push({text:'incomplete test',color:STATUS_COLORS.incomplete!});
  else if(status==='passed')shown.push({text:'passed test',color:STATUS_COLORS.passed!});
  if(state.reading.has(file))shown.push({text:'reading',color:'#8cf4f1'});
  if(state.written.has(file))shown.push({text:'written',color:'#81efac'});
  if(state.newFiles.has(file))shown.push({text:'new file',color:'#8cf4f1'});
  if(state.checked.has(file))shown.push({text:'checked',color:'#c190ff'});
  if(state.inspected.has(file))shown.push({text:'inspected',color:'#79befe'});
  if(state.fresh.has(file))shown.push({text:'saved',color:'#8cf4f1'});
  return shown;
}
