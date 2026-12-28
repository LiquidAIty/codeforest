// Entity: CodeGraph
// Relationship: Verifies persistent Entity/Relationship/source/sync records in CodeForest's own SQLite database while leaving requests.sqlite untouched.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {findGraphStore,graphStoreSummary,reconcileGraphStore,syncGraphPaths} from '../../server/graph-store.mjs';
import {readEditor,saveEditor} from '../../server/editor.mjs';
import {recordSavedPath} from '../../server/knowledge.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(withRequests=true){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'forest-graph-store-'));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  fs.mkdirSync(path.join(root,'src'),{recursive:true});
  fs.writeFileSync(path.join(root,'src','a.ts'),'// Entity: Agent Integration\n// Relationship: Verifies a persisted graph relation.\nexport const a = 1;\n');
  git('init','-q','-b','main');git('config','user.email','graph@example.test');git('config','user.name','Graph Test');git('add','.');git('commit','-qm','base');
  recordSavedPath(root,'src/a.ts');
  let requests=null;
  if(withRequests){
    const dir=path.join(root,'.git','codeforest',randomUUID());fs.mkdirSync(dir,{recursive:true});
    requests=path.join(dir,'requests.sqlite');
    const db=new DatabaseSync(requests);db.exec("CREATE TABLE requests (id TEXT PRIMARY KEY, state TEXT NOT NULL); INSERT INTO requests VALUES('web-agent','pending');");db.close();
  }
  return {root,file:path.join(root,'.git','codeforest','graph.sqlite'),requests};
}
const cleanup=root=>fs.rmSync(root,{recursive:true,force:true});
const read=(file,sql)=>{const db=new DatabaseSync(file,{readOnly:true});try{return db.prepare(sql).get();}finally{db.close();}};

test('syncs Entity, Relationship, hash and sync state into a new graph database idempotently without touching requests.sqlite',t=>{
  const {root,file,requests}=fixture();t.after(()=>cleanup(root));
  assert.equal(findGraphStore(root),file);
  assert.notEqual(file,requests);
  assert.equal(graphStoreSummary(root).status,'empty');
  const first=syncGraphPaths(root,['src/a.ts']);
  assert.equal(first.status,'synced');assert.equal(first.files,1);
  assert.equal(read(file,'SELECT count(*) n FROM graph_entities').n,1);
  assert.equal(read(file,'SELECT count(*) n FROM graph_relationships').n,1);
  const source=read(file,"SELECT path,kind,content_hash,sync_status FROM graph_sources WHERE path='src/a.ts'");
  assert.equal(source.content_hash,hash(fs.readFileSync(path.join(root,'src','a.ts'))));assert.equal(source.sync_status,'synced');
  const relation=read(file,'SELECT source_id,target_id,kind,label FROM graph_relationships');
  assert.deepEqual({...relation},{source_id:'src/a.ts',target_id:'Agent Integration',kind:'entity_source',label:'Verifies a persisted graph relation.'});
  const again=syncGraphPaths(root,['src/a.ts']);
  assert.equal(again.status,'synced');
  assert.deepEqual(graphStoreSummary(root).entities,1);assert.deepEqual(graphStoreSummary(root).relationships,1);
  assert.deepEqual(read(requests,'SELECT count(*) n FROM requests').n,1);
  assert.equal(read(requests,"SELECT count(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'graph_%'").n,0,'requests.sqlite remains untouched');
  assert.deepEqual(reconcileGraphStore(root).status,'synced');
  assert.equal(graphStoreSummary(root).sources,1);assert.equal(graphStoreSummary(root).relationships,1);
  fs.writeFileSync(path.join(root,'src','a.ts'),'// Entity: Agent Integration\n// Relationship: Verifies a persisted graph relation.\nexport const a = 1; // missed event\n');
  assert.equal(reconcileGraphStore(root).status,'synced');
  assert.equal(read(file,"SELECT content_hash FROM graph_sources WHERE path='src/a.ts'").content_hash,hash(fs.readFileSync(path.join(root,'src','a.ts'))));
});

