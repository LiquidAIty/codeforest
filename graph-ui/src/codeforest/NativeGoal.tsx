// Entity: Agent Integration
// Relationship: Displays the optional native Goal/TODO projection and preserves its opening CodeForest selection as a Goal draft while code is selected.
import { useEffect, useState } from 'react';

export type NativeGoalSnapshot = {
  readonly id: string;
  readonly revision: number | string;
  readonly objective: string;
  readonly phase: 'active' | 'paused' | 'blocked' | 'complete';
  readonly blockedReason?: { readonly code: string; readonly message: string };
  readonly maxGoalRounds: number;
};

export type NativeGoalProjection = {
  readonly goal: NativeGoalSnapshot;
  readonly roundsStarted: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly unit?: 'turns';
};

export type NativeTodo = {
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
};

export type GoalSelection = {
  readonly files: readonly string[];
  readonly tests: readonly string[];
  readonly entities: readonly string[];
};

export type LinkedGoalSelection = {
  readonly files: string[];
  readonly tests: string[];
  readonly entities: string[];
  readonly capturedAt: number;
  readonly repo?: string;
  readonly branch?: string;
  readonly head?: string;
};

const STORAGE_PREFIX = 'codeforest.goal-selection.v1:';
const PHASES: Record<NativeGoalSnapshot['phase'], string> = {
  active: 'Active',
  paused: 'Paused',
  blocked: 'Blocked',
  complete: 'Complete',
};
const TODO_STATUS: Record<NativeTodo['status'], string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
};

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].filter(Boolean).sort();
}

export function normalizeGoalSelection(selection: GoalSelection): Pick<LinkedGoalSelection, 'files' | 'tests' | 'entities'> {
  return {
    files: uniqueSorted(selection.files),
    tests: uniqueSorted(selection.tests),
    entities: uniqueSorted(selection.entities),
  };
}

export function goalSelectionKey(sessionId: string, goalId: string): string {
  return STORAGE_PREFIX + sessionId + ':' + goalId;
}

export function planSelectionKey(sessionId: string, root?: string): string {
  return STORAGE_PREFIX + 'plan:' + sessionId + ':' + (root || '');
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readGoalSelection(key: string, storage = browserStorage()): LinkedGoalSelection | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LinkedGoalSelection>;
    if (!Array.isArray(value.files) || !Array.isArray(value.tests) || !Array.isArray(value.entities)
      || typeof value.capturedAt !== 'number'
      || [...value.files, ...value.tests, ...value.entities].some(part => typeof part !== 'string')) return null;
    return {
      files: uniqueSorted(value.files),
      tests: uniqueSorted(value.tests),
      entities: uniqueSorted(value.entities),
      capturedAt: value.capturedAt,
      ...(typeof value.repo === 'string' ? { repo: value.repo } : {}),
      ...(typeof value.branch === 'string' ? { branch: value.branch } : {}),
      ...(typeof value.head === 'string' ? { head: value.head } : {}),
    };
  } catch {
    return null;
  }
}

export function sameGoalSelection(left: GoalSelection, right: GoalSelection): boolean {
  const a = normalizeGoalSelection(left);
  const b = normalizeGoalSelection(right);
  return JSON.stringify(a) === JSON.stringify(b);
}

type Props = {
  goal?: NativeGoalProjection | null;
  todos?: readonly NativeTodo[] | null;
  selection: GoalSelection;
  sessionId?: string;
  root?: string;
  branch?: string;
  head?: string;
  hasPlan?: boolean;
  changedFiles?: readonly string[];
  inspectedFiles?: readonly string[];
  verification?: Readonly<Record<string, number>>;
  onOpen?: (file: string) => void;
};

type Stage = 'PLAN' | 'GOAL' | 'REVIEW';

