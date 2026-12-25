// Entity: Source Editing
// Relationship: Bundles the installed Monaco editor and requested language workers in memory for both local clients.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir=fileURLToPath(new URL('..',import.meta.url));
const workers={editor:'editor/editor',typescript:'languages/features/typescript/ts',json:'languages/features/json/json',
  css:'languages/features/css/css',html:'languages/features/html/html'};
const pending=new Map();
export async function editorAsset(name){
  if(!/^(?:main\.css|(?:main|typescript|editor|html|json|css)\.js)$/.test(name))throw Error('Unknown editor module.');
  if(fs.existsSync(path.join(dir,'release.json')))return fs.promises.readFile(path.join(dir,'editor',name));
  const key=name==='main.css'?'main.js':name;
  const id=key.split('.')[0];
  if(id!=='main'&&!Object.hasOwn(workers,id))throw Error('Unknown editor module.');
  if(!pending.has(key)){
    const entry=id==='main'?'monaco-editor':'monaco-editor/'+workers[id]+'.worker';
    const {build}=await import('esbuild');
    const task=build({absWorkingDir:dir,stdin:{contents:'export * from '+JSON.stringify(entry),resolveDir:dir},
      outfile:path.join(dir,'editor.js'),platform:'browser',target:'es2022',bundle:true,format:'esm',write:false,
      minify:true,legalComments:'inline',loader:{'.ttf':'dataurl','.svg':'dataurl'}}).catch(e=>{pending.delete(key);throw e;});
    pending.set(key,task);
  }
  const result=await pending.get(key);
  const out=result.outputFiles.find(o=>o.path.endsWith(path.extname(name)));
  if(!out)throw Error('Editor asset unavailable.');
  return out.contents;
}
