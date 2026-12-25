// Entity: Change Review
// Relationship: Runs the existing Git comparison away from the provider's HTTP loop so one checkout cannot stall the other.
import {parentPort,workerData} from 'node:worker_threads';
import {gitStatus,gitDiff,compareGit} from './git-tools.mjs';
const {root,head,file,statusOnly}=workerData;
try{
  const status=statusOnly?gitStatus(root,true):compareGit(root,head);
  parentPort.postMessage({status,patch:file?gitDiff(root,file,status):undefined});
}catch{parentPort.postMessage({error:'git_unavailable'});}
