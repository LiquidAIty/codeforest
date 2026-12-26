// Entity: Application Startup
// Relationship: Serves the built graph and the existing workspace API only on the Windows user's loopback interface.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {repositoryFor} from './active-repo.mjs';
import {codeForestApi} from './codeforest-api.mjs';

const port=Number(process.env.CODEFOREST_WORKSPACE_PORT||5288);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid workspace port');
if(process.argv[2]){
  const selected=repositoryFor(process.argv[2]);
  if(!selected)throw Error('Select an existing Git worktree.');
  process.env.CODEFOREST_EXAMPLE=selected;
}
const assets=new Map([['/','text/html'],['/app.js','text/javascript'],['/app.css','text/css'],['/hex.svg','image/svg+xml']]);
let handler;
const server=createServer((req,res)=>{
  const host=req.headers.host;
  const moduleRequest=req.method==='GET'&&/^\/api\/codeforest\/(?:workbench\.js|editor\/(?:main\.css|(?:main|typescript|editor|html|json|css)\.js))$/.test(req.url||'');
  const localOrigin=/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin||'');
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(host)||
     req.headers.origin&&req.headers.origin!=='http://'+host&&!(moduleRequest&&localOrigin)||
     req.headers['sec-fetch-site']==='cross-site'&&!moduleRequest){
    res.writeHead(403).end();return;
  }
  if(req.method==='POST'&&!req.headers['content-type']?.startsWith('application/json')){res.writeHead(415).end();return;}
  const uri=new URL(req.url,'http://'+host);
  if(req.method==='GET'&&assets.has(uri.pathname)){
    const file=uri.pathname==='/'?'index.html':uri.pathname.slice(1);
    const data=readFileSync(fileURLToPath(new URL('../workspace/'+file,import.meta.url)));
    res.writeHead(200,{'content-type':assets.get(uri.pathname)+';charset=utf-8','cache-control':'no-cache',
      'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer'});res.end(data);return;
  }
  Promise.resolve(handler(req,res,()=>res.writeHead(404).end())).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end();});
});
codeForestApi().configureServer({httpServer:server,middlewares:{use(fn){handler=fn;}}});
server.listen(port,'127.0.0.1',()=>console.log('CodeForest workspace ready on loopback port '+port));
