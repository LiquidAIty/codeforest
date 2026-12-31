import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
const child=spawn('codebase-memory-mcp',[],{stdio:['pipe','pipe','ignore'],windowsHide:true});
const rl=createInterface({input:child.stdout});
let id=0; const send=(m)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');
const wait=new Promise(res=>{rl.on('line',l=>{try{const m=JSON.parse(l); if(m.id===2 && m.result?.tools){ const t=m.result.tools.find(x=>x.name==='index_repository'); console.log(JSON.stringify(t,null,1)); res(); }}catch{}})});
send({id:1,method:'initialize',params:{protocolVersion:'2025-03-26',clientInfo:{name:'probe',version:'1'},capabilities:{}}});
setTimeout(()=>send({id:2,method:'tools/list',params:{}}),1500);
await wait; child.kill();

