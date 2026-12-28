// Entity: Change Review
// Relationship: Exercises a real Git baseline across edits, a commit, a rename and ignored deletions.
// Entity: Agent Integration
// Relationship: Verifies one-shot review delivery and independent test selections within one worktree.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {compareGit,gitRefs,reviewFile} from '../../server/git-tools.mjs';
import {openView,reportSelection,visualTool,closeViews} from '../../server/visual.mjs';
import {recordSavedPath} from '../../server/knowledge.mjs';

test('proposal survives navigation, selected tests, commits and branch comparison',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'forest-review-'));
  t.after(()=>{closeViews();fs.rmSync(root,{recursive:true,force:true});});
  const git=(...a)=>execFileSync('git',['-C',root,'-c','user.name=Test','-c','user.email=test@localhost','-c','commit.gpgsign=false',...a],{encoding:'utf8',windowsHide:true}).trim();
  const put=(file,text)=>fs.writeFileSync(path.join(root,file),text+'\n');
  git('init','-q','-b','main');
  for(const file of ['a.ts','b.ts','c.ts','other.ts','prior.ts','old.ts','hidden.ts','a.test.ts'])put(file,'// '+file);
  put('.cbmignore','hidden.ts');
  git('add','.');git('commit','-qm','Before');git('branch','before');
  put('prior.ts','earlier');
  for(const file of ['a.ts','b.ts','c.ts','other.ts','prior.ts','old.ts','a.test.ts'])recordSavedPath(root,file);
  let close;
  openView(root,'only',{writeHead(){},write(){},once(_event,fn){close=fn;},end(){close();}});
  const focus=(action,data={})=>visualTool(root,'focus_files',{repo:root,view:'only',action,...data});
  const {plan}=focus('propose',{files:['a.ts','b.ts','c.ts'],tests:['a.test.ts'],startCommit:git('rev-parse','HEAD'),preexisting:['prior.ts']});
  assert.deepEqual(plan.preexisting,['prior.ts']);
  const selectionTarget={kind:'file',id:'file:other.ts',name:'other.ts',file:'other.ts',entities:[]};
  reportSelection(root,{view:'only',files:['other.ts'],tests:['a.test.ts'],plan,selectionTarget});
  assert.deepEqual(visualTool(root,'get_selection',{repo:root,view:'only'}).views[0].selectionTarget,selectionTarget);
  assert.throws(()=>focus('arm',{tests:['other.ts']}));
  focus('arm',{tests:plan.tests});assert.deepEqual(focus('finish').tests,plan.tests);assert.equal(focus('finish'),null);
  put('a.ts','changed');git('add','a.ts');put('a.ts','latest');
  put('b.ts','changed');put('other.ts','unexpected');put('new.ts','new');
  git('mv','old.ts','renamed.ts');git('rm','-q','hidden.ts');
  const compare=()=>visualTool(root,'get_selection',{repo:root,view:'only',compare:true}).views[0].comparison;
  assert.deepEqual(compare().checkedChanged,['a.ts','b.ts']);assert.deepEqual(compare().checkedUnchanged,['c.ts']);
  assert.equal(compare().uncheckedCount,4);
  const before=compareGit(root,plan.startCommit);
  assert.equal(before.entries.length,6);assert.equal(before.entries.find(e=>e.path==='renamed.ts').from,'old.ts');
  const file=reviewFile(root,'a.ts',before);
  assert.equal(file.original,'// a.ts\n');assert.equal(file.modified,'latest\n');assert.match(file.diff,/\+latest/);
  assert.equal(reviewFile(root,'new.ts',before).modified,'new\n');
  git('commit','-qm','During');
  assert.equal(compareGit(root,'HEAD').entries.length,5);
  const base=gitRefs(root).branches.find(b=>b.name==='before');
  const after=compareGit(root,base.hash);
  assert.equal(after.entries.length,6);
  assert.equal(after.entries.find(e=>e.path==='renamed.ts').from,'old.ts');
  assert.throws(()=>reviewFile(root,'hidden.ts',after));
  assert.throws(()=>compareGit(root,'--output=bad'));
  assert.throws(()=>compareGit(root,'HEAD~1'));
  assert.deepEqual(compare().checkedChanged,['a.ts','b.ts']);
  git('rm','-q','c.ts');
  assert.equal(reviewFile(root,'c.ts',compareGit(root,plan.startCommit)).modified,'');
  assert.throws(()=>visualTool(root,'get_selection',{repo:path.dirname(root)}));
});
