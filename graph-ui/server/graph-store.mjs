// Entity: CodeGraph
// Relationship: Persists authored entities, source relationships, hashes and synchronization state in a folder-scoped graph database.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {knowledge} from './knowledge.mjs';

const canonical=value=>{try{return fs.realpathSync.native(path.resolve(value));}catch{return path.resolve(value);}};
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

/** CodeForest's own graph database; the web-agent requests.sqlite is deliberately separate. */
export function findGraphStore(root){
  const selected=canonical(root),marker=path.join(selected,'.git');
  try{
    const stat=fs.lstatSync(marker);
    if(stat.isDirectory())return path.join(marker,'codeforest','graph.sqlite');
    if(stat.isFile()){
      const match=/^gitdir:\s*(.+)\s*$/im.exec(fs.readFileSync(marker,'utf8'));
      if(match){const dir=canonical(path.resolve(selected,match[1]));if(fs.existsSync(path.join(dir,'HEAD')))return path.join(dir,'codeforest','graph.sqlite');}
    }
  }catch{/* A folder without Git uses its own CodeForest store. */}
  const local=path.join(selected,'.codeforest');
  if(fs.lstatSync(local,{throwIfNoEntry:false})?.isSymbolicLink())return null;
  return path.join(local,'graph.sqlite');
}

