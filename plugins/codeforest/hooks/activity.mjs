// Entity: Agent Integration
// Relationship: Sends normalized Codex tool activity to the local CodeForest Activity view.
import {execFileSync} from 'node:child_process';
import {realpathSync} from 'node:fs';

function patchFiles(command){
  return [...command.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)]
    .map(match=>match[1].trim()).filter(Boolean).slice(0,100);
}

async function report(){
  let input='';
  for await(const part of process.stdin)input+=part;
  const event=JSON.parse(input);
  if(process.env.CODEFOREST_MANAGED_CODEX||!event.cwd||!event.tool_use_id)return;
  if(!['PreToolUse','PostToolUse'].includes(event.hook_event_name))return;
  const name=String(event.tool_name||''),command=typeof event.tool_input?.command==='string'?event.tool_input.command:'';
  const shell=['Bash','exec_command','shell_command'].includes(name),edit=name==='apply_patch';
  if(!shell&&!edit)return;
  const files=edit?patchFiles(command):[];
  if(edit?!files.length:!command)return;
  const repo=realpathSync(execFileSync('git',['-C',event.cwd,'rev-parse','--show-toplevel'],
    {encoding:'utf8',timeout:2500,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim());
  await fetch('http://127.0.0.1:5288/api/codeforest/activity/hooks',{method:'POST',redirect:'error',
    headers:{'content-type':'application/json'},signal:AbortSignal.timeout(800),
    body:JSON.stringify({repo,cwd:event.cwd,toolUseId:`${event.session_id||'codex'}:${event.tool_use_id}`,
      tool:shell?'shell':'edit',phase:event.hook_event_name==='PreToolUse'?'start':'end',
      command:shell?command.slice(0,1600):undefined,files:edit?files:undefined})});
}

try{await report();}catch{/* An unavailable companion must never block a Codex tool call. */}
process.stdout.write('{}\n');
