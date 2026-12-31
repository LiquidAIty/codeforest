// Entity: Agent Integration
// Relationship: Drops every CodeForest session record for one repository so the next coder session starts clean.
import fs from 'node:fs';
import path from 'node:path';
import {stateRoot} from './coding.mjs';
import {Receipts} from './receipts.mjs';

/** Remove every non-receipt file in the repository-private CodeForest state directory. */
export function clearSessionFiles(directory){
  let reviews=0,testEvidence=0,otherFiles=0;
  for(const name of fs.readdirSync(directory)){
    if(name==='requests.sqlite')continue;
    const target=path.join(directory,name);
    if(name==='reviews'){
      try{reviews=fs.readdirSync(target).filter(file=>/\.json$/i.test(file)).length;}catch{/* a missing review store has nothing to count */}
    }else if(name==='test-evidence.jsonl'){
      try{testEvidence=fs.readFileSync(target,'utf8').split('\n').filter(Boolean).length;}catch{/* a missing evidence log has nothing to count */}
    }
    fs.rmSync(target,{recursive:true,force:true});
    otherFiles++;
  }
  return {reviews,testEvidence,otherFiles};
}

/**
 * Drop all CodeForest session data for one repository: requests, verification receipts, review handoffs,
 * recorded test evidence and any legacy session files. The code graph and the repository itself stay intact.
 */
export function clearCodeForestSession(root,repositoryId){
  const directory=stateRoot(root,repositoryId);
  const store=new Receipts(directory);
  let counts;
  try{counts=store.clear();}finally{store.close();}
  return {...counts,...clearSessionFiles(directory)};
}
