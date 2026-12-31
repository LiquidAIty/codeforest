// Entity: Agent Integration
// Relationship: Stores each request, approval, parent, native turn, timestamps, command failure counts and outcome under its authorized Git worktree.
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export class Receipts {
  constructor(directory){
    this.dir=directory;
    const file=path.join(directory,'requests.sqlite');
    if(!fs.existsSync(file))fs.closeSync(fs.openSync(file,'wx',0o600));
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.nlink!==1||fs.realpathSync.native(file)!==file)throw Error('invalid_receipt_store');
    this.db=new DatabaseSync(file,{enableLoadExtension:false});
    this.db.exec(`PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY, thread TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
        state TEXT NOT NULL, receipt TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS by_time ON requests(thread,created DESC);
      CREATE TABLE IF NOT EXISTS verification (id TEXT PRIMARY KEY, result TEXT NOT NULL);`);
    // Adopt only local identifier receipts from the previous implementation. Never infer a reply.
    const previous=fs.readdirSync(directory).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n));
    for(const name of previous){
      const old=path.join(directory,name),info=fs.lstatSync(old);
      if(!info.isFile()||info.nlink!==1||info.size>32000)continue;
      const row=JSON.parse(fs.readFileSync(old,'utf8'));
      if(row.requestId+'.json'!==name||!row.threadId||!row.state)continue;
      this.reserve({...row,created:info.birthtime.toISOString(),updated:info.mtime.toISOString()},true);
    }
  }
  reserve(value,migration=false){
    const now=new Date().toISOString();
    value.created??=now;value.updated??=now;
    const r=this.db.prepare('INSERT OR IGNORE INTO requests VALUES(?,?,?,?,?,?)')
      .run(value.requestId,value.threadId,value.created,value.updated,value.state,JSON.stringify(value));
    if(!r.changes&&!migration)throw Error('request_conflict');
  }
  get(id){
    const row=this.db.prepare('SELECT receipt FROM requests WHERE id=?').get(id);
    return row?JSON.parse(row.receipt):null;
  }
  update(job){
    job.updated=new Date().toISOString();
    const {repositoryId,threadId,requestId,digest,head,branch,turnId,created,updated,prompt,files,tests,preserve,preexisting,state,finalResponse,activity}=job;
    const {approval,approvedAt,completedAt,failure,parentRequestId}=job;
    const data={coderId:job.coderId||'deepseek',approval,approvedAt,completedAt,failure,mode:job.mode,sender:job.sender,commandIssues:job.commandIssues,parentRequestId,repositoryId,threadId,requestId,digest,head,branch,turnId,created,updated,prompt,files,tests,preserve,preexisting,state,finalResponse,activity};
    this.db.prepare('UPDATE requests SET updated=?, state=?, receipt=? WHERE id=? AND thread=?')
      .run(updated,state,JSON.stringify(data),requestId,threadId);
  }
  pending(thread){
    const row=this.db.prepare("SELECT receipt FROM requests WHERE thread=? AND state='waiting_for_approval' AND json_extract(receipt,'$.approval')='pending' LIMIT 1").get(thread);
    return row?JSON.parse(row.receipt):null;
  }
  claim(job){
    const r=this.db.prepare("UPDATE requests SET state=?, updated=?, receipt=? WHERE id=? AND thread=? AND state='waiting_for_approval' AND json_extract(receipt,'$.approval')='pending'")
      .run(job.state,job.updated,JSON.stringify(job),job.requestId,job.threadId);
    if(!r.changes)throw Error('request_conflict');
  }
  parent(thread){
    return this.db.prepare("SELECT id FROM requests WHERE thread=? AND state='completed' ORDER BY created DESC,id DESC LIMIT 1").get(thread)?.id||null;
  }
  list(thread,offset=0,sender){
    return this.db.prepare("SELECT receipt FROM requests WHERE thread=? AND (? IS NULL OR json_extract(receipt,'$.sender') IS NULL OR json_extract(receipt,'$.sender')=?) ORDER BY created DESC,id LIMIT 20 OFFSET ?").all(thread,sender??null,sender??null,offset).map(row=>{
      const {requestId,turnId,state,created,updated,head,branch,prompt}=JSON.parse(row.receipt);
      const {approval,parentRequestId,completedAt,failure,commandIssues,mode}=JSON.parse(row.receipt);
      return {requestId,turnId,state,created,updated,head,branch,coderId:JSON.parse(row.receipt).coderId||'deepseek',approval,parentRequestId,completedAt,failure,commandIssues,mode:mode||'task',preview:prompt?.slice(0,180)};
    });
  }
  /** Drop every request and verification receipt for this repository. */
  clear(){
    const requests=this.db.prepare('SELECT COUNT(*) AS count FROM requests').get().count;
    const verification=this.db.prepare('SELECT COUNT(*) AS count FROM verification').get().count;
    this.db.exec('DELETE FROM requests; DELETE FROM verification;');
    return {requests,verification};
  }
  recordTest(id,report,create=false){
    const sql=create?'INSERT INTO verification (result,id) VALUES(?,?)':'UPDATE verification SET result=? WHERE id=?';
    this.db.prepare(sql).run(JSON.stringify(report),id);
  }
  test(id){
    const r=this.db.prepare('SELECT result FROM verification WHERE id=?').get(id);
    if(!r)return null;
    const value=JSON.parse(r.result);
    return value.state==='running'?{...value,state:'outcome_unknown'}:value;
  }
  latestTest(){
    const row=this.db.prepare('SELECT id FROM verification ORDER BY rowid DESC LIMIT 1').get();
    return row?this.test(row.id):null;
  }
  close(){this.db.close();}
}
