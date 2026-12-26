// Entity: Agent Integration
// Relationship: Supplies the canonical CodeForest workspace module to an authorized host surface.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));

export async function buildWorkbench(entry='src/workbench-host.tsx') {
  const {build}=await import('esbuild');
  return build({
    absWorkingDir:root,entryPoints:[entry],
    outfile:path.join(root,'workbench.js'),platform:'browser',target:'es2022',
    bundle:true,format:'esm',write:false,jsx:'automatic',minify:true,legalComments:'inline',metafile:true,
    define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false'},
    loader:{'.ttf':'dataurl','.svg':'dataurl'},
    plugins:[{
      name:'workbench-inline-assets',
      setup(builder){
        builder.onResolve({filter:/\.css\?inline$/},args=>({
          path:path.resolve(args.resolveDir,args.path.slice(0,-7)),namespace:'workbench-css',
        }));
        builder.onLoad({filter:/.*/,namespace:'workbench-css'},async args=>({
          contents:await fs.promises.readFile(args.path,'utf8'),loader:'text',
        }));
        builder.onLoad({filter:/engraphis-graph\.js$/},async args=>{
          const source=await fs.promises.readFile(args.path,'utf8');
          const start=source.indexOf('(function () {'),end=source.lastIndexOf('window.EngraphisGraph = {');
          if(start<0||end<start)throw Error('Review the material painter boundary.');
          return {loader:'js',contents:source.slice(start+14,end)+'\nwindow.EngraphisGraph={paintKnowledgeMaterial};'};
        });
      },
    }],
  });
}

export async function mcpWorkbenchHtml() {
  let script;
  if(fs.existsSync(path.join(root,'release.json')))
    script=await fs.promises.readFile(path.join(root,'workspace','mcp-workbench.js'),'utf8');
  else {
    const result=await buildWorkbench('src/mcp-workbench.tsx');
    script=result.outputFiles.find(file=>file.path.endsWith('workbench.js'))?.text;
  }
  if(!script)throw Error('MCP workbench unavailable.');
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>CodeForest</title><style>html,body,#app{height:100%;margin:0}body{background:#0b0e12;color:#f5f7fa}</style></head>'+
    '<body><div id="app"></div><script type="module">'+script.replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
}

export async function workbenchAsset() {
  if(fs.existsSync(path.join(root,'release.json')))
    return fs.promises.readFile(path.join(root,'workspace','workbench.js'));
  const result=await buildWorkbench();
  const output=result.outputFiles.find(file=>file.path.endsWith('workbench.js'));
  if(!output)throw Error('Workbench module unavailable.');
  return output.contents;
}
