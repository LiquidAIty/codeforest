// Entity: Agent Integration
// Relationship: Verifies the dedicated Inspector CLI tab renders actual commands and output without edit, rail or claim affordances.
import {describe,expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import CliView,{normalizeActivityText,tokenizeCode,tokenizeCommand} from './CliView';

describe('Inspector CLI surface',()=>{
  it('shows the real command and its output in a dedicated clean tab',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[
      {id:'c1',name:'pwsh',command:'npm test',state:'complete',startedAt:1000,endedAt:1500,output:'all green'},
    ]}}/>);
    expect(html.replace(/<[^>]+>/g,'')).toContain('npm test');
    expect(html).toContain('all green');
    expect(html).not.toContain('DeepSeek Harness');
    expect(html).not.toContain('Graph rail');
    expect(html).not.toContain('this session · running');
    expect(html).not.toContain('actual commands and output');
    expect(html).not.toContain('>Expand<');
  });

  it('colors command, flag, path, string and operator tokens from shell syntax',()=>{
    const tokens=tokenizeCommand('npm run build --silent --filter ./src/a.ts "two words" && echo ok');
    expect(tokens.find(token=>token.text==='npm')?.kind).toBe('command');
    expect(tokens.find(token=>token.text==='--silent')?.kind).toBe('flag');
    expect(tokens.find(token=>token.text==='./src/a.ts')?.kind).toBe('path');
    expect(tokens.find(token=>token.text==='"two words"')?.kind).toBe('string');
    expect(tokens.find(token=>token.text==='&&')?.kind).toBe('operator');
    expect(tokens.find(token=>token.text==='echo')?.kind).toBe('command');
    expect(tokenizeCommand('tool.exe --retries 3').find(token=>token.text==='3')?.kind).toBe('number');
  });

  it('keeps real shell separators and redirections as plain tokens instead of crashing',()=>{
    for(const command of ['tool.exe a & tool.exe b','pwsh -c foo 2>&1','echo first\necho second']){
      const tokens=tokenizeCommand(command);
      expect(tokens.map(token=>token.text).join('')).toBe(command);
    }
  });

  it('does not invent output when the Harness has supplied no command yet',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[]}}/>);
    expect(html).toContain('No command has run in this session yet.');
  });

  it('shows visible progress expanded, keeps tool cards collapsed, and auto-opens only failures',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[
      {id:'ok',name:'pwsh',command:'npm test',state:'complete',startedAt:1000,endedAt:1200,output:'green'},
      {id:'bad',name:'pwsh',command:'npm run bad',state:'failed',startedAt:2000,endedAt:2200,output:'failed output'},
    ],messages:[{id:'m1',kind:'reasoning',title:'Checking the parser',text:'I will inspect the current file.',at:900}]}}/>);
    expect(html).toContain('cf-cli-message');
    expect(html).toContain('Checking the parser');
    expect(html).toContain('I will inspect the current file.');
    const cards=html.match(/<details[^>]*class="cf-cli-command[^>]*>/g)||[];
    expect(cards.find(card=>card.includes('is-complete'))).not.toContain('open');
    expect(cards.find(card=>card.includes('is-failed'))).toContain('open');
  });

  it('leads each progress block with a timestamp and omits progress type labels',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[],messages:[
      {id:'plain',kind:'reasoning',title:'Thinking about the next step',text:'This prose mentions const, true and npm test as ordinary English, not code.',at:1000},
      {id:'assistant',kind:'assistant',title:'Finished the change',text:'The prose is still plain natural language.',at:2000},
    ]}}/>);
    const reasoning=html.match(/<article class="cf-cli-message is-reasoning">.*?<\/article>/)?.[0]||'';
    const assistant=html.match(/<article class="cf-cli-message is-assistant">.*?<\/article>/)?.[0]||'';
    expect(html).toContain('as ordinary English, not code.');
    expect(html).not.toContain('Reasoning summary');
    expect(html).not.toContain('Agent update');
    expect(html).not.toContain('cf-code-token');
    expect(reasoning).toMatch(/^<article class="cf-cli-message is-reasoning"><header><small>\d{1,2}:\d{2}:\d{2}[^<]*<\/small><\/header><h4>/);
    expect(assistant).toMatch(/^<article class="cf-cli-message is-assistant"><header><small>\d{1,2}:\d{2}:\d{2}[^<]*<\/small><\/header><h4>/);
  });

  it('pins one expandable Input/Goal section and keeps reasoning in the chronological feed',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[],messages:[
      {id:'u1',kind:'user',title:'Please inspect the parser',text:'',at:900},
      {id:'r1',kind:'reasoning',title:'Inspecting the parser',text:'I will read its callers.',at:1000},
    ]}}/>);
    const context=html.match(/<details class="cf-cli-context">.*?<\/details>/)?.[0]||'';
    expect(context).toContain('aria-label="Activity request"');
    expect(context).toContain('>Input</button>');
    expect(context).not.toContain('>Goal</button>');
    expect(context).toContain('Please inspect the parser');
    expect(context).not.toContain('Inspecting the parser');
    expect(html).toContain('<details class="cf-cli-context">');
    expect(html).toContain('I will read its callers.');
    expect(html).toContain('is-reasoning');
  });

  it('adds the Goal tab only when a native Goal exists and keeps inputs in their own Input tab',()=>{
    const html=renderToStaticMarkup(<CliView goal={{objective:'Make CodeForest work',phase:'active'}} live={{available:true,active:0,commands:[],messages:[
      {id:'u1',kind:'user',title:'go',text:'',at:900},
    ]}}/>);
    const context=html.match(/<details class="cf-cli-context">.*?<\/details>/)?.[0]||'';
    expect(context).toContain('>Input</button>');
    expect(context).toContain('>Goal</button>');
    expect(context).toContain('Make CodeForest work');
    expect(context).toContain('go');
    expect(renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[]}}/>)).not.toContain('>Goal</button>');
  });

  it('uses compact native-style tool disclosures and colors by tool activity',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[
      {id:'r',name:'read_file',command:'read_file src/parser.ts',summary:'src/parser.ts',state:'complete',startedAt:1000,endedAt:1100,output:'source'},
      {id:'s',name:'grep',command:'grep --include *.ts parser',summary:'parser in TypeScript sources',state:'complete',startedAt:1200,endedAt:1250,output:'src/parser.ts:4'},
      {id:'e',name:'edit',command:'edit src/parser.ts',summary:'src/parser.ts',state:'complete',startedAt:1300,endedAt:1400,output:'updated'},
      {id:'t',name:'pwsh',command:'npm test',summary:'Run the test suite',state:'complete',startedAt:1500,endedAt:1600,output:'green'},
    ]}}/>);
    for(const kind of ['read','search','edit','terminal'])expect(html).toContain('tool-'+kind);
    const summary=html.match(/<summary>.*?<\/summary>/g)||[];
    expect(summary.some(line=>line.includes('Read file')&&line.includes('src/parser.ts'))).toBe(true);
    expect(summary.some(line=>line.includes('Grep')&&line.includes('parser in TypeScript sources'))).toBe(true);
    expect(summary.some(line=>line.includes('Pwsh')&&line.includes('Run the test suite'))).toBe(true);
    expect(summary.some(line=>line.includes('npm test'))).toBe(false);
    expect(html).toContain('aria-label="Tool arguments"');
    expect(html).toContain('green');
  });

  it('automatically syntax-colors fenced code and inline code in visible progress',()=>{
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[],messages:[
      {id:'code',kind:'reasoning',title:'Checking the fixture',text:'```typescript\nconst answer = "ok"; // done\n```\nRun `npm test` next.',at:1000},
    ]}}/>);
    expect(html).toContain('data-language="typescript"');
    expect(html).toContain('cf-code-token is-keyword">const<');
    expect(html).toContain('cf-code-token is-string">&quot;ok&quot;<');
    expect(html).toContain('cf-code-token is-comment">// done<');
    expect(html).toContain('cf-code-token is-operator">=<');
    expect(html).toContain('cf-code-token is-delimiter">;</span>');
    expect(html).toContain('cf-cli-inline-code"><span class="cf-code-token is-plain">npm test</span></code>');
    expect(tokenizeCode('const n = 42; // answer').map(token=>token.text).join('')).toBe('const n = 42; // answer');
    expect(tokenizeCode('n = 1;').map(token=>token.kind)).toEqual(['plain','operator','plain','number','delimiter']);
  });

  it('shows a repeated source title once instead of on every activity block',()=>{
    const source='Build into Joomla and stop';
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[
      {id:'c1',name:'pwsh',command:'npm test',summary:'Run tests',state:'complete',startedAt:1000,endedAt:1200,output:'green',source},
      {id:'c2',name:'pwsh',command:'npm run build',summary:'Build',state:'complete',startedAt:1300,endedAt:1400,output:'ok',source},
    ],messages:[
      {id:'m1',kind:'reasoning',title:'Thinking',text:'I will inspect.',at:900,source},
      {id:'m2',kind:'reasoning',title:'More',text:'More prose.',at:1500,source},
    ]}}/>);
    expect(html.split(source).length-1).toBe(1);
    expect(html).toContain('I will inspect.');
    expect(html).toContain('More prose.');
  });

  it('labels a repeated request source once',()=>{
    const source='Build into Joomla and stop';
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[],messages:[
      {id:'u1',kind:'user',title:'First',text:'',at:900,source},
      {id:'u2',kind:'user',title:'Second',text:'',at:1000,source},
    ]}}/>);
    expect(html.split(source).length-1).toBe(1);
  });

  it('wraps un-fenced JSON-like progress blocks so they are colored too',()=>{
    const source='Handoff:\n{\n  "version": 1,\n  "coderId": "deepseek"\n}\nThen continue.';
    const html=renderToStaticMarkup(<CliView live={{available:true,active:0,commands:[],messages:[
      {id:'json',kind:'reasoning',title:'',text:source,at:1000},
    ]}}/>);
    expect(normalizeActivityText(source)).toContain('```json');
    expect(html).toContain('data-language="json"');
    expect(html).toContain('cf-code-token is-string">&quot;version&quot;<');
    expect(html).toContain('cf-code-token is-number">1<');
    expect(html).toContain('Then continue.');
  });
});
