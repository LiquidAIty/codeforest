// Entity: Agent Integration
// Relationship: Verifies the Codex plugin hooks project sanitized shell and edit activity without requiring an App Server process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CodexActivity} from '../../server/codex-activity.mjs';

const root=process.cwd();
test('projects Codex plugin hook calls into shell and edit activity without leaving the worktree',()=>{
  const live=new CodexActivity(root);
  assert.equal(live.observeHook({tool:'shell',phase:'start',toolUseId:'hook-1',command:'git status --short'}),true);
  assert.deepEqual(live.snapshot(true,true).commands.map(({name,command,state})=>({name,command,state})),
    [{name:'shell',command:'git status --short',state:'running'}]);
  live.observeHook({tool:'shell',phase:'end',toolUseId:'hook-1',command:'git status --short'});
  assert.equal(live.observeHook({tool:'edit',phase:'start',toolUseId:'hook-2',cwd:root,
    files:['src/entry.ts','../outside.ts','.env']}),true);
  const work=live.snapshot(true,true);
  assert.equal(work.active,1);
  assert.deepEqual(work.commands.map(({name,files,fileEffect})=>({name,files,fileEffect})),[
    {name:'shell',files:[],fileEffect:'read'},
    {name:'edit',files:['src/entry.ts'],fileEffect:'edit'},
  ]);
  live.observeHook({tool:'edit',phase:'end',toolUseId:'hook-2'});
  assert.equal(live.snapshot(true,true).active,0);
  assert.doesNotMatch(JSON.stringify(live.snapshot(true,true)),/outside\.ts|\.env/);
});

test('uses explicit read, search, and test targets from observed shell calls',()=>{
  const live=new CodexActivity(root);
  live.observeHook({tool:'shell',phase:'start',toolUseId:'targets',cwd:root,
    command:'Get-Content "src/read me.ts"; rg -n "src/pattern.ts" src/search.ts; node --test test/run.test.mjs; rg -g "*.ts" term'});
  live.observeHook({tool:'shell',phase:'end',toolUseId:'targets'});
  assert.deepEqual(live.snapshot(true,true).commands[0].files,
    ['src/read me.ts','src/search.ts','test/run.test.mjs']);
});
