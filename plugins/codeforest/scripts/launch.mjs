// Entity: Application Startup
// Relationship: Finds an explicitly configured checkout or the adjacent developer tree and opens its loopback service.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
const here=fileURLToPath(new URL('..',import.meta.url));
const base=process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share');
const userInstall=path.join(base,'CodeForest','source');
const candidates=[process.env.CODEFOREST_HOME,path.resolve(here,'../..'),userInstall].filter(Boolean);
const launch=candidates.map(p=>path.resolve(p,'graph-ui/server/launch.mjs')).find(p=>fs.existsSync(p));
if(!launch)throw Error('Install the local CodeForest checkout with setup.mjs or set CODEFOREST_HOME.');
const result=spawnSync(process.execPath,[launch,...process.argv.slice(2)],{stdio:'inherit',windowsHide:true});
process.exitCode=result.status??1;
