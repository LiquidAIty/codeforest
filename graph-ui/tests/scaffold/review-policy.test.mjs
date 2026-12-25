// Entity: Change Review
// Relationship: Checks that polling and on-demand review apply the same ignore rules to literal filenames and private runtime state.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {gitStatus,pollStatus} from '../../server/git-tools.mjs';
import {verificationFromViews} from '../../server/provider.mjs';
import {privatePath} from '../../server/knowledge.mjs';

test('unborn worktree, spaces, brackets, ignored paths, private files and repeated reads',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-visibility-'));
  execFileSync('git',['init','-q',root],{windowsHide:true});
  const put=(name,body)=>fs.writeFileSync(path.join(root,name),body);
  put('.cbmignore','skip/\n*.private\n');
  fs.mkdirSync(path.join(root,'skip'));
  for(const name of ['skip/extra.ts','one [a].ts','--flag.ts','x.private','state.sqlite','state.sqlite-wal','.env.local'])put(name,'x');
  const pending=pollStatus(root);assert.equal(pollStatus(root),pending);
  const first=await pending,paths=v=>v.entries.map(e=>e.path).sort();
  assert.deepEqual(paths(first),['--flag.ts','.cbmignore','one [a].ts']);
  assert.deepEqual(paths(gitStatus(root,true)),paths(first));
  put('other.ts','x');assert.deepEqual(paths(await pollStatus(root)),[...paths(first),'other.ts']);
  assert.equal(first.excluded,5); // Two ignore matches, two SQLite files and one dotenv file.
});
test('database state stays private and migration source stays available',()=>{
  for(const p of ['db/full_backup.sql','data.dump','x.sqlite3','foo.db-shm','x.sqlite-wal','db/users/id/.engraphis.sqlite.migration.lock'])assert.ok(privatePath(p),p);
  assert.equal(privatePath('db/migrations/001.sql'),false);
  assert.equal(privatePath('config/env.ts'),false);
});

test('one runner result remains one result across multiple open views',()=>{
  const verification={running:false,stale:0,summary:{total:20,passed:17,failed:3,skipped:0},failedFiles:['a.ts','b.ts']};
  const item={verification};
  const result=verificationFromViews([item,structuredClone(item),structuredClone(item),{}]);
  assert.equal(result.summary.total,20);
  assert.equal(result.summary.failed,3);
  assert.equal(result.failedFiles.length,2);
  assert.equal(result.reportingViews,3);
  assert.equal(verificationFromViews([{},{}]),null);
  assert.deepEqual(verificationFromViews([item,{verification:{...verification,stale:1}}]),{state:'unavailable',reason:'different_view_results'});
});
