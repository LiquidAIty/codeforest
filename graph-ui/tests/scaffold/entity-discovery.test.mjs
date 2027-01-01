// Entity: Agent Integration
// Relationship: Verifies proposal targets, separate Wiki context and checked Git changes through the visual MCP operation.
// Entity: CodeGraph
// Relationship: Checks repository discovery, emitted TypeScript import paths and ignore rules.
// Entity: Change Review
// Relationship: Checks staged, untracked and deleted paths against the graph's ignore policy.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {inspectHeader,scanCodeGraph} from '../../server/codegraph.mjs';
import { gitStatus, gitDiff } from '../../server/git-tools.mjs';
import {openView,reportSelection,visualTool,closeViews} from '../../server/visual.mjs';
import { prepareInventory, recordSavedPath, getEntity, listEntities, repositoryGraph, knowledge } from '../../server/knowledge.mjs';

test('discovers nested code, service modules and Python imports without inferring a category from a name',()=> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-entities-'));
  const put = (name, contents) => {
    const dest=path.join(root,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,contents);
  };
  try {
    execFileSync('git',['init','-q',root],{windowsHide:true});
    put('graph-ui/server/knowledge.mjs','// Entity: CodeGraph\n// Relationship: Resolves annotations.\nexport const read=()=>{};\n');
    put('graph-ui/tests/a.test.mjs',"import { read } from '../server/knowledge.mjs';");
    put('services/review/book.py','# Entity: Documents\n# Relationship: Reads a document.\ndef read(): pass');
    put('services/review/test_book.py','from .book import read');
    put('services/review/test_import.py','from review.book import read');
    put('services/review/Documents.py','def unrelated(): pass');
    put('apps/plugin/index.py','# Entity: Plugin\n# Relationship: Installs a hook.');
    put('vendor/invalid.py','# Entity: Vendor\n# Relationship: Excluded.');
    put('.codeforest/state.py','# Entity: Evidence\n# Relationship: Excluded.');
    for(const file of ['graph-ui/server/knowledge.mjs','graph-ui/tests/a.test.mjs','services/review/book.py','services/review/test_book.py','services/review/test_import.py','services/review/Documents.py','apps/plugin/index.py'])recordSavedPath(root,file);
    assert.deepEqual(listEntities(root).entities.map(e=>e.name),['CodeGraph','Documents','Plugin']);
    const result=getEntity(root,['Documents','CodeGraph']);
    assert.equal(result.code.length,2);
    assert.equal(result.tests.length,3);
    assert.deepEqual(result.tests.find(t=>t.file.endsWith('test_book.py')).linkedFiles,['services/review/book.py']);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

test('associates TypeScript tests importing emitted extensions with existing source',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-imports-'));
  try {
    execFileSync('git',['init','-q',root],{windowsHide:true});
    fs.writeFileSync(path.join(root,'amount.ts'),'// Entity: Totals\n// Relationship: Adds amounts.\nexport const sum=()=>0;');
    fs.writeFileSync(path.join(root,'amount.test.ts'),"import {sum} from './amount.js';");
    fs.writeFileSync(path.join(root,'unrelated.test.ts'),"import {other} from './absent.js';");
    for(const file of ['amount.ts','amount.test.ts','unrelated.test.ts'])recordSavedPath(root,file);
    const bundle=getEntity(root,['Totals']);
    assert.deepEqual(bundle.tests.map(t=>[t.file,t.linkedFiles]),[['amount.test.ts',['amount.ts']]]);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

test('a test file keeps its authored Entity membership beside imported source context',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-membership-'));
  try{
    execFileSync('git',['init','-q',root],{windowsHide:true});
    fs.writeFileSync(path.join(root,'source.ts'),'// Entity: Source\n// Relationship: Supplies the source value.\nexport const source=1;');
    fs.writeFileSync(path.join(root,'source.test.ts'),'// Entity: Test Suite\n// Relationship: Checks the source value.\nimport {source} from "./source";');
    for(const file of ['source.ts','source.test.ts'])recordSavedPath(root,file);
    const record=knowledge(root).files.get('source.test.ts');
    assert.deepEqual(record.entities,['Test Suite']);
    assert.deepEqual(record.inferredEntities,['Source']);
    assert.deepEqual(getEntity(root,['Test Suite']).tests.map(test=>test.file),['source.test.ts']);
    assert.deepEqual(getEntity(root,['Source']).tests.map(test=>test.file),['source.test.ts']);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});

test('applies ignore rules to Git changes including deletions and to the file graph',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-ignore-'));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{windowsHide:true});
  const put=(p,value)=>fs.writeFileSync(path.join(root,p),value);
  try{
    git('init','-q');
    fs.mkdirSync(path.join(root,'private'));
    put('.cbmignore','private/*\n!private/public.js\n');
    for(const f of ['.env.local','credentials.json','private/internal.js','private/public.js','private/gone.js','docs.md','gone.ts'])put(f,'old\n');
    git('add','.');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','fixture');
    for(const f of ['.env.local','credentials.json','private/internal.js','private/public.js','docs.md','private/new.md','example.env.local','new.ts'])put(f,'updated\n');
    fs.unlinkSync(path.join(root,'private/gone.js'));
    fs.unlinkSync(path.join(root,'gone.ts'));
    git('add','--','private/gone.js','docs.md');
    for(const file of ['private/public.js','docs.md','new.ts'])recordSavedPath(root,file);
    const status=gitStatus(root,true);
    const paths=status.entries.map(e=>e.path);
    assert.deepEqual(paths.sort(),['docs.md','gone.ts','new.ts','private/public.js']);
    assert.equal(status.excluded,6);
    const files=repositoryGraph(root).inventory.map(f=>f.file);
    for(const p of ['private/internal.js','private/gone.js','private/new.md','.env.local','example.env.local','credentials.json']){
      assert.equal(files.includes(p),false);
      assert.throws(()=>gitDiff(root,p,status),/eligible changed file/);
    }
    assert.ok(files.includes('private/public.js'));
    assert.match(gitDiff(root,'docs.md').diff,/\+updated/);
    assert.match(gitDiff(root,'new.ts').diff,/\+updated/);
    assert.match(gitDiff(root,'gone.ts').diff,/-old/);
    put('.cbmignore','private/*\ndocs.md\n');
    assert.equal(repositoryGraph(root).inventory.some(f=>f.file==='docs.md'),false);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('recognizes Python preambles, preserves crossover and rejects late or broken pairs',()=>{
  const pair='# Entity: Invoices\n# Relationship: Calculates invoice totals.';
  const text='"""A module.\nMore detail."""\nfrom __future__ import annotations\n'+pair+'\n# Entity: Reports\n# Relationship: Supplies the report subtotal.\nimport math';
  assert.deepEqual(inspectHeader(text,'amount.py').pairs.map(p=>p.entity),['Invoices','Reports']);
  assert.equal(inspectHeader('def run():\n  pass\n'+pair,'run.py').status,'missing');
  assert.equal(inspectHeader('// Entity: Invoices\n\n// Relationship: Example.','amount.js').status,'malformed');
  assert.equal(inspectHeader('export const id=2;','id.ts').status,'missing');
});

test('scans changed, missing and individual files without assigning an Entity',()=>{
  const inventory=[{file:'a.ts',header:'missing'},{file:'b.ts',header:'review'},{file:'c.ts',header:'missing'}];
  const k={inventory,files:new Map(inventory.map(f=>[f.file,{relationships:[]}])),tests:new Map(),docs:new Map()};
  const git={entries:[{path:'a.ts',code:'??'},{path:'b.ts',code:' M'}],total:2,excluded:0};
  const layout={nodes:[{id:1,file_path:'a.ts'},{id:2,file_path:'b.ts'}],edges:[{source:1,target:2,type:'IMPORTS'}]};
  const scan=scanCodeGraph(k,git,{},layout);
  assert.deepEqual(scan.files.map(f=>f.file),['a.ts','b.ts']);
  assert.equal(scan.files[0].neighbors[0].via,'Outgoing IMPORTS');
  assert.deepEqual(scan.files[0].pairs,[]);
  assert.deepEqual(scanCodeGraph(k,git,{scope:'uncategorized'}).files.map(f=>f.file),['a.ts','c.ts']);
  assert.equal(scanCodeGraph(k,git,{file:'c.ts'}).total,1);
  assert.equal(scanCodeGraph(k,git,{scope:'all'}).total,3);
});

test('an MCP proposal groups Wiki context separately from edit and test targets and compares Git',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-propose-'));
  t.after(()=>{closeViews();fs.rmSync(root,{recursive:true,force:true});});
  execFileSync('git',['init','-q',root],{windowsHide:true});
  fs.mkdirSync(path.join(root,'docs/entities'),{recursive:true});
  fs.writeFileSync(path.join(root,'docs/entities/totals.md'),'# Totals\n\nCompute totals.');
  fs.writeFileSync(path.join(root,'sum.ts'),'// Entity: Totals\n// Relationship: Adds amounts.\nexport const sum=1;');
  fs.writeFileSync(path.join(root,'sum.test.ts'),"import {sum} from './sum';");
  for(const file of ['docs/entities/totals.md','sum.ts','sum.test.ts'])recordSavedPath(root,file);
  const events=[];
  let closed;
  openView(root,'one',{writeHead(){},write(row){events.push(JSON.parse(row.slice(6)));},once(_event,cb){closed=cb;},end(){closed();}});
  const result=visualTool(root,'focus_files',{repo:root,view:'one',action:'propose',entities:['Totals'],files:['sum.ts'],tests:['sum.test.ts']});
  assert.deepEqual(result.pages,['docs/entities/totals.md']);
  assert.deepEqual(events.at(-1).files,['sum.ts']);
  assert.deepEqual(events.at(-1).tests,['sum.test.ts']);
  reportSelection(root,{...events.at(-1),view:'one'});
  const {comparison}=visualTool(root,'get_selection',{repo:root,view:'one',compare:true}).views[0];
  assert.deepEqual(comparison.checkedChanged,['sum.ts']);
  assert.deepEqual(comparison.uncheckedChanges.map(e=>e.path).sort(),['docs/entities/totals.md','sum.test.ts']);
  reportSelection(root,{view:'one',files:[],tests:['sum.test.ts'],plan:result.plan,follow:false});
  assert.equal(visualTool(root,'focus_files',{repo:root,view:'one',action:'review'}).following,false);
  assert.deepEqual(visualTool(root,'get_selection',{repo:root,compare:true}).views[0].comparison.checkedChanged,['sum.ts']);
  assert.equal(comparison.uncheckedChanges[0].path,'docs/entities/totals.md');
  assert.throws(()=>visualTool(root,'focus_files',{repo:root,action:'propose',files:['../outside']}),/Unknown/);
});

test('saved paths are available without discovering new unindexed files',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-startup-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  fs.writeFileSync(path.join(root,'.cbmignore'),'ignored.ts\n');
  fs.writeFileSync(path.join(root,'visible.ts'),'export const visible=true;');
  fs.writeFileSync(path.join(root,'ignored.ts'),'ignored');
  const left=recordSavedPath(root,'visible.ts');
  assert.ok(left.inventory.some(f=>f.file==='visible.ts'));
  assert.ok(!repositoryGraph(root).inventory.some(f=>f.file==='ignored.ts'));
  fs.writeFileSync(path.join(root,'new.ts'),'export const fresh=true;');
  assert.ok(!repositoryGraph(root).inventory.some(f=>f.file==='new.ts'));
  assert.ok(recordSavedPath(root,'new.ts').inventory.some(f=>f.file==='new.ts'));
});
