// Entity: CodeGraph
// Relationship: Assembles the source inventory and per-feature summaries from repository evidence.
// Feature working-set extensions: source inventory and a derived Mini Spec from existing
// repository knowledge. Nothing is stored; the entities, Markdown and tests remain the authority.
import fs from 'node:fs';
import path from 'node:path';
import { knowledge } from './knowledge.mjs';
import { testRunnerInfo } from './test-runner.mjs';
import { structuralDependencies } from './structural.mjs';

export function listSourceFiles(root) {
  const k = knowledge(root);
  return {
    repo: k.repo,
    files: [...k.files.entries()].map(([file, record]) => ({ file, kind: record.kind, entities: record.entities }))
      .sort((a, b) => a.file.localeCompare(b.file)),
    docs: [...k.docs.values()].map(doc => ({ file: doc.file, kind: doc.kind })).sort((a, b) => a.file.localeCompare(b.file)),
  };
}

function read(root, file) {
  try { return fs.readFileSync(path.join(root, file), 'utf8'); } catch { return ''; }
}

function purposeForEntity(text, name) {
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^#{1,6}\s/.test(lines[index]) || !lines[index].includes(name)) continue;
    const body = [];
    for (let cursor = index + 1; cursor < lines.length && !/^#{1,6}\s/.test(lines[cursor]); cursor += 1) {
      if (lines[cursor].trim()) body.push(lines[cursor].trim());
      if (body.join(' ').length > 420) break;
    }
    if (body.length) return {
      text: body.join(' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 520),
      line: index + 1,
    };
  }
  return null;
}

