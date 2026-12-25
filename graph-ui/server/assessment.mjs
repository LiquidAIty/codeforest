// Entity: CodeGraph
// Relationship: Examines existing annotation metadata and reports gaps without rebuilding CodeGraph.
// Optional, cancellable architectural-annotation assessment. Source files are evaluated once
// from cached knowledge metadata; CodeGraph nodes are never rebuilt or repositioned by this job.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { knowledge } from './knowledge.mjs';

const jobs = new Map();
const KEEP_MS = 30 * 60_000;

function countAnnotationMarkers(root, file) {
  try {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 100);
    const entity = lines.filter(line => /^[\s/*#-]*Entity:\s*\S+/i.test(line.replace(/^\s*(?:\/\/+|\/\*+|\*+|#+)\s?/, ''))).length;
    const relationship = lines.filter(line => /^[\s/*#-]*Relationship:\s*\S+/i.test(line.replace(/^\s*(?:\/\/+|\/\*+|\*+|#+)\s?/, ''))).length;
    return { entity, relationship };
  } catch { return { entity: 0, relationship: 0 }; }
}

function evaluate(root, record) {
  if (record.relationships.length > 0) {
    return {
      file: record.file, status: 'passed', entityCount: record.entities.length, relationshipCount: record.relationships.length,
      entities: [...new Set(record.entities)].sort(), message: 'Valid Entity and Relationship annotations found in the source header.',
    };
  }
  const markers = countAnnotationMarkers(root, record.file);
  if (markers.entity || markers.relationship) {
    const missing = [];
    if (!markers.entity) missing.push('Entity');
    if (!markers.relationship) missing.push('Relationship');
    if (!missing.length) missing.push('valid Entity/Relationship pairing');
    return {
      file: record.file, status: 'incomplete', entityCount: record.entities.length, relationshipCount: record.relationships.length,
      markers, missing,
      message: markers.entity && markers.relationship
        ? 'Entity and Relationship markers exist but do not form valid annotation pairs.'
        : `Incomplete annotation header: missing ${missing.join(' and ')}.`,
    };
  }
  return {
    file: record.file, status: 'failed', entityCount: 0, relationshipCount: 0, markers,
    missing: ['Entity', 'Relationship'],
    message: 'No valid Entity: / Relationship: annotation header was found in the first 100 lines.',
  };
}

function countsOf(files) {
  const counts = { passed: 0, failed: 0, incomplete: 0, pending: 0, excluded: 0 };
  for (const result of Object.values(files)) if (counts[result.status] !== undefined) counts[result.status] += 1;
  return counts;
}

function snapshot(job) {
  const evaluated = Object.keys(job.files).length;
  const remaining = Math.max(0, job.total - evaluated);
  const percent = job.total ? (evaluated / job.total) * 100 : 100;
  const passedPercent = job.total ? (job.counts.passed / job.total) * 100 : 0;
  return {
    id: job.id, status: job.status, startedAt: job.startedAt, finishedAt: job.finishedAt || null,
    total: job.total, evaluated, remaining, percent,
    passedPercent: Math.round(passedPercent * 10) / 10,
    counts: { ...job.counts, pending: remaining },
    files: job.files,
    eligible: job.eligible,
    excludedPattern: job.excludedPattern,
    error: job.error || '',
  };
}

function schedule(job, root, records, cursor) {
  if (job.status !== 'running') return;
  const batch = records.slice(cursor, cursor + 8);
  for (const record of batch) {
    if (job.status !== 'running') break;
    const result = evaluate(root, record);
    job.files[record.file] = result;
    job.counts[result.status] += 1;
  }
  const next = cursor + batch.length;
  if (next >= records.length) {
    job.status = 'complete'; job.finishedAt = Date.now();
    return;
  }
  setTimeout(() => schedule(job, root, records, next), 0);
}

export function startAssessment(root, options = {}) {
  for (const [id, job] of jobs) if (Date.now() - job.startedAt > KEEP_MS) jobs.delete(id);
  const k = knowledge(root, options.refresh !== false);
  const records = [...k.files.values()].filter(record => record.kind === 'source').sort((a, b) => a.file.localeCompare(b.file));
  const excluded = [...k.files.values()].filter(record => record.kind !== 'source').map(record => record.file);
  const job = {
    id: randomUUID(), status: 'running', startedAt: Date.now(), finishedAt: 0,
    total: records.length, counts: { passed: 0, failed: 0, incomplete: 0 },
    files: {}, eligible: records.map(record => record.file), excludedPattern: 'Test files, Markdown and non-source files are excluded from annotation assessment.',
    excluded, error: '',
  };
  jobs.set(job.id, job);
  schedule(job, root, records, 0);
  return snapshot(job);
}

export function getAssessment(id) {
  const job = jobs.get(id);
  return job ? snapshot(job) : null;
}

export function cancelAssessment(id) {
  const job = jobs.get(id);
  if (!job) return null;
  if (job.status === 'running') { job.status = 'cancelled'; job.finishedAt = Date.now(); }
  return snapshot(job);
}
