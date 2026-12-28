// Entity: CodeGraph
// Relationship: Verifies Python-derived saved-file facts, source hashes and their idempotent persistence in graph.sqlite.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {runGraphRail} from '../../server/graph-rail.mjs';
import {graphStoreSummary,persistGraphEffects,readGraphEffects} from '../../server/graph-store.mjs';
import {recordSavedPath} from '../../server/knowledge.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'forest-graph-rail-'));
  fs.mkdirSync(path.join(root,'src'),{recursive:true});
  fs.mkdirSync(path.join(root,'docs','entities'),{recursive:true});
  fs.writeFileSync(path.join(root,'src','b.ts'),'// Entity: Alpha\n// Relationship: Exports the value used by Alpha.\nexport const b = 1;\n');
  fs.writeFileSync(path.join(root,'src','a.ts'),"// Entity: Alpha\n// Relationship: Imports and re-exports Alpha's value.\nimport { b } from './b';\nexport const a = b;\n");
  fs.writeFileSync(path.join(root,'src','a.test.ts'),"// Entity: Alpha\n// Relationship: Exercises Alpha's value.\nimport { a } from './a';\nit('adds the imported value', () => { a; });\n");
  fs.writeFileSync(path.join(root,'docs','entities','alpha.md'),'# Alpha\n\nMaintained Entity documentation.\n');
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'});
  git('init','-q','-b','main');git('config','user.email','rail@example.test');git('config','user.name','Rail Test');git('add','.');git('commit','-qm','base');
  for(const file of ['src/a.ts','src/b.ts','src/a.test.ts','docs/entities/alpha.md'])recordSavedPath(root,file);
  return {root,file:path.join(root,'.git','codeforest','graph.sqlite')};
}
const cleanup=root=>fs.rmSync(root,{recursive:true,force:true});
const read=(file,sql)=>{const db=new DatabaseSync(file,{readOnly:true});try{return db.prepare(sql).all().map(row=>({...row}));}finally{db.close();}};

test('Python rail derives membership, verified imports, exports and test methods from saved source',async t=>{
  const {root}=fixture();t.after(()=>cleanup(root));
  const result=await runGraphRail(root,['src/a.ts','src/a.test.ts','docs/entities/alpha.md']);
  assert.equal(result.ok,true);assert.equal(result.files.length,3);
  const a=result.files.find(file=>file.file==='src/a.ts');
  assert.deepEqual(a.memberships.map(m=>m.entity),['Alpha']);
  assert.equal(a.hash,hash(fs.readFileSync(path.join(root,'src','a.ts'))));
  assert.equal(a.imports[0].target,'src/b.ts');assert.equal(a.imports[0].verified,true);
  assert.equal(a.imports[0].specifier,'./b');assert.ok(a.exports.some(item=>item.name==='a'));
  const testFile=result.files.find(file=>file.file==='src/a.test.ts');
  assert.deepEqual(testFile.tests.map(item=>item.name),['adds the imported value']);
  const doc=result.files.find(file=>file.file==='docs/entities/alpha.md');
  assert.equal(doc.doc.title,'Alpha');assert.ok(doc.doc.links.length===0);
  assert.deepEqual(result.examined,['src/a.ts','src/a.test.ts','docs/entities/alpha.md']);
});

test('persisted rail facts survive reload and replace stale import and test edges for the same file',async t=>{
  const {root,file}=fixture();t.after(()=>cleanup(root));
  const first=await runGraphRail(root,['src/a.ts','src/a.test.ts']);
  const saved=persistGraphEffects(root,first);
  assert.equal(saved.status,'synced');assert.equal(saved.files,2);assert.equal(saved.changed,2);
  assert.equal(graphStoreSummary(root).effects,2);
  assert.equal(readGraphEffects(root).files.length,2);
  assert.equal(read(file,"SELECT count(*) n FROM graph_relationships WHERE kind='file_import' AND source_id='src/a.ts'")[0].n,1);
  assert.equal(read(file,"SELECT count(*) n FROM graph_relationships WHERE kind='test_method' AND source_id='src/a.test.ts'")[0].n,1);
  fs.writeFileSync(path.join(root,'src','a.ts'),'// Entity: Alpha\n// Relationship: No longer imports the value.\nexport const a = 1;\n');
  const second=await runGraphRail(root,['src/a.ts']);
  assert.equal(second.files[0].imports.length,0);
  const again=persistGraphEffects(root,second);
  assert.equal(again.status,'synced');assert.equal(again.changed,1);
  assert.equal(read(file,"SELECT count(*) n FROM graph_relationships WHERE kind='file_import' AND source_id='src/a.ts'")[0].n,0);
  assert.equal(read(file,"SELECT count(*) n FROM graph_effects WHERE path='src/a.ts' AND content_hash='"+first.files[0].hash+"'")[0].n,0);
  assert.equal(read(file,"SELECT count(*) n FROM graph_relationships WHERE kind='test_method' AND source_id='src/a.test.ts'")[0].n,1);
  assert.equal(readGraphEffects(root).files.find(item=>item.file==='src/a.ts').hash,second.files[0].hash);
  assert.equal(graphStoreSummary(root).failed,0);
});
