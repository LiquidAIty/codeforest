// Entity: Application Startup
// Relationship: Validates the portable UI, local plugin and editor assets before opening user repositories.
import fs from 'node:fs';
import {codeForestTools} from './codeforest-api.mjs';
import {editorAsset} from './editor-assets.mjs';
import {contract} from './provider.mjs';
for(const f of ['index.html','app.js','app.css','hex.svg']){
  if(!fs.statSync(new URL('../workspace/'+f,import.meta.url)).size)throw Error(f+' is missing');
}
for(const f of ['main.js','main.css','editor.js','typescript.js','json.js','css.js','html.js']){
  if(!(await editorAsset(f)).length)throw Error(f+' is missing');
}
if(!codeForestTools.some(([name])=>name==='search_cbm')||!contract.work_status)throw Error('Missing integration schema');
console.log('CodeForest application, editor and provider loaded.');
