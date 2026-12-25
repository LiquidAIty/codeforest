// Entity: Verification Impact
// Relationship: Records compact results from normal CodeForest test runs so a later review handoff can cite the tested revision and paths.
import fs from 'node:fs';
import path from 'node:path';
import {stateRoot} from './coding.mjs';

const limit=40;
function evidenceFile(root,repositoryId){
  return path.join(stateRoot(root,repositoryId),'test-evidence.jsonl');
}
export function recordTestEvidence(root,repositoryId,record){
  const file=evidenceFile(root,repositoryId);
  const line=JSON.stringify({version:1,...record})+'\n';
  let previous='';
  try{previous=fs.readFileSync(file,'utf8');}catch(error){if(error?.code!=='ENOENT')throw error;}
  const kept=(previous+line).split('\n').filter(Boolean).slice(-limit).join('\n')+'\n';
  const draft=file+'.tmp';
  fs.writeFileSync(draft,kept,{mode:0o600});
  fs.renameSync(draft,file);
  return record;
}
export function listTestEvidence(root,repositoryId){
  let raw='';
  try{raw=fs.readFileSync(evidenceFile(root,repositoryId),'utf8');}catch(error){if(error?.code==='ENOENT')return [];throw error;}
  return raw.split('\n').filter(Boolean).flatMap(line=>{
    try{const value=JSON.parse(line);return value?.version===1&&value.state?[value]:[];}catch{return [];}
  }).reverse();
}
export function recordedTestEvidence(root,repositoryId,head){
  const rows=listTestEvidence(root,repositoryId);
  return rows.find(row=>row.head&&(!head||row.head===head))||null;
}
