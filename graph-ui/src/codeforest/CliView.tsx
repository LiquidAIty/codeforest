// Entity: Agent Integration
// Relationship: Renders public host progress and command activity with shared syntax colors.
import {useEffect,useMemo,useRef,type CSSProperties} from 'react';
import {MONACO_SYNTAX as C} from './editorPalette';

export type LiveWorkEntry={id:string;name:string;command:string;summary?:string;state:'running'|'complete'|'failed';
  startedAt:number|null;endedAt?:number;output:string;detail?:string;files?:string[];fileEffect?:'read'|'edit'};
export type LiveWorkMessageKind='reasoning'|'assistant'|'user'|'steering'|'context';
export type LiveWorkMessage={id:string;kind:LiveWorkMessageKind;title:string;text:string;at:number|null;streaming?:boolean;source?:string};
export type LiveWorkSnapshot={available:boolean;commands:LiveWorkEntry[];messages?:LiveWorkMessage[];active:number};
export type CommandToken={text:string;kind:'command'|'flag'|'path'|'string'|'number'|'operator'|'plain'};

const MESSAGE_LABEL:Record<LiveWorkMessageKind,string>={
  reasoning:'Reasoning summary',assistant:'Agent update',user:'Your message',steering:'Incoming instruction',context:'Context',
};

const time=(at:number|null|undefined)=>at?new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';

export type ToolActivityKind='read'|'search'|'edit'|'terminal'|'test'|'inspect'|'other';
const TOOL_TITLES:Record<string,string>={pwsh:'Pwsh',powershell:'Pwsh',bash:'Bash',shell:'Shell',terminal_send:'Terminal',
  cua_run_code:'Computer use',run_code:'Computer use',read:'Read file',read_file:'Read file',read_source:'Read source',
  grep:'Grep',glob:'Find files',search_cbm:'Search CodeGraph',search_graph:'Search graph',search_knowledge:'Search knowledge',
  edit:'Edit',write:'Write',apply_patch:'Edit',run_tests:'Test'};

/** Presentation-only grouping; the recorded tool name and execution record stay unchanged. */
export function toolActivityKind(name:string):ToolActivityKind{
  const id=name.toLowerCase();
  if(/grep|search|glob|find|locate/.test(id))return 'search';
  if(/edit|write|patch|delete|rename|create|replace/.test(id))return 'edit';
  if(/test|lint|build|check|verify/.test(id))return 'test';
  if(/depend|import|reference/.test(id))return 'inspect';
  if(/read|fetch|get_|inspect|view|open|document|entity/.test(id))return 'read';
  if(/shell|bash|pwsh|terminal|command|execute|run|code|cua/.test(id))return 'terminal';
  return 'other';
}
export function toolTitle(name:string){return TOOL_TITLES[name.toLowerCase()]||name.replaceAll('_',' ');}

/** Presentation-only shell token classes; this never changes or interprets the command. */
export function tokenizeCommand(command:string):CommandToken[]{
  const tokens:CommandToken[]=[];
  let i=0,expectCommand=true;
  const push=(text:string,kind:CommandToken['kind'])=>tokens.push({text,kind});
  while(i<command.length){
    const rest=command.slice(i);
    const ws=/^\s+/.exec(rest);
    if(ws){push(ws[0],'plain');i+=ws[0].length;continue;}
    const operator=/^(?:&&|\|\||\d?>>?|\d?>&\d|[|;<>])/.exec(rest);
    if(operator){push(operator[0],'operator');if(/^(?:&&|\|\||[|;])$/.test(operator[0]))expectCommand=true;i+=operator[0].length;continue;}
    const quote=command[i];if(quote==='"'||quote==="'"||quote==='`'){
      let end=i+1;while(end<command.length){if(command[end]==='\\'){end+=2;continue;}if(command[end]===quote){end++;break;}end++;}
      push(command.slice(i,end),'string');i=end;expectCommand=false;continue;
    }
    const word=/^[^\s|;&<>]+/.exec(rest)?.[0];
    if(!word){push(command[i],'plain');i++;expectCommand=false;continue;}
    const kind:CommandToken['kind']=expectCommand?'command':word.startsWith('-')?'flag':/[\\/]/.test(word)?'path':
      /^-?\d+(?:\.\d+)?$/.test(word)?'number':'plain';
    push(word,kind);expectCommand=false;i+=word.length;
  }
  return tokens;
}

function CommandText({command}:{command:string}){
  return <span className="cf-cli-command-text">{tokenizeCommand(command).map((token,index)=>
    <span key={index} className={'cf-cli-token is-'+token.kind}>{token.text}</span>)}</span>;
}