export default function NativeGoal({ goal, todos, selection, sessionId, root, branch, head, hasPlan=false, changedFiles=[], inspectedFiles=[], verification={}, onOpen }: Props) {
  const current = normalizeGoalSelection(selection);
  const signature = JSON.stringify(current);
  const session=sessionId||'local';
  const goalKey = goal ? goalSelectionKey(session, goal.goal.id) : '';
  const planKey = planSelectionKey(session, root);
  const [linked, setLinked] = useState<LinkedGoalSelection | null>(null);

  useEffect(() => {
    const next = JSON.parse(signature) as Pick<LinkedGoalSelection, 'files' | 'tests' | 'entities'>;
    const storage = browserStorage();
    const hasSelection = next.files.length > 0 || next.tests.length > 0 || next.entities.length > 0;
    if (goal) {
      const stored = readGoalSelection(goalKey);
      if (stored) { setLinked(stored); return; }
      const opening = readGoalSelection(planKey);
      if (opening) {
        try { storage?.setItem(goalKey, JSON.stringify(opening)); } catch { /* current view still shows it */ }
        setLinked(opening); return;
      }
      if (!hasSelection) { setLinked(null); return; }
      const captured: LinkedGoalSelection = { ...next, capturedAt: Date.now(), ...(root ? { repo: root } : {}), ...(branch ? { branch } : {}), ...(head ? { head } : {}) };
      try { storage?.setItem(goalKey, JSON.stringify(captured)); } catch { /* current view still shows it */ }
      setLinked(captured); return;
    }
    if (hasPlan && planKey && hasSelection) {
      const stored = readGoalSelection(planKey);
      if (stored) { setLinked(stored); return; }
      const captured: LinkedGoalSelection = { ...next, capturedAt: Date.now(), ...(root ? { repo: root } : {}), ...(branch ? { branch } : {}), ...(head ? { head } : {}) };
      try { storage?.setItem(planKey, JSON.stringify(captured)); } catch { /* current view still shows it */ }
      setLinked(captured); return;
    }
    setLinked(null);
  }, [sessionId, goalKey, planKey, goal, hasPlan, signature, root, branch, head]);

  const stage: Stage | null = goal ? goal.goal.phase === 'complete' ? 'REVIEW' : 'GOAL' : hasPlan ? 'PLAN' : null;
  if (!stage) return null;
  const items = todos || [];
  const completed = items.filter(item => item.status === 'completed').length;
  const active = items.filter(item => item.status === 'in_progress').length;
  const pending = items.filter(item => item.status === 'pending').length;
  const same = linked ? sameGoalSelection(linked, current) : false;
  const startedWithGoal = linked && goal ? linked.capturedAt <= goal.createdAt + 60_000 : false;
  const selectionCount = linked ? linked.files.length + linked.tests.length : 0;
  const changed=[...new Set(changedFiles)].sort();
  const inspected=[...new Set(inspectedFiles)].sort();
  const verificationSummary=['passed','failed','running','stale','incomplete','untested']
    .filter(status=>(verification[status]||0)>0).map(status=>`${verification[status]} ${status}`).join(' · ');

  return <section className="cf-native-goal" aria-label="Goal" data-testid="native-goal">
    <div className="cf-native-goal-detail">
    {goal ? <>
      <header>
        <span className={'cf-native-goal-phase is-' + goal.goal.phase}>{PHASES[goal.goal.phase]}</span>
        <strong>Goal</strong>
        <small>{goal.roundsStarted} / {goal.goal.maxGoalRounds} {goal.unit==='turns'?'goal turns':'goal rounds'}</small>
      </header>
      <p className="cf-native-goal-objective">{goal.goal.objective}</p>
      {goal.goal.blockedReason && <p className="cf-native-goal-blocked">
        <strong>{goal.goal.blockedReason.code}</strong> {goal.goal.blockedReason.message}
      </p>}
      <div className="cf-native-goal-todos" aria-label="Native TODO items">
        <div><strong>Native TODOs</strong><small>{completed} completed · {active} in progress · {pending} pending</small></div>
        {items.length ? <ul>{items.map((item, index) => <li key={index} data-status={item.status}>
          <span>{TODO_STATUS[item.status]}</span>{item.content}
        </li>)}</ul> : <small>No native TODO items recorded for this Goal.</small>}
      </div>
    </> : <>
      <header>
        <span className="cf-native-goal-phase is-plan">Goal draft</span>
        <strong>Opening Goal scope</strong>
      </header>
      <p className="cf-native-goal-objective">This Goal draft becomes the native Harness Goal’s objective and initial scope when the Goal is created. It is not a separate approval path; CodeForest cannot create or advance the Harness Goal.</p>
    </>}
    <div className="cf-native-goal-link">
      {linked ? <>
        <strong>{stage==='PLAN' ? 'Opening Goal scope captured' : startedWithGoal ? 'Code selection captured when this Goal began' : 'First CodeForest selection observed for this Goal'}</strong>
        <small>{selectionCount} files or tests · {linked.entities.length} entities · {same
          ? 'current checks match this captured selection'
          : 'current checks differ from this captured selection'}</small>
        {(linked.repo||linked.branch||linked.head)&&<small className="cf-native-goal-baseline">
          Opening baseline{linked.repo ? ' · ' + linked.repo : ''}{linked.branch ? ' · branch ' + linked.branch : ''}{linked.head ? ' · ' + linked.head.slice(0,12) : ''}
        </small>}
        {selectionCount + linked.entities.length > 0 && <details>
          <summary>Captured code scope</summary>
          <ul>
            {linked.files.map(file => <li key={'file:' + file}><button type="button" className="dg-inline-button cf-path"
              onClick={() => onOpen?.(file)}>{file}</button></li>)}
            {linked.tests.map(file => <li key={'test:' + file}><button type="button" className="dg-inline-button cf-path"
              onClick={() => onOpen?.(file)}>{file} (test)</button></li>)}
            {linked.entities.map(entity => <li key={'entity:' + entity}>{entity}</li>)}
          </ul>
        </details>}
      </> : <small>{goal ? 'No CodeForest selection has been linked to this Goal yet. Select files and tests to tie the opening selection to it.' : 'Select files and tests to capture the opening Goal draft.'}</small>}
    </div>
    <div className="cf-native-goal-evidence" aria-label="Live work evidence">
      <div><strong>Live work evidence</strong><small>observed, not inferred from TODO state</small></div>
      <p><b>Working-tree changes</b> · {changed.length}</p>
      {changed.length ? <details><summary>{changed.length} changed files</summary><ul>
        {changed.map(file=><li key={file}><button type="button" className="dg-inline-button cf-path" onClick={()=>onOpen?.(file)}>{file}</button></li>)}
      </ul></details> : <small>No working-tree changes detected.</small>}
      <p><b>Inspected through CodeForest</b> · {inspected.length}</p>
      {inspected.length ? <details><summary>{inspected.length} inspected files</summary><ul>
        {inspected.map(file=><li key={file}><button type="button" className="dg-inline-button cf-path" onClick={()=>onOpen?.(file)}>{file}</button></li>)}
      </ul></details> : <small>No CodeForest inspections recorded in this view yet.</small>}
      <p><b>Verification</b> · {verificationSummary || 'none observed yet'}</p>
    </div>
    </div>
  </section>;
}
