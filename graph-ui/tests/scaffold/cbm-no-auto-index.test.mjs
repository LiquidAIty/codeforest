// Entity: CodeGraph
// Relationship: Checks that CBM reads do not index and an explicit indexing request does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openIndex,releaseIndexes,searchIndex} from '../../server/codegraph-session.mjs';
import {prepareInventory} from '../../server/knowledge.mjs';

test('opening or searching an unindexed folder never starts an index',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cf-no-index-'));
  const fake=path.join(root,'fake.cjs'),log=path.join(root,'calls.log'),state=path.join(root,'indexed.flag');
  fs.writeFileSync(path.join(root,'sample.ts'),'export const sample = 1;\n');
  fs.writeFileSync(fake,`
    const fs=require('node:fs');
      const argv=process.argv;const name=argv[argv.indexOf('--json')+1];fs.appendFileSync(process.env.CF_FAKE_LOG,name+'\\n');let value;
      if(name==='list_projects')value={projects:fs.existsSync(process.env.CF_FAKE_STATE)?[{name:'fixture',root_path:process.cwd()}]:[],has_more:false};
      else if(name==='index_repository'){fs.writeFileSync(process.env.CF_FAKE_STATE,'indexed');value={project:'fixture'}}
      else if(name==='index_status')value={root_path:process.cwd(),status:'ready',indexed_at:'fixture',nodes:1,edges:0};
      else if(name==='query_graph')value={rows:[['sample.ts']],has_more:false};
      else value={rows:[],total:0,has_more:false};
      process.stdout.write(JSON.stringify({structuredContent:value,isError:false})+'\\n');process.exit(0);
  `);
  const old={cli:process.env.CODEGRAPH_CLI,options:process.env.NODE_OPTIONS,log:process.env.CF_FAKE_LOG,state:process.env.CF_FAKE_STATE};
  process.env.CODEGRAPH_CLI=process.execPath;process.env.NODE_OPTIONS='--require='+fake;
  process.env.CF_FAKE_LOG=log;process.env.CF_FAKE_STATE=state;
  t.after(async()=>{releaseIndexes();for(const [key,value] of Object.entries({CODEGRAPH_CLI:old.cli,NODE_OPTIONS:old.options,CF_FAKE_LOG:old.log,CF_FAKE_STATE:old.state})){
    if(value===undefined)delete process.env[key];else process.env[key]=value;
  }await new Promise(resolve=>setTimeout(resolve,250));await fs.promises.rm(root,{recursive:true,force:true,maxRetries:30,retryDelay:100});});
  const graph=await prepareInventory(root);
  assert.equal(graph.indexAvailable,false);assert.equal(graph.inventory.length,0);
  await assert.rejects(searchIndex(root,{query:'sample'}),/No Code Based Memory index/);
  assert.equal(fs.readFileSync(log,'utf8').includes('index_repository'),false);
  await openIndex(root,true);
  assert.equal(fs.readFileSync(log,'utf8').split('\n').filter(value=>value==='index_repository').length,1);
  assert.deepEqual((await prepareInventory(root,true)).inventory.map(file=>file.file),['sample.ts']);
  await openIndex(root,true);
  assert.equal(fs.readFileSync(log,'utf8').split('\n').filter(value=>value==='index_repository').length,2);
});
