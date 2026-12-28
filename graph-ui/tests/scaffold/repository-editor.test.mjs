// Entity: Source Editing
// Relationship: Exercises conflict rejection and byte preservation on disposable Git worktrees.
// Entity: Entity Wiki
// Relationship: Verifies page creation, title validation, and read protection for repository documents.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createPage,readEditor,saveEditor} from '../../server/editor.mjs';
import {recordSavedPath,repositoryGraph} from '../../server/knowledge.mjs';
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-edit-'));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
test('saves full UTF-8 and UTF-16 source with existing BOM, CRLF and non-ASCII content',t=>{
  const root=setup(t);
  for(const enc of ['utf8','utf16le']){
    const file='test-'+enc+'.ts';
    const text='\ufeff// π\r\nconst price = 12;\r\n';
    fs.writeFileSync(path.join(root,file),Buffer.from(text,enc));
    recordSavedPath(root,file);
  }
  for(const enc of ['utf8','utf16le']){
    const file='test-'+enc+'.ts';
    const before=readEditor(root,file);
    const after=saveEditor(root,{file,revision:before.revision,content:'// π\nconst price = 13;\n'});
    assert.deepEqual(readEditor(root,file),after);
    assert.equal(fs.readFileSync(path.join(root,file),enc),'\ufeff// π\r\nconst price = 13;\r\n');
  }
});
test('rejects another writer and refuses traversal, ignored files and credentials',t=>{
  const root=setup(t);
  for(const file of ['.env','secrets.json','ignored.ts','code.ts'])fs.writeFileSync(path.join(root,file),'original');
  fs.writeFileSync(path.join(root,'.cbmignore'),'ignored.ts\n');
  recordSavedPath(root,'code.ts');
  const before=readEditor(root,'code.ts');
  fs.writeFileSync(path.join(root,'code.ts'),'external change');
  assert.throws(()=>saveEditor(root,{...before,content:'draft'}),/changed on disk/);
  assert.equal(fs.readFileSync(path.join(root,'code.ts'),'utf8'),'external change');
  for(const f of ['.env','secrets.json','ignored.ts','../file.ts','.git/config'])assert.throws(()=>readEditor(root,f));
});
test('creates a canonical page once, preserving files shared by two features',t=>{
  const root=setup(t);
  fs.writeFileSync(path.join(root,'model.ts'),'// Entity: Totals\n// Relationship: Adds charges.\n// Entity: Reports\n// Relationship: Provides report totals.\nexport const sum=1;');
  recordSavedPath(root,'model.ts');
  assert.equal(createPage(root,'Totals').file,'docs/entities/totals.md');
  assert.throws(()=>createPage(root,'TOTALS'));
  assert.throws(()=>createPage(root,'../private'));
  createPage(root,'Reports');
  const result=repositoryGraph(root,true);
  assert.equal(result.summaries.filter(e=>e.page).length,2);
  assert.equal(result.bundle.code.length,1);
  assert.equal(result.bundle.code[0].entities.length,2);
});