export default function CliView({live,goal}:{live?:LiveWorkSnapshot|null;goal?:{objective:string;phase:string}|null}){
  const commands=live?.commands||[];
  const messages=live?.messages||[];
  const scroller=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  const prompts=messages.filter(message=>message.kind==='user'||message.kind==='steering'||message.kind==='context');
  const progress=messages.filter(message=>message.kind==='reasoning'||message.kind==='assistant');
  const latestPrompt=[...prompts].reverse().find(message=>message.kind==='user'||message.kind==='steering');
  const activity=useMemo(()=>{
    const rows:Array<{key:string;at:number|null;order:number;message?:LiveWorkMessage;command?:LiveWorkEntry}>= [];
    progress.forEach((message,index)=>rows.push({key:'message:'+message.id,at:message.at,order:index,message}));
    commands.forEach((command,index)=>rows.push({key:'command:'+command.id,at:command.startedAt,order:progress.length+index,command}));
    return rows.sort((left,right)=>(left.at??Number.POSITIVE_INFINITY)-(right.at??Number.POSITIVE_INFINITY)||left.order-right.order);
  },[commands,progress]);
  useEffect(()=>{const node=scroller.current;if(node&&follow.current)node.scrollTop=node.scrollHeight;},[activity]);
  const syntax={
    '--cf-code':'#'+C.variable,'--cf-keyword':'#'+C.keyword,'--cf-string':'#'+C.string,
    '--cf-path':'#'+C.type,'--cf-number':'#'+C.number,'--cf-operator':'#'+C.operator,
    '--cf-delimiter':'#'+C.delimiter,
  } as CSSProperties;
  return <div className="cf-cli-view" data-testid="codeforest-cli" style={syntax}>
    {(goal||prompts.length>0)&&<details className="cf-cli-context">
      <summary>
        {goal?<><span>Goal</span><b>{goal.objective}</b><small>{goal.phase}</small></>:
          <><span>Your message</span><b>{latestPrompt?.title||MESSAGE_LABEL[latestPrompt?.kind||'user']}</b></>}
      </summary>
      {goal&&<p className="cf-cli-goal">{goal.objective} <small>{goal.phase}</small></p>}
      {prompts.map(message=><article key={message.id} className={'cf-cli-message is-'+message.kind}>
        <header><span>{message.source||MESSAGE_LABEL[message.kind]}</span>{message.at&&<small>{time(message.at)}</small>}</header>
        {message.title&&<h4>{message.title}</h4>}{message.text&&<p>{message.text}</p>}
      </article>)}
    </details>}
    <div ref={scroller} className="cf-cli-trajectory" aria-label="Coder activity" onScroll={event=>{
      const node=event.currentTarget;follow.current=node.scrollHeight-node.scrollTop-node.clientHeight<40;
    }}>
      {!activity.length&&<p className="cf-cli-empty">{live?.available?'No command has run in this session yet.':'No coder activity is connected to this view.'}</p>}
      {activity.map(row=>{
        if(row.message){
          const message=row.message;
          return <article key={row.key} className={'cf-cli-message is-'+message.kind}>
            <header>
              <span>{message.source||MESSAGE_LABEL[message.kind]}</span>
              {message.streaming&&<small>streaming</small>}
              {message.at&&<small>{time(message.at)}</small>}
            </header>
            {message.title&&<h4>{message.title}</h4>}
            {message.text&&<p>{message.text}</p>}
          </article>;
        }
        const command=row.command!;
          const elapsed=command.startedAt&&command.endedAt?Math.max(0,command.endedAt-command.startedAt):null;
          const description=command.summary||command.command;
          return <details key={row.key} className={'cf-cli-command is-'+command.state+' tool-'+toolActivityKind(command.name)} open={command.state==='failed'}>
            <summary>
              <span className="cf-cli-command-name">{toolTitle(command.name)}</span>
              {description&&<><span className="cf-cli-command-sep" aria-hidden="true"/><span className="cf-cli-command-summary">{description}</span></>}
              <small>{command.state==='running'?'running':command.endedAt?time(command.endedAt):command.state}
                {elapsed!==null?' · '+(elapsed<1000?elapsed+' ms':(elapsed/1000).toFixed(1)+' s'):''}</small>
            </summary>
            {command.command&&<pre className="cf-cli-command-input" aria-label="Tool arguments"><CommandText command={command.command}/></pre>}
            {command.detail&&<p className="cf-cli-command-detail">{command.detail}</p>}
            {command.output&&<pre>{command.output}</pre>}
          </details>;
      })}
    </div>
  </div>;
}