function testTitles(root, files, name) {
  const titles = [];
  for (const file of files) {
    const text = read(root, file);
    const found = [];
    for (const match of text.matchAll(/^\s*(?:it|test|describe)\s*\(\s*['"`]([^'"`\n]{3,160})['"`]/gm)) found.push(match[1]);
    for (const match of text.matchAll(/^\s*def\s+(test_\w+)\s*\(/gm)) found.push(match[1].replace(/_/g, ' '));
    const preferred = found.filter(title => title.toLowerCase().includes(name.toLowerCase()));
    for (const title of preferred.length ? preferred : found) {
      if (!titles.includes(title)) titles.push(title);
      if (titles.length >= 20) return titles;
    }
  }
  return titles;
}

/**
 * A Mini Spec is a read-only projection. Markdown supplies feature-level purpose and
 * constraints where it already says something. Source annotations supply file-level
 * Relationships. Tests and co-occurring Entities are listed as evidence, not as invented
 * requirements. A missing field is reported as a gap, never filled from another layer.
 */
export async function featureMiniSpec(root, name, { structural: includeStructural = true } = {}) {
  const k = knowledge(root);
  const entity = k.entities.find(item => item.name === name);
  if (!entity) return { found: false, entity: name };
  const docs = [...entity.docs].sort((a, b) => a.file.localeCompare(b.file));
  const docTexts = docs.map(doc => ({ doc, text: read(root, doc.file) }));

  let purpose = null;
  for (const { doc, text } of docTexts) {
    const excerpt = purposeForEntity(text, name);
    if (excerpt) { purpose = { ...excerpt, source: doc.file }; break; }
  }

  const constraints = [];
  for (const canonical of ['AGENTS.md', 'ARCHITECTURE.md', 'DONT.md', 'CODEGRAPH.md', 'RUNTIME.md', 'plugin.md']) {
    const text = read(root, canonical);
    if (!text) continue;
    for (const line of text.split(/\r?\n/)) {
      const clean = line.replace(/^[-*>\s]+/, '').trim();
      if (!clean.includes(name)) continue;
      if (!/\b(must|never|only|required|shall|cannot|do not|don't)\b/i.test(clean)) continue;
      if (!constraints.includes(clean)) constraints.push(clean.slice(0, 360));
      if (constraints.length >= 10) break;
    }
    if (constraints.length >= 10) break;
  }

  const coOccurrence = new Map();
  const add = (other) => { if (other && other !== name) coOccurrence.set(other, (coOccurrence.get(other) || 0) + 1); };
  const filesHere = new Set(entity.code.map(entry => entry.file));
  for (const file of filesHere) {
    for (const other of k.files.get(file)?.entities || []) add(other);
  }
  for (const doc of docs) for (const other of k.docs.get(doc.file)?.entities || []) add(other);
  const dependencies = [...coOccurrence.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12).map(([entity, mentions]) => ({ entity, mentions }));

  const tests = entity.tests.map(test => test.file);
  const structural = includeStructural
    ? await structuralDependencies(root, entity.code.map(entry => entry.file))
    : undefined;
  const titles = testTitles(root, tests, name);
  const runner = testRunnerInfo(root);
  const gaps = [];
  if (!docs.length) gaps.push('No Markdown or skill mentions this Entity.');
  else if (!purpose) gaps.push('Markdown mentions this Entity, but no explicit feature-level documentation or specification was found; file-level Relationships are not feature documentation.');
  if (!tests.length) gaps.push('No associated automated test.');
  if (!constraints.length) gaps.push('No explicit architectural constraint found in canonical documents.');
  if (!runner.available) gaps.push('No existing test runner is configured.');

  return {
    found: true, entity: name, repo: k.repo,
    purpose,
    fileRelationships: entity.code.map(entry => ({ file: entry.file, relationship: entry.relationship })),
    architecturalConstraints: constraints,
    existingTestTitles: titles,
    dependencies,
    ...(structural ? { structural } : {}),
    verification: {
      tests, runner: runner.runner, runners: runner.runners, script: runner.script, command: runner.command,
    },
    documents: docs.map(doc => ({
      file: doc.file, kind: doc.kind,
      ...(doc.lines?.length ? { lines: doc.lines } : {}),
      ...(doc.source ? { source: doc.source } : {}),
    })),
    gaps,
  };
}

/**
 * Deterministic architectural coverage assessment. It measures authored knowledge only;
 * incomplete repositories receive numbers and gaps, never an import refusal or an automatic fix.
 */
export function assessRepository(root, options = {}) {
  const k = knowledge(root, Boolean(options.refresh));
  const docTexts = new Map();
  for (const doc of k.docs.values()) docTexts.set(doc.file, read(root, doc.file));

  const missingSpecifications = [];
  let documentedEntities = 0;
  for (const entity of k.entities) {
    const hasDocumentedPurpose = entity.docs.some(doc => Boolean(purposeForEntity(docTexts.get(doc.file) || '', entity.name)));
    if (hasDocumentedPurpose) documentedEntities += 1;
    else missingSpecifications.push(entity.name);
  }

  const sourceRecords = [...k.files.values()].filter(file => file.kind === 'source');
  const annotatedSourceFiles = sourceRecords.filter(file => file.relationships.length > 0);
  const unannotatedSourceFiles = sourceRecords.filter(file => file.relationships.length === 0);
  const incompleteRelationships = [];
  for (const file of unannotatedSourceFiles) {
    const text = read(root, file.file).split(/\r?\n/).slice(0, 100).join('\n');
    if (/\b(?:Entity|Relationship):/.test(text)) incompleteRelationships.push(file.file);
  }
  const docs = [...k.docs.values()];
  const skills = docs.filter(doc => doc.kind === 'skill');
  const sourcePairCount = sourceRecords.reduce((total, file) => total + file.relationships.length, 0);
  const entitiesWithCode = k.entities.filter(entity => entity.code.length > 0).length;
  const entitiesWithTests = k.entities.filter(entity => entity.tests.length > 0).length;
  const unresolvedKinds = { missingAnnotations: 0, incompleteRelationships: incompleteRelationships.length, markdownMentions: 0, unassociatedTests: 0 };
  for (const item of k.unresolved) {
    if (item.kind === 'missing-annotation') unresolvedKinds.missingAnnotations += 1;
    else if (item.kind === 'markdown-mention') unresolvedKinds.markdownMentions += 1;
    else if (item.kind === 'unassociated-test') unresolvedKinds.unassociatedTests += 1;
  }
  const runner = testRunnerInfo(root);
  const layout = options.coverage?.summary;
  const layoutFiles = { annotated: 0, uncovered: 0, book: 0, other: 0, unassigned: 0 };
  for (const file of Object.values(options.coverage?.files || {})) {
    if (Object.prototype.hasOwnProperty.call(layoutFiles, file.status)) layoutFiles[file.status] += 1;
  }
  const indexedCodeFiles = layoutFiles.annotated + layoutFiles.uncovered;
  const annotatedNodes = layout?.annotated || 0;
  const uncoveredNodes = layout?.uncovered || 0;
  const codeNodes = annotatedNodes + uncoveredNodes;
  const sourcePercent = indexedCodeFiles ? (layoutFiles.annotated / indexedCodeFiles) * 100 : 0;
  const nodePercent = codeNodes ? (annotatedNodes / codeNodes) * 100 : 0;

  return {
    repo: k.repo,
    generatedAt: new Date().toISOString(),
    indexed: {
      sourceFiles: sourceRecords.length,
      testFiles: [...k.tests.keys()].length,
      entities: k.entities.length,
      markdownFiles: docs.length - skills.length,
      skillFiles: skills.length,
      codegraphNodes: layout?.nodes || 0,
    },
    coverage: {
      sourceFiles: sourceRecords.length,
      annotatedSourceFiles: annotatedSourceFiles.length,
      unannotatedSourceFiles: unannotatedSourceFiles.length,
      indexedCodeFiles,
      annotatedFiles: layoutFiles.annotated,
      unannotatedFiles: layoutFiles.uncovered,
      filePercent: Math.round(sourcePercent * 10) / 10,
      indexedCodeNodes: codeNodes,
      annotatedNodes,
      unannotatedNodes: uncoveredNodes,
      nodePercent: Math.round(nodePercent * 10) / 10,
    },
    associations: {
      validEntityAssociations: sourcePairCount,
      filesWithValidRelationships: annotatedSourceFiles.length,
      entitiesWithCode,
      entitiesWithoutCode: k.entities.length - entitiesWithCode,
    },
    unresolved: {
      ...unresolvedKinds,
      total: k.unresolved.length,
      incompleteRelationshipFiles: incompleteRelationships.slice(0, 25),
    },
    documents: {
      markdownFiles: docs.length - skills.length,
      skillFiles: skills.length,
      markdownReferencingEntities: docs.filter(doc => doc.kind !== 'skill' && doc.entities.length > 0).length,
      skillsReferencingEntities: skills.filter(doc => doc.entities.length > 0).length,
      entitiesWithoutDocuments: k.entities.filter(entity => entity.docs.length === 0).length,
    },
    specifications: {
      existing: documentedEntities,
      missing: missingSpecifications.length,
      missingEntities: missingSpecifications,
    },
    verification: {
      testFiles: [...k.tests.keys()].length,
      entitiesWithTests,
      entitiesWithoutTests: k.entities.length - entitiesWithTests,
      availableRunners: runner.runners,
      runnerAvailable: runner.available,
    },
  };
}
