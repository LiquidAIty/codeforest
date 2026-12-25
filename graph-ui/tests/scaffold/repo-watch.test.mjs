// Entity: Agent Integration
// Relationship: Verifies that repository file events are filtered, coalesced, and delivered to an open CodeForest view.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {isLiveRepositoryPath} from '../../server/knowledge.mjs';
import {watchRepository} from '../../server/repo-watch.mjs';
import {openView,closeViews} from '../../server/visual.mjs';

const waitFor=async(check,timeout=6000)=>{
  const start=Date.now();
  while(Date.now()-start<timeout){
    if(check())return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw new Error('Timed out waiting for live repository event.');
};
const temporary=()=>fs.mkdtempSync(path.join(os.tmpdir(),'forest-livewatch-'));

test('only live repository source, docs and config paths are watched',()=>{
  for(const file of ['src/app.ts','src/app.test.ts','docs/guide.md','package.json','.cbmignore'])assert.equal(isLiveRepositoryPath(file),true,file);
  for(const file of ['.git/index','node_modules/pkg/index.js','dist/app.js','outputs/out.md','src/.env','src/private.pem','data/app.db','integrations/dsh/lib/client.js','src/app.tsbuildinfo','../outside.ts','C:/absolute.ts',''])assert.equal(isLiveRepositoryPath(file),false,file);
});

test('filesystem events are coalesced and file deletion is reported',async t=>{
  const root=temporary();
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const events=[];let errors=[];
  const watcher=watchRepository(root,event=>events.push(event),{debounceMs:80,onError:error=>errors.push(error)});
  t.after(()=>watcher.close());
  if(!watcher.ok){t.skip('Recursive filesystem watching is unavailable on this host.');return;}
  fs.mkdirSync(path.join(root,'.git'),{recursive:true});
  fs.writeFileSync(path.join(root,'.git','index'),'ignored');
  fs.writeFileSync(path.join(root,'one.ts'),'export const one = 1;\n');
  fs.writeFileSync(path.join(root,'two.ts'),'export const two = 2;\n');
  await waitFor(()=>{
    const seen=new Set(events.flatMap(event=>event.paths));
    return seen.has('one.ts')&&seen.has('two.ts');
  });
  assert.equal(events.some(event=>event.paths.some(file=>file.startsWith('.git/'))),false);
  const burst=events.flatMap(event=>event.paths);
  assert.equal(burst.filter(file=>file==='one.ts').length,1);
  events.length=0;
  fs.rmSync(path.join(root,'one.ts'));
  await waitFor(()=>events.some(event=>event.paths.includes('one.ts')));
  assert.equal(errors.length,0);
});

test('an open CodeForest view receives working-tree changes without a Git poll',async t=>{
  const root=temporary();
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const writes=[];
  let close;
  t.after(()=>{closeViews();try{close?.();}catch{}fs.rmSync(root,{recursive:true,force:true});});
  openView(root,'live-view',{writeHead(){},write(chunk){writes.push(String(chunk));},once(_event,fn){close=fn;},end(){}});
  await waitFor(()=>writes.join('').includes('"kind":"connected"'));
  fs.writeFileSync(path.join(root,'new-file.ts'),'// Entity: Agent Integration\n// Relationship: Live file.\nexport const live = true;\n');
  await waitFor(()=>writes.join('').includes('"entries":[{"file":"new-file.ts","kind":"file"}]'));
  assert.match(writes.join(''),/"paths":\["new-file\.ts"\]/);
  fs.rmSync(path.join(root,'new-file.ts'));
  await waitFor(()=>writes.join('').includes('"entries":[]'));
});
