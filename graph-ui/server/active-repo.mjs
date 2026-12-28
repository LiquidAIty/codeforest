// Entity: Repository Selection
// Relationship: Resolves selected local folders to canonical paths and locates the installed example.
// Entity: Application Startup
// Relationship: Resolves an existing local folder and chooses the initial host workspace.
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

function isDirectory(value) {
  try { return fs.statSync(value).isDirectory(); } catch { return false; }
}

function candidate(value) {
  if (!value||!isDirectory(value)) return null;
  try{return fs.realpathSync.native(path.resolve(value));}catch{return null;}
}


export function exampleRoot(){
  const base=process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share');
  const installed=process.env.CODEFOREST_EXAMPLE||path.join(base,'CodeForest','example');
  const fallback=fileURLToPath(new URL('../../',import.meta.url));
  return (candidate(installed)||candidate(fallback)||'').replaceAll('\\','/');
}
export function activeRepository(){
  const root=exampleRoot();
  return {root,name:path.basename(root),source:'example'};
}
export function repositoryFor(value) {
  const root = typeof value==='string'&&path.isAbsolute(value)&&candidate(value);
  return root ? root.replace(/\\/g, '/') : '';
}