const SCHEMA=`
  CREATE TABLE IF NOT EXISTS graph_entities (
    name TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    page TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS graph_sources (
    path TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    content_hash TEXT,
    sync_status TEXT NOT NULL CHECK(sync_status IN ('synced','pending','failed','deleted')),
    sync_error TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS graph_relationships (
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    evidence TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(source_type,source_id,target_type,target_id,kind)
  );
  CREATE INDEX IF NOT EXISTS graph_relationships_by_target ON graph_relationships(target_type,target_id);
  CREATE TABLE IF NOT EXISTS graph_effects (
    path TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL,
    facts_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

function open(file){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  if(!fs.existsSync(file)){const fd=fs.openSync(file,'wx',0o600);fs.closeSync(fd);}
  const info=fs.lstatSync(file);
  if(!info.isFile()||info.nlink!==1)throw Error('Invalid CodeForest graph store.');
  let db;
  try{
    db=new DatabaseSync(file,{enableLoadExtension:false});
    db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON;');
    db.exec(SCHEMA);
    return db;
  }catch(error){try{db?.close();}catch{}throw error;}
}

function hashFile(root,file){
  return sha256(fs.readFileSync(path.join(root,file)));
}

function relationsFor(k,file){
  const rows=[];
  for(const entity of k.entities){
    for(const [group,kind] of [['code','entity_source'],['tests','entity_test'],['docs','entity_document']]){
      for(const entry of entity[group]||[]){
        if(entry.file!==file)continue;
        rows.push({entity,sourceType:'file',sourceId:file,targetType:'entity',targetId:entity.name,kind,
          label:String(entry.relationship||entry.source||''),evidence:Array.isArray(entry.lines)?entry.lines.slice(0,12).join(','):null});
      }
    }
  }
  return rows;
}

function upsertOne(db,{k,file,hash,kind,status='synced',error=null,now}){
  if(status==='deleted'){
    db.prepare("DELETE FROM graph_relationships WHERE source_type='file' AND source_id=?").run(file);
    db.prepare('DELETE FROM graph_effects WHERE path=?').run(file);
    db.prepare(`INSERT INTO graph_sources(path,kind,content_hash,sync_status,sync_error,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET kind=excluded.kind,content_hash=NULL,sync_status='deleted',sync_error=NULL,updated_at=excluded.updated_at`)
      .run(file,kind||'file',hash||null,status,error,now);
    return {entities:0,relationships:0};
  }
  const relationships=relationsFor(k,file);
  db.prepare(`INSERT INTO graph_sources(path,kind,content_hash,sync_status,sync_error,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(path) DO UPDATE SET kind=excluded.kind,content_hash=excluded.content_hash,sync_status=excluded.sync_status,sync_error=excluded.sync_error,updated_at=excluded.updated_at`)
    .run(file,kind||'file',hash||null,status,error,now);
  db.prepare("DELETE FROM graph_relationships WHERE source_type=? AND source_id=? AND kind IN ('entity_source','entity_test','entity_document')").run('file',file);
  const entitySql=db.prepare(`INSERT INTO graph_entities(name,description,page,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET description=excluded.description,page=excluded.page,updated_at=excluded.updated_at`);
  const relationSql=db.prepare(`INSERT INTO graph_relationships(source_type,source_id,target_type,target_id,kind,label,evidence,updated_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(source_type,source_id,target_type,target_id,kind) DO UPDATE SET label=excluded.label,evidence=excluded.evidence,updated_at=excluded.updated_at`);
  const entities=new Set();
  for(const row of relationships){
    if(!entities.has(row.entity.name)){
      entitySql.run(row.entity.name,row.entity.description||'',row.entity.page||null,now);entities.add(row.entity.name);
    }
    relationSql.run(row.sourceType,row.sourceId,row.targetType,row.targetId,row.kind,row.label,row.evidence,now);
  }
  return {entities:entities.size,relationships:relationships.length};
}

const message=error=>error instanceof Error?error.message:String(error);

/** Update one or more changed files. Missing files become tombstoned; never copies source text. */
export function syncGraphPaths(root,paths,inventorySnapshot){
  const file=findGraphStore(root);
  if(!file)return {status:'unavailable',files:0};
  let db;
  try{db=open(file);}catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  try{
    const k=inventorySnapshot??knowledge(root,true),inventory=new Map(k.inventory.map(item=>[item.file,item]));
    const selected=[...new Set(paths)].filter(item=>typeof item==='string'&&item&&!item.includes('\0'));
    const now=new Date().toISOString();let entities=0,relationships=0,files=0;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const item of selected){
        const entry=inventory.get(item);
        if(entry){
          const result=upsertOne(db,{k,file:item,hash:hashFile(root,item),kind:entry.kind,now});
          entities+=result.entities;relationships+=result.relationships;files++;
        }else{
          upsertOne(db,{k,file:item,hash:null,kind:'file',status:'deleted',now});files++;
        }
      }
      db.exec('COMMIT');
      return {status:'synced',files,entities,relationships,database:file};
    }catch(error){
      try{db.exec('ROLLBACK');}catch{}
      try{
        const now=new Date().toISOString();
        for(const item of selected)db.prepare(`INSERT INTO graph_sources(path,kind,content_hash,sync_status,sync_error,updated_at) VALUES(?,?,?,?,?,?)
          ON CONFLICT(path) DO UPDATE SET sync_status='failed',sync_error=excluded.sync_error,updated_at=excluded.updated_at`).run(item,'file',null,'failed',message(error).slice(0,500),now);
      }catch{/* the database itself may be unavailable */}
      return {status:'failed',files:0,error:message(error),database:file};
    }
  }catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  finally{db.close();}
}

/** Reconcile the whole worktree after a reconnect, restart or missed event. */
export function reconcileGraphStore(root){
  const file=findGraphStore(root);
  if(!file)return {status:'unavailable',files:0};
  let db;
  try{db=open(file);}catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  try{
    const k=knowledge(root,true),now=new Date().toISOString();let entities=0,relationships=0,files=0;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const entry of k.inventory){
        const result=upsertOne(db,{k,file:entry.file,hash:hashFile(root,entry.file),kind:entry.kind,now});
        entities+=result.entities;relationships+=result.relationships;files++;
      }
      const current=new Set(k.inventory.map(item=>item.file));
      for(const row of db.prepare('SELECT path FROM graph_sources').all()){
        if(!current.has(row.path))upsertOne(db,{k,file:row.path,hash:null,kind:'file',status:'deleted',now});
      }
      db.exec('COMMIT');
      return {status:'synced',files,entities,relationships,database:file};
    }catch(error){try{db.exec('ROLLBACK');}catch{}return {status:'failed',files:0,error:message(error),database:file};}
  }catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  finally{db.close();}
}

/** Read-only summary used by the UI and verification checks. */
export function graphStoreSummary(root){
  const file=findGraphStore(root);
  if(!file)return {status:'unavailable'};
  if(!fs.existsSync(file))return {status:'empty',database:file};
  const db=open(file);
  try{
    const one=sql=>db.prepare(sql).get();
    return {status:'available',database:file,
      entities:one('SELECT count(*) AS n FROM graph_entities').n,
      sources:one('SELECT count(*) AS n FROM graph_sources').n,
      relationships:one('SELECT count(*) AS n FROM graph_relationships').n,
      effects:one('SELECT count(*) AS n FROM graph_effects').n,
      synced:one("SELECT count(*) AS n FROM graph_sources WHERE sync_status='synced'").n,
      failed:one("SELECT count(*) AS n FROM graph_sources WHERE sync_status='failed'").n,
      pending:one("SELECT count(*) AS n FROM graph_sources WHERE sync_status='pending'").n,
      deleted:one("SELECT count(*) AS n FROM graph_sources WHERE sync_status='deleted'").n};
  }finally{db.close();}
}

/** Read the paths CodeForest already owns without consulting CBM. */
export function graphStoreSourcePaths(root){
  const file=findGraphStore(root);
  if(!file||!fs.existsSync(file))return [];
  let db;
  try{db=open(file);}catch{return [];}
  try{
    return db.prepare("SELECT path FROM graph_sources WHERE sync_status<>'deleted' ORDER BY path").all().map(row=>row.path);
  }catch{
    return [];
  }finally{db.close();}
}

/**
 * Rebuild the knowledge view directly from CodeForest's persistent graph.
 * This deliberately reads no source bytes and asks no CBM question: those are
 * explicit refresh/enrichment paths, not the price of opening the graph.
 */
export function graphStoreKnowledge(root){
  const file=findGraphStore(root);
  if(!file||!fs.existsSync(file))return null;
  let db;
  try{db=open(file);}catch{return null;}
  try{
    const sourceRows=db.prepare("SELECT path,kind FROM graph_sources WHERE sync_status<>'deleted' ORDER BY path").all();
    const relations=db.prepare('SELECT source_type,source_id,target_id,target_type,kind,label FROM graph_relationships').all();
    const entityRows=db.prepare('SELECT name,description,page FROM graph_entities ORDER BY name').all();
    if(!sourceRows.length)return null;
    const facts=new Map();
    for(const row of db.prepare('SELECT path,facts_json FROM graph_effects').all()){
      try{facts.set(row.path,JSON.parse(row.facts_json));}catch{/* one stale fact must not close the graph */}
    }

    const entities=new Map(entityRows.map(row=>[row.name,{
      name:row.name,description:row.description||'',page:row.page||undefined,code:[],tests:[],docs:[],
    }]));
    const entityOf=name=>{
      if(!entities.has(name))entities.set(name,{name,description:'',code:[],tests:[],docs:[]});
      return entities.get(name);
    };
    const inventory=[],files=new Map(),docs=new Map(),tests=new Map();
    const sourceByFile=new Map(sourceRows.map(row=>[row.path,row.kind]));
    const factOf=file=>facts.get(file)||{};
    const linkedAt=new Map();
    for(const rel of relations)if(rel.kind==='file_import'){
      if(!linkedAt.has(rel.source_id))linkedAt.set(rel.source_id,[]);
      linkedAt.get(rel.source_id).push(rel.target_id);
    }
    for(const row of sourceRows){
      const file=row.path,kind=row.kind,fact=factOf(file);
      inventory.push({file,kind,lines:fact.lines,header:undefined});
      if(kind==='file'||kind==='test'){
        const record={file,issues:fact.issues||[],header:undefined,filePath:file,kind:kind==='test'?'test':'source',
          entities:[],relationships:[],linkedFiles:linkedAt.get(file)||[]};
        files.set(file,record);
        if(kind==='test')tests.set(file,record);
      }else if(kind==='doc'||kind==='wiki'||kind==='skill'){
        const rawLinks=Array.isArray(fact.doc?.links)?fact.doc.links:[];
        const known=new Set(sourceRows.map(item=>item.path));
        const links=[];
        for(const raw of rawLinks){
          if(typeof raw!=='string'||!raw||/^(?:[a-z]+:|#|\/\/)/i.test(raw))continue;
          const clean=raw.replace(/[?#].*$/,'').replaceAll('\\','/').trim();
          if(!clean)continue;
          const relative=path.posix.normalize(path.posix.join(path.posix.dirname(file),clean)).replace(/^\.\//,'');
          const direct=clean.replace(/^\.\//,'');
          const target=[relative,direct].find(candidate=>known.has(candidate));
          if(target&&target!==file&&!links.some(link=>link.target===target))links.push({target,kind:'markdown',lines:[]});
        }
        docs.set(file,{file,title:fact.doc?.title||path.basename(file,path.extname(file)),
          kind:kind==='skill'?'skill':'doc',links,mentions:[],entities:[],files:[],missing:[],literalMentions:[]});
      }
    }
    const entityByName=name=>entityOf(name);
    for(const rel of relations){
      if(rel.source_type!=='file')continue;
      const source=rel.source_id;
      if(rel.kind==='entity_source'){
        const record=files.get(source); if(!record)continue;
        const entity=entityByName(rel.target_id);
        if(!record.entities.includes(rel.target_id))record.entities.push(rel.target_id);
        record.relationships.push({entity:rel.target_id,relationship:rel.label||''});
        entity.code.push({file:source,relationship:rel.label||''});
      }else if(rel.kind==='entity_test'){
        const record=files.get(source); if(!record)continue;
        const entity=entityByName(rel.target_id);
        if(!record.entities.includes(rel.target_id))record.entities.push(rel.target_id);
        record.relationships.push({entity:rel.target_id,relationship:rel.label||''});
        if(!entity.tests.some(item=>item.file===source))entity.tests.push({file:source,linkedFiles:record.linkedFiles||[]});
      }else if(rel.kind==='entity_document'){
        const record=docs.get(source); if(!record)continue;
        if(!record.entities.includes(rel.target_id))record.entities.push(rel.target_id);
        const entity=entityByName(rel.target_id);
        if(!entity.docs.some(item=>item.file===source))entity.docs.push({file:source,kind:record.kind});
      }
    }
    const list=[...entities.values()].sort((a,b)=>a.name.localeCompare(b.name));
    const sourceFiles=[...files.values()].filter(record=>record.kind==='source');
    const result={repo:root,generatedAt:new Date().toISOString(),sourceCount:sourceFiles.length,testFileCount:tests.size,
      docCount:docs.size,entities:list,files,docs,tests,inventory,excluded:{},unresolved:[],counts:{
        entities:list.length,annotatedSourceFiles:sourceFiles.filter(record=>record.entities.length).length,
        testFiles:tests.size,associatedTestFiles:[...tests.values()].filter(record=>record.entities.length).length,
        markdownFiles:docs.size,
      }};
    Object.defineProperty(result,'_texts',{value:new Map(),enumerable:false});
    result.indexAvailable=true;
    return result;
  }catch{
    return null;
  }finally{db.close();}
}

/** Persist the Python rail's typed, hash-bound facts and current file imports/test methods. */
export function persistGraphEffects(root,effects){
  const file=findGraphStore(root);
  if(!file)return {status:'unavailable',files:0};
  if(!effects?.ok)return {status:'failed',files:0,error:effects?.error||'Graph rail returned no effects.'};
  let db;
  try{db=open(file);}catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  try{
    const files=Array.isArray(effects.files)?effects.files:[];
    const examined=[...new Set([...(effects.examined||[]),...files.map(item=>item.file)])];
    const now=new Date().toISOString();
    const upsert=db.prepare(`INSERT INTO graph_effects(path,content_hash,facts_json,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET content_hash=excluded.content_hash,facts_json=excluded.facts_json,updated_at=excluded.updated_at`);
    const clear=db.prepare("DELETE FROM graph_relationships WHERE source_type='file' AND source_id=? AND kind IN ('file_import','test_method')");
    const relation=db.prepare(`INSERT INTO graph_relationships(source_type,source_id,target_type,target_id,kind,label,evidence,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(source_type,source_id,target_type,target_id,kind) DO UPDATE SET label=excluded.label,evidence=excluded.evidence,updated_at=excluded.updated_at`);
    let changed=0;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const item of files){
        if(!item?.file)continue;
        const previous=db.prepare('SELECT content_hash FROM graph_effects WHERE path=?').get(item.file);
        if(!previous||previous.content_hash!==item.hash)changed++;
        upsert.run(item.file,item.hash||'',JSON.stringify(item),now);
        clear.run(item.file);
        for(const imported of item.imports||[]){
          if(!imported?.verified||!imported.target)continue;
          relation.run('file',item.file,'file',imported.target,'file_import',
            JSON.stringify(imported.names||[]), 'L'+(imported.line||1)+' · '+imported.specifier, now);
        }
        for(const test of item.tests||[]){
          if(!test?.name)continue;
          relation.run('file',item.file,'test_method',item.file+'#'+test.name,'test_method',test.name,
            'L'+(test.line||1)+(test.description?' · '+test.description:''), now);
        }
      }
      const present=new Set(files.map(item=>item.file));
      for(const path of examined){
        if(present.has(path))continue;
        db.prepare('DELETE FROM graph_effects WHERE path=?').run(path);
        clear.run(path);
      }
      db.exec('COMMIT');
      return {status:'synced',files:files.length,changed,effects:effects.counts||{},database:file};
    }catch(error){
      try{db.exec('ROLLBACK');}catch{}
      return {status:'failed',files:0,error:message(error),database:file};
    }
  }catch(error){return {status:'failed',files:0,error:message(error),database:file};}
  finally{db.close();}
}

/** Read the current saved facts so CodeForest can describe rail history without a second store. */
export function readGraphEffects(root){
  const file=findGraphStore(root);
  if(!file)return {status:'unavailable',files:[]};
  if(!fs.existsSync(file))return {status:'empty',files:[]};
  let db;
  try{db=open(file);}catch(error){return {status:'failed',files:[],error:message(error)};}
  try{
    return {status:'available',files:db.prepare('SELECT facts_json FROM graph_effects ORDER BY updated_at DESC LIMIT 500').all()
      .flatMap(row=>{try{return [JSON.parse(row.facts_json)];}catch{return [];}})};
  }finally{db.close();}
}
