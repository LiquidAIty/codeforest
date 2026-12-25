// Entity: Change Review
// Relationship: Stores immutable review handoffs under the repository's CodeForest state without duplicating the native Goal.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {stateRoot} from './coding.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maxFindingText=20000;

function normalizeFindings(findings){
  if(!Array.isArray(findings)||!findings.length)throw Error('findings_required');
  if(findings.length>100)throw Error('too_many_findings');
  return findings.map(finding=>{
    if(!finding||typeof finding!=='object'||Array.isArray(finding))throw Error('invalid_finding');
    if(typeof finding.title!=='string'||!finding.title.trim())throw Error('finding_title_required');
    let copy;
    try{copy=JSON.parse(JSON.stringify(finding));}catch{throw Error('invalid_finding');}
    for(const [key,value] of Object.entries(copy)){
      if(typeof value==='string'&&value.length>maxFindingText)throw Error('finding_too_large');
      if(key==='title')copy[key]=value.trim();
    }
    if(JSON.stringify(copy).length>32000)throw Error('finding_too_large');
    return copy;
  });
}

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
  findingsFile(id){
    if(!uuid.test(String(id)))throw Error('invalid_review');
    return path.join(this.directory,id+'.findings.json');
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
  getFindings(id){
    const file=this.findingsFile(id);
    try{
      const info=fs.lstatSync(file);
      if(!info.isFile()||info.nlink!==1||fs.realpathSync.native(file)!==file)throw Error('invalid_review_findings');
      const value=JSON.parse(fs.readFileSync(file,'utf8'));
      if(value?.version!==1||value.assignmentId!==id||value.repositoryId!==this.repositoryId||
        !Array.isArray(value.findings))throw Error('invalid_review_findings');
      return value;
    }catch(error){
      if(error?.code==='ENOENT')return null;
      throw error;
    }
  }
  publishFindings(id,{findings,summary=null,reviewer=null}={}){
    if(!this.get(id))throw Error('assignment_not_found');
    const normalized=normalizeFindings(findings);
    const publishedAt=new Date().toISOString();
    const previous=this.getFindings(id);
    const record={version:1,assignmentId:id,repositoryId:this.repositoryId,findings:normalized,
      ...(typeof summary==='string'&&summary.trim()?{summary:summary.trim().slice(0,maxFindingText)}:{}),
      ...(typeof reviewer==='string'&&reviewer.trim()?{reviewer:reviewer.trim().slice(0,120)}:{}),
      ...(previous?.firstPublishedAt?{firstPublishedAt:previous.firstPublishedAt}:{firstPublishedAt:publishedAt}),
      publishedAt};
    const file=this.findingsFile(id),draft=file+'.'+randomUUID();
    fs.writeFileSync(draft,JSON.stringify(record),{mode:0o600,flag:'wx'});
    fs.renameSync(draft,file);
    return record;
  }
}
