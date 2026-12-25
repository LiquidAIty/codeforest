// Entity: Agent Integration
// Relationship: Completes one approved test and Git review in the active worktree at Codex Stop.
import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
async function finish(){
  let input='';
  for await(const part of process.stdin)input+=part;
  const event=JSON.parse(input);
  if(event.hook_event_name!=='Stop'||event.stop_hook_active||!event.cwd)return;
  const repo=realpathSync(execFileSync('git',['-C',event.cwd,'rev-parse','--show-toplevel'],{encoding:'utf8',timeout:2500,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim());
  const response=await fetch('http://127.0.0.1:5288/api/codeforest/mcp',{method:'POST',redirect:'error',
    headers:{'content-type':'application/json'},signal:AbortSignal.timeout(190000),
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'focus_files',arguments:{repo,action:'finish'}}})});
  await response.text();
}
try{await finish();}catch{/* An unavailable companion must never block chat. */}
process.stdout.write('{}\n');
