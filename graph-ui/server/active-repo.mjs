// Entity: Repository Selection
// Relationship: Resolves explicit worktrees and locates the installed CodeForest example without reading any conversation.
// Entity: Application Startup
// Relationship: Resolves an existing local folder to a Git root and chooses the initial host workspace.
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

function isDirectory(value) {
  try { return fs.statSync(value).isDirectory(); } catch { return false; }
}

function gitRootOf(dir) {
  let cursor = dir ? path.resolve(dir) : '';
  for (let depth = 0; depth < 40 && cursor; depth += 1) {
    if (fs.existsSync(path.join(cursor, '.git'))) return cursor;
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return '';
}

function candidate(value) {
  if (!value||!isDirectory(value)) return null;
  const resolved = gitRootOf(value);
  if(!resolved)return null;
  try{return fs.realpathSync.native(resolved);}catch{return resolved;}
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
