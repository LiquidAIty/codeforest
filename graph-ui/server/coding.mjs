// Entity: Agent Integration
// Relationship: Verifies explicitly granted folders and keeps request state isolated by folder and grant.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const canonical=p=>fs.realpathSync.native(path.resolve(p));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function verifyRoot(root){
  const actual=canonical(root);
  if(!fs.statSync(actual).isDirectory())throw Error('folder_required');
  return actual;
}
export function stateRoot(root,repositoryId){
  if(!uuid.test(repositoryId))throw Error('invalid_repository');
  const git=gitDirectory(root);
  const local=path.join(canonical(root),'.codeforest');
  if(!git){const info=fs.lstatSync(local,{throwIfNoEntry:false});if(info&&(info.isSymbolicLink()||!info.isDirectory()))throw Error('invalid_binding');}
  const dir=git?path.join(git,'codeforest',repositoryId):path.join(local,repositoryId);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(canonical(dir)!==dir)throw Error('invalid_binding');
  return dir;
}
function gitDirectory(root){
  const candidate=path.join(root,'.git');
  const info=fs.lstatSync(candidate,{throwIfNoEntry:false});
  if(!info)return null;
  if(info.isDirectory())return canonical(candidate);
  if(!info.isFile())throw Error('invalid_git_directory');
  const match=/^gitdir:\s*(.+)\s*$/im.exec(fs.readFileSync(candidate,'utf8'));
  if(!match)throw Error('invalid_git_directory');
  const dir=canonical(path.resolve(root,match[1]));
  if(!fs.existsSync(path.join(dir,'HEAD')))throw Error('invalid_git_directory');
  return dir;
}
export function repositoryIdentity(root){
  const git=gitDirectory(root);
  const stat=fs.statSync(git||canonical(root),{bigint:true});
  return createHash('sha256').update(JSON.stringify([canonical(root),git||'local-folder',String(stat.ino),String(stat.birthtimeNs)])).digest('hex');
}
