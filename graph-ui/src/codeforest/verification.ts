// Entity: Verification Impact
// Relationship: Projects actual test evidence through direct associations and marks evidence stale when related files change.
import type { GitStatus } from './api';
export function gitMap(state:GitStatus|null){return new Map((state?.entries||[]).map(e=>[e.path,e.code+':'+e.stamp]));}
// Deterministic test-evidence projection: real test results travel only over the graph's
// authored test and coverage links. A pass is evidence for those links, not proof for all Code.
import { testNodeId, type CodeForest } from './graphModel';

export type VerificationState = 'passed' | 'failed' | 'running' | 'stale' | 'untested' | 'incomplete';
export type VerificationItem = {
  file?: string; name: string; fullName?: string;
  status: 'passed' | 'failed' | 'skipped'; durationMs?: number; message?: string;
};
export type VerificationRun = {
  files?: string[]; results?: VerificationItem[]; passed?: boolean; exitCode?: number | null; timedOut?: boolean;
};
export type VerificationResult = { runs?: VerificationRun[]; tests?: VerificationItem[] };
export type VerificationProjection = {
  statuses: Record<string, VerificationState>;
  evidence: Record<string, VerificationItem[]>;
};

const RANK: Record<VerificationState, number> = { untested: 0, incomplete:1.5, passed: 1, stale: 2, running: 3, failed: 4 };

export function combineVerification(states: VerificationState[]): VerificationState {
  let result: VerificationState = 'untested';
  for (const state of states) if (RANK[state] > RANK[result]) result = state;
  return result;
}

export function statusByTestFile(result: VerificationResult): Record<string, VerificationState> {
  const statuses: Record<string, VerificationState> = {};
  const tests = result.tests || [];
  for (const run of result.runs || []) {
    const files = run.files || [];
    for (const file of files) {
      const items = (run.results?.length ? run.results : tests).filter(item => item.file === file);
      if (items.some(item => item.status === 'failed')) statuses[file] = 'failed';
      else if (items.some(item => item.status === 'passed')) statuses[file] = 'passed';
      else if (run.passed === false || (run.exitCode != null && run.exitCode !== 0) || run.timedOut) statuses[file] = 'incomplete';
      else statuses[file] = 'untested';
    }
  }
  for (const item of tests) {
    if (!item.file) continue;
    statuses[item.file] = combineVerification([statuses[item.file] || 'untested', item.status === 'failed' ? 'failed' : item.status === 'passed' ? 'passed' : 'untested']);
  }
  return statuses;
}

function addEvidence(map: Record<string, VerificationItem[]>, id: string, items: VerificationItem[]): void {
  if (!items.length) return;
  const current = map[id] || [];
  const seen = new Set(current.map(item => `${item.file || ''}:${item.fullName || item.name}:${item.message || ''}`));
  const next = [...current];
  for (const item of items) {
    const key = `${item.file || ''}:${item.fullName || item.name}:${item.message || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(item);
  }
  map[id] = next;
}

/**
 * Set test nodes first, then follow the real graph links:
 * test -> covers -> production file; Entity -> test; Entity -> code.
 * The failed state dominates any passing or stale state.
 */
export function buildVerificationProjection(
  graph: CodeForest, byTestFile: Record<string, VerificationState>, tests: VerificationItem[],
): VerificationProjection {
  const statuses: Record<string, VerificationState> = {};
  const evidence: Record<string, VerificationItem[]> = {};
  const set = (id: string, state: VerificationState, items: VerificationItem[] = []): boolean => {
    const previous = statuses[id] || 'untested';
    const next = combineVerification([previous, state]);
    if (next !== previous) statuses[id] = next;
    if (items.length) addEvidence(evidence, id, items);
    return next !== previous;
  };
  for (const [file, state] of Object.entries(byTestFile)) {
    const testId = testNodeId(file);
    if (graph.nodes.some(node => node.id === testId)) set(testId, state, tests.filter(item => item.file === file));
  }
  let changed = true;
  for (let pass = 0; pass < 5 && changed; pass += 1) {
    changed = false;
    for (const link of graph.links) {
      const state = statuses[link.source] || 'untested';
      if (state !== 'untested' && link.kind === 'covers') {
        if (set(link.target, state, evidence[link.source] || [])) changed = true;
      }
      const targetState = statuses[link.target] || 'untested';
      if (targetState !== 'untested' && (link.kind === 'test' || link.kind === 'code')) {
        if (set(link.source, targetState, evidence[link.target] || [])) changed = true;
      }
    }
  }
  return { statuses, evidence };
}

export function markStaleForChangedPaths(
  graph: CodeForest, byTestFile: Record<string, VerificationState>, changedPaths: Set<string>,
): Record<string, VerificationState> {
  const next = { ...byTestFile };
  for (const file of Object.keys(next)) {
    if (changedPaths.has(file)) { next[file] = 'stale'; continue; }
    const id = testNodeId(file);
    const covered = graph.links.filter(link => link.kind === 'covers' && link.source === id)
      .map(link => graph.nodes.find(node => node.id === link.target)?.file || '')
      .filter(Boolean);
    if (covered.some(path => changedPaths.has(path))) next[file] = 'stale';
  }
  return next;
}

export const VERIFICATION_LABEL: Record<VerificationState, string> = {
  incomplete:'Runner incomplete · no individual failure recorded',
  passed: 'Associated tests passed',
  failed: 'Associated test failed',
  running: 'Tests running',
  stale: 'Previous result is stale',
  untested: 'No test evidence',
};
