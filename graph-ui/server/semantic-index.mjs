// Entity: CodeGraph
// Relationship: Maintains in-memory lookups between files, tests, documentation and feature groups.
// Derived Semantic Index for CodeForest.
// Built once per workspace session from the existing CodeGraph/knowledge resolver.
// Provides O(1) local lookups for arbitrary Entity combinations, hover, selection.
// No second authoritative store — a disposable derived snapshot validated against CodeGraph revision.
import path from 'node:path';
import { knowledge } from './knowledge.mjs';
import { structuralDependencies } from './structural.mjs';
import { gitStatus } from './git-tools.mjs';

const INDEX_VERSION = 1;
const INDEX_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

const inMemory=new Map();
export function semanticIndexStatus(root) {
  const cached=inMemory.get(root);
  return {exists:!!cached,valid:!!cached && isIndexValid(cached,root),stats:cached?.stats||null};
}

// Compact integer identifier pools
class IdPool {
  constructor() { this.map = new Map(); this.rev = []; this.next = 0; }
  get(key) {
    let id = this.map.get(key);
    if (id === undefined) { id = this.next++; this.map.set(key, id); this.rev[id] = key; }
    return id;
  }
  keyOf(id) { return this.rev[id]; }
  size() { return this.next; }
}

function fileKey(root, file) { return file.replace(/\\/g, '/').replace(/^\.\//, ''); }
function entityKey(name) { return `ent:${name}`; }

export async function buildSemanticIndex(root) {
  const started = Date.now();
  
  // 1. Load knowledge (entities, annotations, markdown, tests)
  const k = knowledge(root, true); // force refresh
  
  // 2. Load all structural dependencies in one bulk query
  const allSourceFiles = [...k.files.values()]
    .filter(f => f.kind === 'source')
    .map(f => fileKey(root, f.file));
  const structural = await structuralDependencies(root, allSourceFiles);
  
  // 3. Load git status
  const git = gitStatus(root);
  
  // 4. Build compact indexes
  const filePool = new IdPool();
  const entityPool = new IdPool();
  const testPool = new IdPool();
  const docPool = new IdPool();
  
  const fileIndex = new Map(); // fid -> file record
  const entityIndex = new Map(); // eid -> entity record
  const testIndex = new Map(); // tid -> test record
  const docIndex = new Map(); // did -> doc record
  
  // Structural adjacency: fileId -> Map<targetFileId, {calls, imports, weight}>
  const structuralAdj = new Map();
  
  // Register all files
  for (const [file, record] of k.files) {
    const fk = fileKey(root, file);
    const fid = filePool.get(fk);
    fileIndex.set(fid, {
      file: fk,
      entities: record.entities.map(e => entityPool.get(entityKey(e))),
      tests: [],
      docs: [],
      skills: [],
      structuralEdges: [],
      isTest: record.kind === 'test',
    });
  }
  
  // Register docs/skills
  for (const [file, doc] of k.docs) {
    const fk = fileKey(root, file);
    const fid = filePool.get(fk);
    const did = docPool.get(fk);
    const eids = doc.entities.map(e => entityPool.get(entityKey(e)));
    docIndex.set(did, { fileId: fid, entityIds: eids, kind: doc.kind });
    const findex = fileIndex.get(fid);
    if (findex) (doc.kind === 'skill' ? findex.skills : findex.docs).push(did);
  }
  
  // Register tests
  for (const [file, record] of k.tests) {
    const fk = fileKey(root, file);
    const fid = filePool.get(fk);
    const tid = testPool.get(fk);
    const eids = record.entities.map(e => entityPool.get(entityKey(e)));
    const lids = (record.linkedFiles || []).map(f => filePool.get(fileKey(root, f)));
    testIndex.set(tid, { fileId: fid, entityIds: eids, linkedFileIds: lids });
    const findex = fileIndex.get(fid);
    if (findex) findex.tests.push(tid);
  }
  
  // Build entity index from knowledge entities
  for (const ent of k.entities) {
    const ek = entityKey(ent.name);
    const eid = entityPool.get(ek);
    entityIndex.set(eid, {
      name: ent.name,
      codeFileIds: ent.code.map(c => filePool.get(fileKey(root, c.file))),
      testFileIds: ent.tests.map(t => filePool.get(fileKey(root, t.file))),
      docFileIds: ent.docs.filter(d => d.kind !== 'skill').map(d => filePool.get(fileKey(root, d.file))),
      skillFileIds: ent.docs.filter(d => d.kind === 'skill').map(d => filePool.get(fileKey(root, d.file))),
    });
  }
  
  // Build structural adjacency from CodeGraph edges
  if (structural.edges) {
    for (const edge of structural.edges) {
      const srcId = filePool.get(fileKey(root, edge.source));
      const tgtId = filePool.get(fileKey(root, edge.target));
      const weight = (edge.calls || 0) + (edge.imports || 0);
      if (weight > 0) {
        if (!structuralAdj.has(srcId)) structuralAdj.set(srcId, new Map());
        if (!structuralAdj.has(tgtId)) structuralAdj.set(tgtId, new Map());
        structuralAdj.get(srcId).set(tgtId, { calls: edge.calls || 0, imports: edge.imports || 0, weight });
        structuralAdj.get(tgtId).set(srcId, { calls: edge.calls || 0, imports: edge.imports || 0, weight });
      }
    }
  }
  
  // Add structural edges to file index
  for (const [srcId, targets] of structuralAdj) {
    const findex = fileIndex.get(srcId);
    if (findex) {
      for (const [tgtId, edge] of targets) {
        findex.structuralEdges.push({ targetFileId: tgtId, ...edge });
      }
    }
  }
  
  // Git status mapping
  const gitMap = new Map();
  if (git.entries) {
    for (const entry of git.entries) {
      const fid = filePool.get(fileKey(root, entry.path));
      gitMap.set(fid, { code: entry.code, stamp: entry.stamp, deleted: entry.deleted, untracked: entry.untracked });
    }
  }
  
  const index = {
    version: INDEX_VERSION,
    generatedAt: new Date().toISOString(),
    repo: root,
    ttlMs: INDEX_TTL_MS,
    pools: { file: filePool, entity: entityPool, test: testPool, doc: docPool },
    indexes: { file: fileIndex, entity: entityIndex, test: testIndex, doc: docIndex },
    structuralAdj,
    gitMap,
    stats: {
      files: filePool.size(),
      entities: entityPool.size(),
      tests: testPool.size(),
      docs: docPool.size(),
      structuralEdges: [...structuralAdj.values()].reduce((sum, m) => sum + m.size, 0),
      gitChanges: gitMap.size,
    },
    buildTimeMs: Date.now() - started,
  };
  
  return index;
}

export function serializeIndex(index) {
  return {
    version: index.version,
    generatedAt: index.generatedAt,
    repo: index.repo,
    ttlMs: index.ttlMs,
    pools: {
      file: Array.from(index.pools.file.map.entries()),
      entity: Array.from(index.pools.entity.map.entries()),
      test: Array.from(index.pools.test.map.entries()),
      doc: Array.from(index.pools.doc.map.entries()),
    },
    indexes: {
      file: serializeMap(index.indexes.file),
      entity: serializeMap(index.indexes.entity),
      test: serializeMap(index.indexes.test),
      doc: serializeMap(index.indexes.doc),
    },
    structuralAdj: serializeAdjacency(index.structuralAdj),
    gitMap: Array.from(index.gitMap.entries()),
    stats: index.stats,
    buildTimeMs: index.buildTimeMs,
  };
}

function serializeMap(map) {
  return Array.from(map.entries());
}

function serializeAdjacency(adj) {
  return Array.from(adj.entries()).map(([src, targets]) => [src, Array.from(targets.entries())]);
}

export function deserializeIndex(data) {
  const filePool = restorePool(data.pools.file);
  const entityPool = restorePool(data.pools.entity);
  const testPool = restorePool(data.pools.test);
  const docPool = restorePool(data.pools.doc);
  
  return {
    version: data.version,
    generatedAt: data.generatedAt,
    repo: data.repo,
    ttlMs: data.ttlMs,
    pools: { file: filePool, entity: entityPool, test: testPool, doc: docPool },
    indexes: {
      file: restoreMap(data.indexes.file),
      entity: restoreMap(data.indexes.entity),
      test: restoreMap(data.indexes.test),
      doc: restoreMap(data.indexes.doc),
    },
    structuralAdj: restoreAdjacency(data.structuralAdj),
    gitMap: new Map(data.gitMap),
    stats: data.stats,
    buildTimeMs: data.buildTimeMs,
  };
}

function restorePool(entries) {
  const pool = new IdPool();
  for (const [key, id] of entries) { pool.map.set(key, id); pool.rev[id] = key; }
  pool.next = entries.length > 0 ? Math.max(...entries.map(([, id]) => id)) + 1 : 0;
  return pool;
}

function restoreMap(entries) {
  return new Map(entries.map(([k, v]) => [k, v]));
}

function restoreAdjacency(entries) {
  return new Map(entries.map(([src, targets]) => [src, new Map(targets)]));
}

export function isIndexValid(index, repo) {
  if (!index || index.repo !== repo) return false;
  if (index.version !== INDEX_VERSION) return false;
  if (Date.now() - new Date(index.generatedAt).getTime() > index.ttlMs) return false;
  return true;
}

export async function loadOrBuildIndex(repo,refresh=false) {
  const current=inMemory.get(repo);
  if(!refresh&&current&&isIndexValid(current,repo))return current;
  const index=await buildSemanticIndex(repo);
  inMemory.set(repo,index);
  return index;
}

export function getEntityFiles(index, entityName) {
  const ek = entityKey(entityName);
  const eid = index.pools.entity.map.get(ek);
  if (eid === undefined) return { code: [], tests: [], docs: [], skills: [] };
  const ent = index.indexes.entity.get(eid);
  return {
    code: ent.codeFileIds.map(id => index.pools.file.keyOf(id)),
    tests: ent.testFileIds.map(id => index.pools.file.keyOf(id)),
    docs: ent.docFileIds.map(id => index.pools.file.keyOf(id)),
    skills: ent.skillFileIds.map(id => index.pools.file.keyOf(id)),
  };
}

export function getFileStructuralConnections(index, file) {
  const fk = fileKey(index.repo, file);
  const fid = index.pools.file.map.get(fk);
  if (fid === undefined) return [];
  const findex = index.indexes.file.get(fid);
  if (!findex) return [];
  return findex.structuralEdges.map(e => ({
    target: index.pools.file.keyOf(e.targetFileId),
    calls: e.calls,
    imports: e.imports,
    weight: e.weight,
  }));
}

export function getFileGitStatus(index, file) {
  const fk = fileKey(index.repo, file);
  const fid = index.pools.file.map.get(fk);
  if (fid === undefined) return null;
  return index.gitMap.get(fid) || null;
}

export function getAssociatedTests(index, entityName) {
  const ek = entityKey(entityName);
  const eid = index.pools.entity.map.get(ek);
  if (eid === undefined) return [];
  const ent = index.indexes.entity.get(eid);
  return ent.testFileIds.map(id => index.pools.file.keyOf(id));
}

export function getEntityAtFile(index, file) {
  const fk = fileKey(index.repo, file);
  const fid = index.pools.file.map.get(fk);
  if (fid === undefined) return [];
  const findex = index.indexes.file.get(fid);
  if (!findex) return [];
  return findex.entities.map(id => index.pools.entity.keyOf(id)).map(k => k.replace('ent:', ''));
}

export function selectEntities(index, entityNames) {
  const fileIds = new Set();
  const testIds = new Set();
  const docIds = new Set();
  const skillIds = new Set();
  const structuralEdges = [];
  
  for (const name of entityNames) {
    const files = getEntityFiles(index, name);
    for (const f of files.code) fileIds.add(f);
    for (const f of files.tests) { fileIds.add(f); testIds.add(f); }
    for (const f of files.docs) { fileIds.add(f); docIds.add(f); }
    for (const f of files.skills) { fileIds.add(f); skillIds.add(f); }
    // Structural connections for selected entity files
    for (const f of files.code) {
      const edges = getFileStructuralConnections(index, f);
      structuralEdges.push(...edges.map(e => ({ source: f, ...e })));
    }
  }
  
  return {
    fileIds: Array.from(fileIds),
    testIds: Array.from(testIds),
    docIds: Array.from(docIds),
    skillIds: Array.from(skillIds),
    structuralEdges,
  };
}

export function invalidateIndexForChanges(index, changedFiles) {
  const repo = index.repo;
  const affected = new Set();
  for (const file of changedFiles) {
    const fk = fileKey(repo, file);
    const fid = index.pools.file.map.get(fk);
    if (fid !== undefined) {
      affected.add(fid);
      const adj = index.structuralAdj.get(fid);
      if (adj) for (const tgt of adj.keys()) affected.add(tgt);
    }
  }
  return affected;
}

export function refreshIndexIncremental(index) {
  // Full rebuild on significant changes; true incremental in a later pass
  return buildSemanticIndex(index.repo);
}

export default { buildSemanticIndex, loadOrBuildIndex, serializeIndex, deserializeIndex, isIndexValid, getEntityFiles, getFileStructuralConnections, getFileGitStatus, getAssociatedTests, getEntityAtFile, selectEntities, invalidateIndexForChanges, refreshIndexIncremental };
