// Entity: Agent Integration
// Relationship: Projects displayed Harness activity and structured file actions into the shared Activity view.
import type {LiveWorkEntry, LiveWorkMessage, LiveWorkMessageKind, LiveWorkSnapshot} from '../../../../src/codeforest/CliView.ts';

function textBlocks(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((block: any) => {
    if (block?.type === 'text') return String(block.text || '');
    if (block?.type === 'image') return '[image]';
    if (block?.type === 'file') return '[file]';
    return block?.type ? '[' + String(block.type) + ']' : '';
  }).filter(Boolean).join('\n');
}

function commandOf(raw: string, name: string): string {
  if (!raw) return '';
  try {
    const args = JSON.parse(raw);
    if (args && typeof args === 'object') {
      if (typeof args.command === 'string') return args.command;
      if (typeof args.file_path === 'string') return args.file_path;
      if (typeof args.path === 'string') return args.path;
      if (typeof args.query === 'string') return args.query;
      if (typeof args.pattern === 'string') return args.pattern;
      if (typeof args.description === 'string' && name !== 'pwsh') return args.description;
    }
  } catch { /* Some tool arguments are partial while a call is running. */ }
  return raw;
}

function fileAction(raw:string,name:string):Pick<LiveWorkEntry,'files'|'fileEffect'>{
  const id=name.toLowerCase();
  const fileEffect=['read','read_file','read_source','grep','search','run_tests'].includes(id)?'read':
    ['edit','edit_file','write','write_file'].includes(id)?'edit':undefined;
  if(!fileEffect||!raw)return {};
  try{
    const args=JSON.parse(raw);
    const file=args?.file_path??args?.file??args?.path;
    const values=id==='run_tests'&&Array.isArray(args?.paths)?args.paths:[file];
    const files=values.filter((value:unknown):value is string=>typeof value==='string'&&value.length>0);
    return files.length?{files,fileEffect}:{};
  }catch{return {};}
}

function singleLine(value:string, limit=140):string{
  const line=value.replace(/\s+/g,' ').trim();
  return line.length>limit?line.slice(0,limit-1).trimEnd()+'…':line;
}
function summaryOf(raw:string,name:string):string{
  if(!raw)return '';
  try{
    const args=JSON.parse(raw);
    if(args&&typeof args==='object'){
      if(typeof args.description==='string'&&args.description.trim())return singleLine(args.description);
      for(const key of ['file_path','path','query','pattern'])if(typeof args[key]==='string'&&args[key].trim())return singleLine(args[key]);
      if(typeof args.command==='string'&&args.command.trim())return singleLine(args.command.split(/\r?\n/).find((line:string)=>line.trim())||'');
    }
  }catch{/* Partial arguments are normal while a call runs. */}
  return singleLine(commandOf(raw,name));
}

function readableMessage(text:string):{title:string;text:string}{
  const trimmed=text.trim();
  if(!trimmed)return {title:'',text:''};
  const lines=trimmed.split(/\r?\n/);
  const first=lines[0].trim();
  if(first.length>160)return {title:first.slice(0,157).trimEnd()+'…',text:trimmed.slice(160).trim()};
  return {title:first,text:lines.slice(1).join('\n').trim()};
}

function progressMessage(id:string,kind:LiveWorkMessageKind,raw:string,at?:number,source?:string,streaming?:boolean):LiveWorkMessage|null{
  const {title,text}=readableMessage(raw);
  if(!title&&!text)return null;
  return {id,kind,title,text,at:Number.isFinite(at)?Number(at):null,...(source?{source}:{}),...(streaming?{streaming:true}:{})};
}

/** Actual DSH messages/tool calls only: visible text, saved reasoning blocks and tool events. */
export function readTrajectoryWork(snapshot: any): LiveWorkSnapshot {
  if (!snapshot) return {available:false,commands:[],messages:[],active:0};
  const commands = new Map<string, LiveWorkEntry>();
  const messages:LiveWorkMessage[]=[];
  for (const node of snapshot.eventNodes || []) {
    if(node?.kind==='assistant'&&Array.isArray(node.blocks))for(let index=0;index<node.blocks.length;index++){
      const block=node.blocks[index];
      if(block?.kind==='text'||block?.kind==='reasoning'){
        const message=progressMessage('assistant:'+node.seq+':'+index,block.kind==='reasoning'?'reasoning':'assistant',String(block.text||''),node.time);
        if(message)messages.push(message);
      }
    }
    if(node?.kind==='user'||node?.kind==='steering'){
      const message=progressMessage(node.kind+':'+node.seq,node.kind,textBlocks(node.content),node.time);
      if(message)messages.push(message);
    }
    if(node?.kind==='context'){
      const producer=node.producer as {title?:unknown;label?:unknown;name?:unknown}|undefined;
      const source=[producer?.title,producer?.label,producer?.name].find(value=>typeof value==='string'&&value) as string|undefined;
      const message=progressMessage('context:'+node.seq,'context',textBlocks(node.content),node.time,source);
      if(message)messages.push(message);
    }
    if (node?.kind !== 'tool-result') continue;
    const raw = node.call?.argsRaw || '';
    const name = String(node.name || node.call?.name || 'tool');
    commands.set(String(node.callId), {
      id:String(node.callId), name, command:commandOf(raw, name), summary:summaryOf(raw,name),
      state:node.isError ? 'failed' : 'complete',
      startedAt:Number.isFinite(node.callTime) ? node.callTime : null,
      endedAt:Number.isFinite(node.time) ? node.time : undefined,
      output:textBlocks(node.content),...fileAction(raw,name),
    });
  }
  if(Array.isArray(snapshot.partial?.blocks))for(let index=0;index<snapshot.partial.blocks.length;index++){
    const block=snapshot.partial.blocks[index];
    if(block?.kind==='text'||block?.kind==='reasoning'){
      const message=progressMessage('partial:'+snapshot.partial.step+':'+index,block.kind==='reasoning'?'reasoning':'assistant',String(block.text||''),undefined,undefined,true);
      if(message)messages.push(message);
    }
  }
  for (const call of snapshot.runningCalls || []) {
    const id = String(call?.callId || '');
    if (!id || commands.has(id)) continue;
    const raw = call?.argsRaw || '';
    const name = String(call?.name || 'tool');
    commands.set(id, {
      id, name, command:commandOf(raw, name), state:'running',
      summary:summaryOf(raw,name),
      startedAt:Number.isFinite(call?.time) ? call.time : null,
      output:'',...fileAction(raw,name),
      ...(call?.phase === 'preparing' ? {detail:'Preparing tool call'} : {}),
    });
  }
  const ordered = [...commands.values()].sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0)).slice(-160);
  return {available:true,commands:ordered,messages,active:ordered.filter(command => command.state === 'running').length};
}
