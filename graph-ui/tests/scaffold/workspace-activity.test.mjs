// Entity: Agent Integration
// Relationship: Verifies repository-scoped activity retains its source while unrelated workspaces stay isolated.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {getWorkspaceActivity,publishWorkspaceActivity} from '../../server/workspace-activity.mjs';

test('merges source-labelled activity only for the same canonical workspace',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-sync-'));
  const other=fs.mkdtempSync(path.join(os.tmpdir(),'codeforest-sync-other-'));
  try{
    publishWorkspaceActivity(root,{id:'builder',label:'Builder'},{available:true,commands:[
      {id:'a',name:'read_file',command:'read a.ts',state:'complete',startedAt:1,endedAt:2,output:'ok'}],messages:[],active:0});
    publishWorkspaceActivity(root.replaceAll('\\','/'),{id:'dsh',label:'DeepSeek'},{available:true,commands:[
      {id:'b',name:'grep',command:'grep parser',state:'running',startedAt:2,output:''}],messages:[],active:1});
    const merged=getWorkspaceActivity(root);
    assert.equal(merged.commands.length,2);
    assert.equal(merged.active,1);
    assert.deepEqual(new Set(merged.commands.map(command=>command.source)),new Set(['Builder','DeepSeek']));
    assert.equal(getWorkspaceActivity(other),null);
  }finally{
    fs.rmSync(root,{recursive:true,force:true});
    fs.rmSync(other,{recursive:true,force:true});
  }
});
