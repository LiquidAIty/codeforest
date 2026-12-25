// Entity: Change Review
// Relationship: Stores immutable review handoffs under the repository's CodeForest state without duplicating the native Goal.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {stateRoot} from './coding.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export class ReviewHandoffs {
  constructor(root,repositoryId){
    this.directory=path.join(stateRoot(root,repositoryId),'reviews');
  }
  ensure(){
    fs.mkdirSync(this.directory,{recursive:true,mode:0o700});
    const info=fs.lstatSync(this.directory);
    if(!info.isDirectory()||info.isSymbolicLink()||fs.realpathSync.native(this.directory)!==this.directory)throw Error('invalid_review_store');
    return this.directory;
  }
  file(id){
    if(!uuid.test(String(id)))throw Error('invalid_review');
    return path.join(this.directory,id+'.json');
  }
  get(id){
    const file=this.file(id);
    try{
      const info=fs.lstatSync(file);
      if(!info.isFile()||info.nlink!==1||fs.realpathSync.native(file)!==file)throw Error('invalid_review');
      const value=JSON.parse(fs.readFileSync(file,'utf8'));
      if(value?.version!==1||value.id!==id||!value.repositoryId||value.coderId!=='deepseek')throw Error('invalid_review');
      return value;
    }catch(error){
      if(error?.code==='ENOENT')return null;
      throw error;
    }
  }
  create(handoff){
    const file=this.file(handoff?.id);
    const existing=this.get(handoff.id)||(handoff.goal?.phase==='complete'
      ? this.findCompletedGoal(handoff.goal.id,handoff.goal.revision):null);
    if(existing)return existing;
    this.ensure();
    const draft=file+'.'+randomUUID();
    fs.writeFileSync(draft,JSON.stringify(handoff),{mode:0o600,flag:'wx'});
    try{
      // A hard link publishes the complete temporary file without replacing a raced winner.
      fs.linkSync(draft,file);
    }catch(error){
      if(error?.code==='EEXIST')return this.get(handoff.id);
      throw error;
    }finally{
      try{fs.unlinkSync(draft);}catch{/* another process may have cleaned the temporary name */}
    }
    return handoff;
  }
  list(){
    let names=[];
    try{names=fs.readdirSync(this.directory);}catch(error){if(error?.code!=='ENOENT')throw error;}
    return names.filter(name=>/^[a-f0-9-]{36}\.json$/i.test(name)).map(name=>{
      try{return this.get(name.slice(0,-5));}catch{return null;}
    }).filter(Boolean).sort((left,right)=>String(right.completedAt||'').localeCompare(String(left.completedAt||'')));
  }
  latest(){
    return this.list()[0]||null;
  }
  findCompletedGoal(goalId,revision){
    return this.list().find(handoff=>handoff.goal?.id===goalId&&handoff.goal?.revision===revision&&
      handoff.goal?.phase==='complete')||null;
  }
}
