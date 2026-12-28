// Entity: Repository Selection
// Relationship: Checks non-Git folder identity, explicit file visibility and exclusion rules.
// Entity: CodeGraph
// Relationship: Verifies saved-file enrichment without a Git repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {repositoryFor} from '../../server/active-repo.mjs';
import {allowedIndexedPaths,recordSavedPath,repositoryGraph} from '../../server/knowledge.mjs';
import {readEditor,saveEditor} from '../../server/editor.mjs';
import {openView,reportSelection,visualTool,closeViews} from '../../server/visual.mjs';
import {findGraphStore,syncGraphPaths,persistGraphEffects,readGraphEffects} from '../../server/graph-store.mjs';
import {runGraphRail} from '../../server/graph-rail.mjs';
import {callCodeForestTool} from '../../server/codeforest-api.mjs';
import {publishWorkspaceActivity} from '../../server/workspace-activity.mjs';

test('a non-Git folder keeps scope, exclusions and saved-file facts without scanning',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-local-folder-'));
  t.after(()=>{closeViews();fs.rmSync(root,{recursive:true,force:true});});
  fs.mkdirSync(path.join(root,'nested'));
  fs.writeFileSync(path.join(root,'.cbmignore'),'private/*\n!private/public.py\n');
  fs.writeFileSync(path.join(root,'nested','.gitignore'),'ignored.py\n');
  fs.writeFileSync(path.join(root,'work.py'),'# Entity: Work\n# Relationship: Provides a task.\ndef run(): return 1\n');
  const candidates=['work.py','nested/ignored.py','private/internal.py','private/public.py','.env','node_modules/x.py','../outside.py'];
  assert.deepEqual(allowedIndexedPaths(root,candidates),['work.py','private/public.py']);
  fs.mkdirSync(path.join(root,'.env.hidden'));
  fs.writeFileSync(path.join(root,'.env.hidden','secret.py'),'secret');
  try{fs.symlinkSync(path.join(root,'.env.hidden'),path.join(root,'alias'),'junction');
    assert.deepEqual(allowedIndexedPaths(root,['alias/secret.py']),[]);
  }catch(error){if(error.code!=='EPERM'&&error.code!=='ENOTSUP')throw error;}
  assert.equal(repositoryFor(root),fs.realpathSync.native(root).replaceAll('\\','/'));
  assert.equal(repositoryFor(path.join(root,'nested')),fs.realpathSync.native(path.join(root,'nested')).replaceAll('\\','/'));
  const alias=path.join(root,'same-folder');
  try{fs.symlinkSync(root,alias,'junction');assert.equal(repositoryFor(alias),repositoryFor(root));}
  catch(error){if(error.code!=='EPERM'&&error.code!=='ENOTSUP')throw error;}
  finally{try{fs.unlinkSync(alias);}catch{/* Alias was not created on this host. */}}
  const k=recordSavedPath(root,'work.py');
  assert.deepEqual(k.entities.map(item=>item.name),['Work']);
  assert.deepEqual(repositoryGraph(root).inventory.map(item=>item.file),['work.py']);
  const writes=[];let closed;
  openView(root,'view',{writeHead(){},write(value){writes.push(String(value));},once(_event,fn){closed=fn;},end(){closed();}});
  const scope=visualTool(root,'focus_files',{repo:root,view:'view',action:'propose',files:['work.py']});
  assert.equal(scope.plan.startCommit,'');
  reportSelection(root,{view:'view',plan:scope.plan,files:['work.py']});
  assert.deepEqual(visualTool(root,'get_selection',{repo:root,view:'view'}).views[0].plan.files,['work.py']);
  publishWorkspaceActivity(root,{id:'fixture',label:'Test'},{available:true,active:0,commands:[
    {id:'edit',name:'edit',command:'',state:'complete',startedAt:1,files:['work.py'],fileEffect:'edit'}],
    messages:[{id:'request',kind:'user',title:'',text:'Change the task',at:1}]});
  const review=await callCodeForestTool('review_change',{repo:root,view:'view'});
  assert.equal(review.request,'Change the task');assert.deepEqual(review.reportedEdits,['work.py']);
  assert.deepEqual(review.scopes[0].plan.files,['work.py']);
  visualTool(root,'focus_files',{repo:root,view:'view',action:'arm',tests:[]});
  const finished=await callCodeForestTool('focus_files',{repo:path.join(root,'nested'),action:'finish',fromHook:true});
  assert.equal(finished.ran,false);assert.equal(finished.view,'view');
  const before=readEditor(root,'work.py');
  saveEditor(root,{file:'work.py',revision:before.revision,content:before.content.replace('return 1','return 2')});
  const snapshot=repositoryGraph(root);
  assert.equal(snapshot.inventory.length,1);
  const updated=recordSavedPath(root,'work.py');
  const effects=await runGraphRail(root,['work.py'],{inventorySnapshot:updated});
  assert.equal(effects.ok,true);
  assert.equal(syncGraphPaths(root,['work.py'],updated).status,'synced');
  assert.equal(persistGraphEffects(root,effects).status,'synced');
  assert.equal(readGraphEffects(root).files[0].file,'work.py');
  assert.match(findGraphStore(root),/\.codeforest[\\/]graph\.sqlite$/);
  assert.equal(writes.some(item=>item.includes('"kind":"tree-changed"')),false);
});

test('refreshing an explicitly saved file does not reread unrelated source contents',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-save-cache-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const file of ['one.ts','two.ts'])fs.writeFileSync(path.join(root,file),'export const value = 1;\n');
  recordSavedPath(root,'one.ts');recordSavedPath(root,'two.ts');
  fs.writeFileSync(path.join(root,'one.ts'),'export const value = 2;\n');
  const original=fs.readFileSync;let unrelatedReads=0;
  try{
    fs.readFileSync=function(file,...args){if(String(file)===path.join(root,'two.ts'))unrelatedReads++;return original.call(this,file,...args);};
    recordSavedPath(root,'one.ts');
  }finally{fs.readFileSync=original;}
  assert.equal(unrelatedReads,0);
});
