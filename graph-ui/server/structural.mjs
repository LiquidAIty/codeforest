// Entity: Relationship Exploration
// Relationship: Retrieves native dependency evidence and computes structural weights for selected files.
// Structural CodeGraph dependencies for a category working set. Calls the existing CodeGraph CLI;
// no index is created, no schema is changed and no cache/database is touched.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const cache = new Map();
const pending = new Map();
const CACHE_MS = 300_000;
const runFile = promisify(execFile);

export function codegraphProjectName(root) {
  return String(root).replace(/\\/g, '/').replace(/^([A-Za-z]):\//, '$1-').replace(/\/+/g, '-').replace(/-+$/g, '');
}

/**
 * Code node mass uses only actual CodeGraph structural evidence:
 *   40% incoming calls+imports, 25% outgoing calls+imports,
 *   25% unique-neighbour degree centrality, 10% source lines.
 * Every metric is log-compressed (where unbounded) and normalized first.
 */
function codeMass(root, files, edges) {
  const incoming = new Map(files.map(file => [file, 0]));
  const outgoing = new Map(files.map(file => [file, 0]));
  const neighbours = new Map(files.map(file => [file, new Set()]));
  for (const edge of edges) {
    const weight = Math.max(0, (edge.calls || 0) + (edge.imports || 0));
    if (incoming.has(edge.target)) incoming.set(edge.target, incoming.get(edge.target) + weight);
    if (outgoing.has(edge.source)) outgoing.set(edge.source, outgoing.get(edge.source) + weight);
    neighbours.get(edge.source)?.add(edge.target);
    neighbours.get(edge.target)?.add(edge.source);
  }
  const loc = new Map();
  for (const file of files) {
    try { loc.set(file, fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/).length); }
    catch { loc.set(file, 0); }
  }
  const maxOf = values => Math.max(0, ...values);
  const maxIncoming = maxOf(incoming.values());
  const maxOutgoing = maxOf(outgoing.values());
  const maxNeighbours = maxOf([...neighbours.values()].map(set => set.size));
  const maxLoc = maxOf(loc.values());
  const compression = (value, max) => (max > 0 ? Math.log1p(value) / Math.log1p(max) : 0);
  const metrics = {};
  for (const file of files) {
    const normalized = {
      incoming: compression(incoming.get(file), maxIncoming),
      outgoing: compression(outgoing.get(file), maxOutgoing),
      centrality: maxNeighbours > 0 ? neighbours.get(file).size / maxNeighbours : 0,
      lines: compression(loc.get(file), maxLoc),
    };
    const mass = 0.4 * normalized.incoming + 0.25 * normalized.outgoing
      + 0.25 * normalized.centrality + 0.1 * normalized.lines;
    metrics[file] = {
      incoming: incoming.get(file), outgoing: outgoing.get(file),
      uniqueNeighbours: neighbours.get(file).size, centrality: normalized.centrality,
      lines: loc.get(file), normalized, mass,
    };
  }
  return metrics;
}

function shapeKey(root, files) {
  const stamps = files.map(file => {
    try {
      const stat = fs.statSync(path.join(root, file));
      return `${file}:${stat.mtimeMs}:${stat.size}`;
    } catch {
      return `${file}:missing`;
    }
  });
  return `${root}::${stamps.join('\u0000')}`;
}

async function shape(root, files) {
  const key = shapeKey(root, files);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const job = loadShape(root, files).then(value => {
    cache.set(key, { at: Date.now(), value });
    return value;
  }).finally(() => {
    if (pending.get(key) === job) pending.delete(key);
  });
  pending.set(key, job);
  return job;
}

async function loadShape(root, files) {
  const project = codegraphProjectName(root);
  const list = `[${files.map(file => `'${file.replace(/\\/g, '/').replace(/'/g, "\\'")}'`).join(',')}]`;
  const merged = new Map();
  let truncated = false;
  for (const relation of ['CALLS', 'IMPORTS']) {
    const query = `MATCH (a)-[r:${relation}]->(b) WHERE a.file_path IN ${list} AND b.file_path IN ${list} RETURN a.file_path AS src, b.file_path AS dst LIMIT 8000`;
    try {
      const { stdout } = await runFile('codebase-memory-mcp', ['cli', '--quiet', 'query_graph', '--project', project, '--query', query, '--max-rows', '8000', '--format', 'json'], {
        encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout);
      if (parsed.has_more || parsed.truncated) truncated = true;
      for (const row of parsed.rows || []) {
        const source = String(row[0]); const target = String(row[1]);
        if (!source || !target || source === target) continue;
        const key2 = `${source}->${target}`;
        const current = merged.get(key2) || { source, target, calls: 0, imports: 0 };
        if (relation === 'CALLS') current.calls += 1; else current.imports += 1;
        merged.set(key2, current);
      }
    } catch (error) {
      const detail = String(error?.stderr || error?.message || error).slice(0, 300);
      return { project, edges: [], metrics: {}, error: `CodeGraph ${relation} query unavailable for this repository: ${detail}` };
    }
  }
  const edges = [...merged.values()].map(edge => ({ ...edge, kind: edge.calls > 0 ? 'CALLS' : 'IMPORTS', count: edge.calls + edge.imports }));
  const value = { project, edges, metrics: codeMass(root, files, edges), ...(truncated ? { truncated: true } : {}) };
  return value;
}

export async function structuralDependencies(root, files) {
  if (!Array.isArray(files) || files.length === 0) return { project: codegraphProjectName(root), edges: [], metrics: {} };
  return shape(root, [...new Set(files)].sort());
}
