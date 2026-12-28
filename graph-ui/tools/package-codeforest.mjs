// Entity: Application Startup
// Relationship: Assembles the unsigned Windows distribution from allowlisted sources and reports licenses of shipped browser modules.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {buildWorkbench} from '../server/workbench-assets.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const out=path.resolve(process.argv[2]),phase=process.argv[3];
if(out===root||!path.basename(out).startsWith('CodeForest-'))throw Error('Select a separate versioned destination');
const target=path.join(out,'app');
const meta=path.join(path.dirname(out),'.inventory-'+path.basename(out));
const load=file=>fs.readFileSync(path.join(root,file),'utf8');
const put=(base,name,content)=>{const file=path.join(base,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);};
const icon=load('../../plugins/codeforest/assets/hex.svg');
const legal=(name,result)=>{
  const modules=new Set();
  for(const file of Object.keys(result.metafile.inputs)){
    if(!file.includes('node_modules/'))continue;
    let dir=path.dirname(path.resolve(root,file));
    while(dir.startsWith(root)&&dir!==root){
      if(fs.existsSync(path.join(dir,'package.json'))&&JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8')).name){
        modules.add(path.relative(root,dir));break;
      }
      dir=path.dirname(dir);
    }
  }
  put(meta,name+'.json',JSON.stringify([...modules].sort()));
};
const opts={absWorkingDir:root,platform:'browser',target:'es2022',bundle:true,format:'esm',write:false,minify:true,legalComments:'inline',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false'},metafile:true,loader:{'.ttf':'dataurl','.svg':'dataurl'}};
if(phase==='ui'){
  const res=await build({...opts,entryPoints:['src/main.tsx'],outfile:path.join(target,'workspace','app.js'),jsx:'automatic',
    plugins:[{name:'material-only',setup(b){
      b.onLoad({filter:/engraphis-graph\.js$/},()=>{
        const original=load('src/vendor/engraphis/engraphis-graph.js');
        const start=original.indexOf('(function () {'),end=original.lastIndexOf('window.EngraphisGraph = {');
        if(start<0||end<start)throw Error('Review upstream material boundary');
        return {loader:'js',contents:original.slice(start+14,end)+'\nwindow.EngraphisGraph={paintKnowledgeMaterial};'};
      });
    }}]});
  for(const f of res.outputFiles)put(target,'workspace/'+path.basename(f.path),f.contents);
  legal(phase,res);
  const workbench=await buildWorkbench();
  const module=workbench.outputFiles.find(file=>file.path.endsWith('workbench.js'));
  if(!module)throw Error('Workbench bundle unavailable');
  put(target,'workspace/workbench.js',module.contents);
  legal('workbench',workbench);
  const mcpWorkbench=await buildWorkbench('src/mcp-workbench.tsx');
  const mcpModule=mcpWorkbench.outputFiles.find(file=>file.path.endsWith('workbench.js'));
  if(!mcpModule)throw Error('MCP workbench bundle unavailable');
  put(target,'workspace/mcp-workbench.js',mcpModule.contents);
  legal('mcp-workbench',mcpWorkbench);
  put(target,'workspace/hex.svg',icon);
  put(target,'workspace/index.html',load('index.html')
    .replace(/<link rel="icon"[^>]+>/,'<link rel="icon" href="/hex.svg"><link rel="stylesheet" href="/app.css">')
    .replace('/src/main.tsx','/app.js'));
}else if(phase==='editor'||phase==='workers'){
  const names=phase==='editor'?{main:'monaco-editor'}:{editor:'editor/editor',typescript:'languages/features/typescript/ts',json:'languages/features/json/json',css:'languages/features/css/css',html:'languages/features/html/html'};
  for(const [name,value] of Object.entries(names)){
    const entry=name==='main'?value:'monaco-editor/'+value+'.worker';
    const res=await build({...opts,stdin:{contents:'export * from '+JSON.stringify(entry),resolveDir:root},outfile:path.join(target,'editor',name+'.js')});
    for(const f of res.outputFiles)put(target,'editor/'+path.basename(f.path),f.contents);
    legal('editor-'+name,res);
  }
}else if(phase==='app'){
  const allow='active-repo assessment build-info codegraph-session codegraph coding codeforest-api codex-activity editor-assets editor features git-review-worker git-tools goal-review graph-rail graph-store knowledge launch node-reporter provider receipts review-handoffs semantic-index structural test-evidence test-reporter test-runner visual workbench-assets workbench-provider workspace workspace-activity'.split(' ').map(f=>f+'.mjs');
  allow.push('codeforest_v1.json','cf_pytest_reporter.py','python-intelligence.py','graph-rail.py');
  const sum=createHash('sha256');
  for(const name of allow){const src=load('server/'+name);sum.update(name).update(src);put(target,'server/'+name,src);}
  fs.cpSync(path.join(root,'node_modules','ignore'),path.join(target,'node_modules','ignore'),{recursive:true});
  const ignoreLicense=path.join(root,'node_modules','ignore','LICENSE-MIT');
  if(fs.existsSync(ignoreLicense))put(out,'licenses/npm/ignore/LICENSE-MIT',fs.readFileSync(ignoreLicense));
  for(const name of ["README.md","PRIVACY.md","THIRD-PARTY.md","Start-CodeForest.ps1","CodeForest.cmd","app/server/check-install.mjs"]){
    const contents=load('distribution/windows/'+name);
    sum.update(name).update(contents);put(out,name,contents);
  }
  sum.update(fs.readFileSync(path.join(target,'workspace','app.js')));
  put(target,'release.json',JSON.stringify({source:sum.digest('hex').slice(0,12),version:JSON.parse(load('package.json')).version}));
  put(out,'licenses/CBM-MIT.txt',load('../LICENSE'));
  put(out,'licenses/Engraphis-Apache-2.0.txt',load('src/vendor/engraphis/LICENSE'));
  put(out,'licenses/Engraphis-NOTICE.txt',load('src/vendor/engraphis/NOTICE')+'\nCodeForest changes: only the joined code-node painting path and its dependencies are retained in the compiled UI. The upstream dashboard and its other renderers are excluded.\n');
  const modules=new Set();
  for(const name of fs.readdirSync(meta))for(const dir of JSON.parse(fs.readFileSync(path.join(meta,name),'utf8')))modules.add(dir);
  const rows=[];
  for(const dir of [...modules].sort()){
    const pkg=JSON.parse(load(path.join(dir,'package.json'))),title=pkg.name+'@'+pkg.version;
    const names=fs.readdirSync(path.join(root,dir)).filter(n=>/^(licen[sc]e|copying|notice|thirdpartynotices)([._-].*)?$/i.test(n)&&fs.statSync(path.join(root,dir,n)).isFile());
    rows.push([title,typeof pkg.license==='string'?pkg.license:JSON.stringify(pkg.license),names.join(' ')]);
    for(const file of names)put(out,path.join('licenses','npm',title.replaceAll('/','__'),file),load(path.join(dir,file)));
  }
  put(out,'licenses/DEPENDENCIES.tsv','Package\tLicense\tFiles\n'+rows.map(r=>r.join('\t')).join('\n')+'\n');
  const missing=rows.filter(r=>!r[1]||!r[2]);
  console.log('bundled modules',rows.length,'license types',Array.from(new Set(rows.map(r=>r[1]))),'review',missing);
  put(out,'hex.svg',icon);
}else throw Error('Use ui, editor, workers or app');
console.log('complete',phase);
