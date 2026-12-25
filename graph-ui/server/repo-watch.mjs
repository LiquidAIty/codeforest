// Entity: Agent Integration
// Relationship: Watches the active worktree and coalesces relevant file events for immediate graph inventory refresh.
import fs from 'node:fs';
import {isLiveRepositoryPath} from './knowledge.mjs';

const normalize=file=>String(file||'').replaceAll('\\','/').replace(/^\.\//,'');

/**
 * Watch one exact Git worktree. The watcher reports repository-relative paths only;
 * the existing Git poll remains the fallback when the host cannot watch recursively.
 */
export function watchRepository(root,onChange,{debounceMs=120,onError=()=>{}}={}){
  const pending=new Set();
  let timer=null,closed=false;
  let watcher;
  const flush=()=>{
    timer=null;
    if(closed||!pending.size)return;
    const paths=[...pending].sort();
    pending.clear();
    try{onChange({paths,at:Date.now(),kind:'tree-changed'});}catch(error){onError(error);}
  };
  try{
    watcher=fs.watch(root,{recursive:true},(_event,filename)=>{
      if(closed||!filename)return;
      const file=normalize(filename);
      if(!isLiveRepositoryPath(file))return;
      pending.add(file);
      if(!timer){
        timer=setTimeout(flush,debounceMs);
        timer.unref?.();
      }
    });
  }catch(error){
    onError(error);
    return {ok:false,close(){}};
  }
  watcher.on('error',error=>{onError(error);});
  return {ok:true,close(){closed=true;if(timer)clearTimeout(timer);try{watcher.close();}catch{/* already closed */}}};
}

export {normalize as normalizeWatchPath,isLiveRepositoryPath};