test('an edited Entity replaces that file relationship without duplicating the record',t=>{
  const {root,file}=fixture();t.after(()=>cleanup(root));
  syncGraphPaths(root,['src/a.ts']);
  fs.writeFileSync(path.join(root,'src','a.ts'),'// Entity: Change Review\n// Relationship: Reclassifies the source after an edit.\nexport const a = 2;\n');
  const result=syncGraphPaths(root,['src/a.ts']);
  assert.equal(result.status,'synced');
  const db=new DatabaseSync(file,{readOnly:true});
  const rows=db.prepare('SELECT target_id,label FROM graph_relationships').all().map(row=>({...row}));db.close();
  assert.deepEqual(rows,[{target_id:'Change Review',label:'Reclassifies the source after an edit.'}]);
  assert.equal(read(file,'SELECT count(*) n FROM graph_relationships').n,1);
});

test('the new graph database is created on first sync and a corrupt graph database is reported failed',t=>{
  const {root}=fixture(false);t.after(()=>cleanup(root));
  assert.equal(fs.existsSync(findGraphStore(root)),false);
  assert.equal(syncGraphPaths(root,['src/a.ts']).status,'synced');
  assert.equal(fs.existsSync(findGraphStore(root)),true);
  const bad=fixture(false);t.after(()=>cleanup(bad.root));
  fs.mkdirSync(path.dirname(findGraphStore(bad.root)),{recursive:true});
  fs.writeFileSync(findGraphStore(bad.root),'not a sqlite database');
  const failed=syncGraphPaths(bad.root,['src/a.ts']);
  assert.equal(failed.status,'failed');assert.match(failed.error,/database|not a database/i);
});

test('a Markdown editor save persists its Entity mention relationship, and a transient SQLite lock fails then recovers',t=>{
  const {root,file}=fixture();t.after(()=>cleanup(root));
  fs.mkdirSync(path.join(root,'docs'),{recursive:true});
  fs.writeFileSync(path.join(root,'docs','note.md'),'# Note\n\nNo mention yet.\n');
  recordSavedPath(root,'docs/note.md');
  syncGraphPaths(root,['src/a.ts','docs/note.md']);
  const original=readEditor(root,'docs/note.md');
  const saved=saveEditor(root,{file:'docs/note.md',revision:original.revision,content:'# Note\n\nAgent Integration is documented here.\n'});
  assert.equal(saved.file,'docs/note.md');
  assert.equal(fs.readFileSync(path.join(root,'docs','note.md'),'utf8'),'# Note\n\nAgent Integration is documented here.\n');
  assert.equal(syncGraphPaths(root,['docs/note.md']).status,'synced');
  const mention=read(file,"SELECT target_id,kind FROM graph_relationships WHERE source_id='docs/note.md'");
  assert.deepEqual({...mention},{target_id:'Agent Integration',kind:'entity_document'});
  const blocker=new DatabaseSync(file);
  let failed;
  try{blocker.exec('BEGIN IMMEDIATE');failed=syncGraphPaths(root,['src/a.ts']);}
  finally{try{blocker.exec('ROLLBACK');}catch{}blocker.close();}
  assert.equal(failed.status,'failed');
  const recovered=syncGraphPaths(root,['src/a.ts']);
  assert.equal(recovered.status,'synced');
  assert.equal(graphStoreSummary(root).failed,0);
});

test('saving a source file and syncing its graph do not require CBM or network availability',t=>{
  const {root,file}=fixture();t.after(()=>cleanup(root));
  const original=globalThis.fetch;
  globalThis.fetch=async()=>{throw new Error('CBM and network unavailable in this test');};
  try{
    const before=readEditor(root,'src/a.ts');
    const saved=saveEditor(root,{file:'src/a.ts',revision:before.revision,
      content:'// Entity: Agent Integration\n// Relationship: Saves and persists the graph without CBM.\nexport const a = 3;\n'});
    assert.equal(saved.file,'src/a.ts');
    const result=syncGraphPaths(root,['src/a.ts']);
    assert.equal(result.status,'synced');
    assert.equal(graphStoreSummary(root).failed,0);
    const relation=read(file,"SELECT target_id,label FROM graph_relationships WHERE source_id='src/a.ts'");
    assert.deepEqual({...relation},{target_id:'Agent Integration',label:'Saves and persists the graph without CBM.'});
  }finally{globalThis.fetch=original;}
});
