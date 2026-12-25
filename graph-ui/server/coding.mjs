// Entity: Agent Integration
// Relationship: Resolves trusted Git worktrees and keeps CodeForest request state under the repository's private Git directory.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {runGit} from './git-tools.mjs';

const canonical=p=>fs.realpathSync.native(path.resolve(p));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function verifyRoot(root){
  const actual=canonical(root);
  if(actual!==canonical(runGit(actual,['rev-parse','--show-toplevel']).trim()))throw Error('worktree_required');
  return actual;
}
export function stateRoot(root,repositoryId){
  if(!uuid.test(repositoryId))throw Error('invalid_repository');
  const git=gitDirectory(root);
  const dir=path.join(git,'codeforest',repositoryId);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(canonical(dir)!==dir)throw Error('invalid_binding');
  return dir;
}
function gitDirectory(root){
  const candidate=path.join(root,'.git');
  const info=fs.lstatSync(candidate);
  if(info.isDirectory())return canonical(candidate);
  if(!info.isFile())throw Error('invalid_git_directory');
  return canonical(runGit(root,['rev-parse','--absolute-git-dir']).trim());
}
export function repositoryIdentity(root){
  const git=gitDirectory(root);
  const stat=fs.statSync(git,{bigint:true});
  return createHash('sha256').update(JSON.stringify([canonical(root),git,String(stat.ino),String(stat.birthtimeNs)])).digest('hex');
}
