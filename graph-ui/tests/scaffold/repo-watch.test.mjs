// Entity: Agent Integration
// Relationship: Verifies event filtering and coalescing independently of view opening and repository-scoped selection sync.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {isLiveRepositoryPath} from '../../server/knowledge.mjs';
import {watchRepository} from '../../server/repo-watch.mjs';
import {openView,closeViews,reportSelection} from '../../server/visual.mjs';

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

test('opening views does not watch files or reconcile, and scope stays repository scoped',async t=>{
  const root=temporary();
  const other=temporary(), streams=[[],[],[]], closes=[];
  t.after(()=>{closeViews();for(const close of closes)close();fs.rmSync(root,{recursive:true,force:true});fs.rmSync(other,{recursive:true,force:true});});
  const response=index=>({writeHead(){},write(chunk){streams[index].push(String(chunk));},once(_event,fn){closes.push(fn);},end(){}});
  openView(root,'one',response(0));openView(root,'two',response(1));openView(other,'other',response(2));
  const scope={selected:['Example'],filterEntities:true,hiddenExtensions:[],types:[],relations:[]};
  assert.equal(reportSelection(root,{view:'one',scope}),true);
  assert.match(streams[1].join(''),/"kind":"scope-sync"/);
  assert.doesNotMatch(streams[2].join(''),/"kind":"scope-sync"/);
  fs.writeFileSync(path.join(root,'new-file.ts'),'export const live = true;\n');
  await new Promise(resolve=>setTimeout(resolve,350));
  for(const stream of streams)assert.doesNotMatch(stream.join(''),/"kind":"(?:tree-changed|graph-sync|graph-rail)"/);
  assert.equal(fs.existsSync(path.join(root,'.codeforest')),false);
});
