// Entity: Agent Integration
// Relationship: Renders public host progress and command activity with shared syntax colors.
import {Fragment,useEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {MONACO_SYNTAX as C} from './editorPalette';
import {baseName} from './graphModel';

export type LiveWorkEntry={id:string;name:string;command:string;summary?:string;state:'running'|'complete'|'failed';
  startedAt:number|null;endedAt?:number;output:string;detail?:string;files?:string[];fileEffect?:'read'|'edit';source?:string};
export type LiveWorkMessageKind='reasoning'|'assistant'|'user'|'steering'|'context';
export type LiveWorkMessage={id:string;kind:LiveWorkMessageKind;title:string;text:string;at:number|null;streaming?:boolean;source?:string};
export type LiveWorkSnapshot={available:boolean;commands:LiveWorkEntry[];messages?:LiveWorkMessage[];active:number};
export type CommandToken={text:string;kind:'command'|'flag'|'path'|'string'|'number'|'operator'|'plain'};
export type CodeToken={text:string;kind:'plain'|'comment'|'string'|'keyword'|'number'|'type'|'operator'|'delimiter'};

const MESSAGE_LABEL:Record<LiveWorkMessageKind,string>={
  reasoning:'',assistant:'',user:'Your message',steering:'Incoming instruction',context:'Context',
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

const CODE_TOKEN=/(\/\/[^\n]*|(?:^|(?<=\s))#[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|interface|type|enum|implements|public|private|protected|readonly|static|as|void|yield|delete|def|lambda|pass|elif|except|raise|match|select|then|fi|done|echo|set|param|foreach|begin|end|using|namespace|struct|record|module|require|include|true|false|null|undefined|None|True|False)\b)|(\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b)|(\b[A-Z][A-Za-z0-9_]*\b)|(=>|===|!==|==|!=|<=|>=|\?\?|&&|\|\||\+=|-=|\*=|\/=|[+\-*\/%=<>!&|?])|([{}()[\];,.])/g;

/** Presentation-only syntax classes for code blocks in activity messages. */
export function tokenizeCode(code:string):CodeToken[]{
  const tokens:CodeToken[]=[];let cursor=0;
  for(const match of code.matchAll(CODE_TOKEN)){
    const index=match.index??0;
    if(index>cursor)tokens.push({text:code.slice(cursor,index),kind:'plain'});
    const kind:CodeToken['kind']=match[1]?'comment':match[2]?'string':match[3]?'keyword':match[4]?'number':match[5]?'type':match[6]?'operator':'delimiter';
    tokens.push({text:match[0],kind});cursor=index+match[0].length;
  }
  if(cursor<code.length)tokens.push({text:code.slice(cursor),kind:'plain'});
  return tokens;
}
export function detectCodeLanguage(code:string){
  const value=code.trim();
  if(/^[\[{]/.test(value)&&/"[^"\n]+"\s*:/.test(value))return 'json';
  if(/\b(?:def|elif|None|True|False)\b/.test(value))return 'python';
  if(/\b(?:const|let|function|interface|type|import|export)\b/.test(value))return 'typescript';
  if(/^\s*(?:Get|Set|New|Write|Invoke|Select)-[A-Z]/m.test(value))return 'powershell';
  return 'text';
}
/** Wraps an un-fenced JSON-like object or array so model progress is readable without editing its text. */
export function normalizeActivityText(text:string){
  const source=text.replace(/\r\n?/g,'\n');
  if(source.includes('```'))return source;
  const lines=source.split('\n'),out:string[]=[];
  for(let i=0;i<lines.length;i++){
    const trimmed=lines[i].trim();
    if(trimmed==='{'||trimmed==='['){
      const close=trimmed==='{'?'}':']';
      let end=i+1;
      while(end<lines.length&&lines[end].trim()!==close&&!lines[end].trim().startsWith(close+',')&&!lines[end].trim().startsWith(close+';'))end++;
      if(end<lines.length&&end-i>=2&&lines.slice(i+1,end).some(line=>/["':]|=>/.test(line))){
        out.push('```json',...lines.slice(i,end+1),'```');i=end;continue;
      }
    }
    out.push(lines[i]);
  }
  return out.join('\n');
}
function CodeTokens({code}:{code:string}){
  const tokens=useMemo(()=>tokenizeCode(code),[code]);
  return <>{tokens.map((token,index)=>
    <span key={index} className={'cf-code-token is-'+token.kind}>{token.text}</span>)}</>;
}
function CodeBlock({code,language}:{code:string;language:string}){
  return <code className="cf-cli-code" data-language={language}><CodeTokens code={code}/></code>;
}
function MessageBody({text}:{text:string}){
  const markdown=useMemo(()=>normalizeActivityText(text),[text]);
  return <div className="cf-cli-message-body"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    code:({className,children})=>{
      const raw=String(children).replace(/\n$/,'');
      const language=/^language-([\w+#.-]+)$/.exec(className||'')?.[1];
      if(!language&&!raw.includes('\n'))return <code className="cf-cli-inline-code"><CodeTokens code={raw}/></code>;
      return <CodeBlock code={raw} language={language||detectCodeLanguage(raw)}/>;
    },
  }}>{markdown}</ReactMarkdown></div>;
}

export default function CliView({live,goal,goalDetail,fileAction}:{live?:LiveWorkSnapshot|null;goal?:{objective:string;phase:string}|null;goalDetail?:ReactNode;
  fileAction?:(file:string)=>(()=>void)|undefined}){
  const commands=live?.commands||[];
  const messages=live?.messages||[];
  const scroller=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  const prompts=messages.filter(message=>message.kind==='user'||message.kind==='steering'||message.kind==='context');
  const progress=messages.filter(message=>message.kind==='reasoning'||message.kind==='assistant');
  const [requestTab,setRequestTab]=useState<'input'|'goal'|null>(null);
  const shownRequestTab=requestTab||(goal&&!prompts.length?'goal':'input');
  const activity=useMemo(()=>{
    const rows:Array<{key:string;at:number|null;order:number;message?:LiveWorkMessage;command?:LiveWorkEntry;showSource?:boolean}>= [];
    progress.forEach((message,index)=>rows.push({key:'message:'+message.id,at:message.at,order:index,message}));
    commands.forEach((command,index)=>rows.push({key:'command:'+command.id,at:command.startedAt,order:progress.length+index,command}));
    rows.sort((left,right)=>(left.at??Number.POSITIVE_INFINITY)-(right.at??Number.POSITIVE_INFINITY)||left.order-right.order);
    // One source caption per run of blocks. Repeating the same session title on
    // every message and command is noise, not information.
    let previousSource='';
    for(const row of rows){
      const source=row.message?.source||row.command?.source||'';
      row.showSource=!!source&&source!==previousSource;
      previousSource=source;
    }
    return rows;
  },[commands,progress]);
  const promptLabels=useMemo(()=>{
    let previous='';
    return prompts.map(message=>{
      const label=message.source||MESSAGE_LABEL[message.kind]||'';
      const show=!!label&&label!==previous;
      previous=label;
      return show?label:'';
    });
  },[prompts]);
  useEffect(()=>{const node=scroller.current;if(node&&follow.current)node.scrollTop=node.scrollHeight;},[activity]);
  const syntax={
    '--cf-code':'#'+C.variable,'--cf-keyword':'#'+C.keyword,'--cf-string':'#'+C.string,
    '--cf-path':'#'+C.type,'--cf-number':'#'+C.number,'--cf-operator':'#'+C.operator,
    '--cf-delimiter':'#'+C.delimiter,'--cf-comment':'#'+C.comment,
  } as CSSProperties;
  return <div className="cf-cli-view" data-testid="codeforest-cli" style={syntax}>
    {(goal||prompts.length>0)&&<details className="cf-cli-context">
      <summary>
        <span>Requests</span><b>{prompts.length} input{prompts.length===1?'':'s'}{goal?' · native Goal':''}</b>
      </summary>
      <div role="tablist" aria-label="Activity request">
        <button type="button" role="tab" aria-selected={shownRequestTab==='input'} onClick={()=>setRequestTab('input')}>Input</button>
        {goal&&<button type="button" role="tab" aria-selected={shownRequestTab==='goal'} onClick={()=>setRequestTab('goal')}>Goal</button>}
      </div>
      <div role="tabpanel" aria-label="Input" hidden={shownRequestTab!=='input'}>
        {prompts.length?prompts.map((message,index)=><article key={message.id} className={'cf-cli-message is-'+message.kind}>
          <header>{promptLabels[index]&&<span>{promptLabels[index]}</span>}{message.at&&<small>{time(message.at)}</small>}</header>
          {message.title&&<h4>{message.title}</h4>}{message.text&&<MessageBody text={message.text}/>}
        </article>):<p className="cf-cli-empty">No user or agent input is attached to this view.</p>}
      </div>
      {goal&&<div role="tabpanel" aria-label="Goal" hidden={shownRequestTab!=='goal'}>
        {goalDetail||<p className="cf-cli-goal">{goal.objective} <small>{goal.phase}</small></p>}
      </div>}
    </details>}
    <div ref={scroller} className="cf-cli-trajectory" aria-label="Coder activity" onScroll={event=>{
      const node=event.currentTarget;follow.current=node.scrollHeight-node.scrollTop-node.clientHeight<40;
    }}>
      {!activity.length&&<p className="cf-cli-empty">{live?.available?'No command has run in this session yet.':'No coder activity is connected to this view.'}</p>}
      {activity.map(row=>{
        if(row.message){
          const message=row.message;
          return <article key={row.key} className={'cf-cli-message is-'+message.kind}>
            {(message.at||message.streaming||row.showSource)&&<header>
              {row.showSource&&<span>{message.source}</span>}
              {message.at&&<small>{time(message.at)}</small>}
              {message.streaming&&<small>streaming</small>}
            </header>}
            {message.title&&<h4>{message.title}</h4>}
            {message.text&&<MessageBody text={message.text}/>}
          </article>;
        }
        const command=row.command!;
          const elapsed=command.startedAt&&command.endedAt?Math.max(0,command.endedAt-command.startedAt):null;
          const file=command.files?.length===1?command.files[0]:null;
          const openFile=file?fileAction?.(file):undefined;
          const description=file?baseName(file.replaceAll('\\','/')):command.summary||command.command;
          const duration=elapsed===null?null:elapsed<1000?elapsed+' ms':(elapsed/1000).toFixed(1)+' s';
          const status=command.state==='running'?'Running':command.state==='failed'?'Failed':'Complete';
          const ended=time(command.endedAt);
          return <Fragment key={row.key}>
            {row.showSource&&<div className="cf-cli-source">{command.source}</div>}
            <details className={'cf-cli-command is-'+command.state+' tool-'+toolActivityKind(command.name)} open={command.state==='failed'}>
              <summary>
                <span className="cf-cli-command-name">{toolTitle(command.name)}</span>
                {openFile?<button type="button" className="cf-cli-command-summary cf-cli-file" title={file||undefined}
                  onClick={event=>{event.preventDefault();openFile();}}>{description}</button>:
                  <span className="cf-cli-command-summary" title={file||description}>{description}</span>}
                <small title={[status,ended,duration].filter(Boolean).join(' · ')}>{command.state==='failed'&&duration?'Failed · ':''}{duration||status}</small>
              </summary>
              {command.command&&<pre className="cf-cli-command-input" aria-label="Tool arguments"><CommandText command={command.command}/></pre>}
              {!command.command&&command.files?.length===1&&<p className="cf-cli-command-detail">{command.files[0]}</p>}
              {command.detail&&<p className="cf-cli-command-detail">{command.detail}</p>}
              {command.output&&<pre>{command.output}</pre>}
            </details>
          </Fragment>;
      })}
    </div>
  </div>;
}
