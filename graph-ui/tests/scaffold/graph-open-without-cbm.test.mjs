// Entity: CodeGraph
// Relationship: Verifies CodeForest opens and accepts an explicitly named file from its persisted graph while CBM is unavailable.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {recordSavedPath} from '../../server/knowledge.mjs';
import {graphStoreKnowledge, syncGraphPaths} from '../../server/graph-store.mjs';

const knowledgeUrl=new URL('../../server/knowledge.mjs',import.meta.url).href;
const visualUrl=new URL('../../server/visual.mjs',import.meta.url).href;
const storeUrl=new URL('../../server/graph-store.mjs',import.meta.url).href;

test('opens a persisted graph and selects a new explicit file without CBM',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-persisted-open-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  fs.mkdirSync(path.join(root,'src'));
  fs.writeFileSync(path.join(root,'src/a.ts'),'// Entity: Alpha\n// Relationship: Supplies an alpha value.\nexport const alpha=1;\n');
  fs.writeFileSync(path.join(root,'src/new.ts'),'// Entity: Alpha\n// Relationship: Supplies a newly selected alpha value.\nexport const fresh=1;\n');
  const seed=recordSavedPath(root,'src/a.ts');
  assert.equal(seed.inventory.some(entry=>entry.file==='src/a.ts'),true);
  assert.equal(syncGraphPaths(root,['src/a.ts'],seed).status,'synced');
  assert.equal(graphStoreKnowledge(root).inventory.some(entry=>entry.file==='src/a.ts'),true);

  const code=[
    'import {prepareInventory} from '+JSON.stringify(knowledgeUrl)+';',
    'import {openView,closeViews,visualTool} from '+JSON.stringify(visualUrl)+';',
    'import {graphStoreKnowledge} from '+JSON.stringify(storeUrl)+';',
    'const root='+JSON.stringify(root)+';',
    'let closed; const events=[];',
    "openView(root,'test-view',{writeHead(){},write(row){events.push(JSON.parse(row.slice(6)));},once(_event,cb){closed=cb;},end(){closed?.();}});",
    'const opened=await prepareInventory(root);',
    'const named=graphStoreKnowledge(root);',
    "const result=visualTool(root,'focus_files',{repo:root,view:'test-view',action:'replace',entities:['Alpha'],files:['src/new.ts'],tests:[]});",
    'await new Promise(resolve=>setTimeout(resolve,100));',
    'const after=graphStoreKnowledge(root);',
    'closeViews();',
    'console.log(JSON.stringify({inventory:opened.inventory.map(entry=>entry.file),stored:named?.inventory.map(entry=>entry.file),result,storedAfter:after?.inventory.some(entry=>entry.file==="src/new.ts"),events:events.map(event=>({kind:event.kind,action:event.action,files:event.files,entities:event.entities}))}));',
  ].join('\n');
  const env={...process.env,CODEGRAPH_CLI:path.join(root,'there-is-no-cbm-here')};
  const output=execFileSync(process.execPath,['--input-type=module','-e',code],{
    cwd:path.dirname(fileURLToPath(import.meta.url)),env,windowsHide:true,encoding:'utf8',timeout:60000,
  });
  const report=JSON.parse(output.trim().split(/\r?\n/).at(-1));
  assert.deepEqual(report.inventory,['src/a.ts']);
  assert.deepEqual(report.stored,['src/a.ts']);
  assert.deepEqual(report.result.files,['src/new.ts']);
  assert.deepEqual(report.result.entities,['Alpha']);
  assert.deepEqual(report.events.at(-1),{kind:'focus',action:'replace',files:['src/new.ts'],entities:['Alpha']});
  assert.equal(report.storedAfter,true);
});
