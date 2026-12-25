// Entity: Agent Integration
// Relationship: Publishes a frozen review handoff when a native Goal completes, regardless of who initiated it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error The shared runtime helper is plain ESM exercised by the scaffold tests.
import { goalFinalResponse, goalHeadNow, normalizeGoalView, publishGoalReviewHandoff } from '../../../server/goal-review.mjs';

const home = process.env.CODEFOREST_CONNECTION_DIR || path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'CodeForest', 'connections',
);
const canonicalRoot = (value: string) => { try { return fs.realpathSync.native(value); } catch { return ''; } };

type Binding = { repositoryId: string; root: string; enabled: boolean };
type Start = { head: string | null; branch: string | null; source: string };
type Final = Start | null;
type Goal = { id: string; revision: number; objective: string; phase: string; roundsStarted?: number; maxGoalRounds?: number; createdAt?: number; updatedAt?: number };
type Pending = {
  key: string; sessionId: string; root: string; repositoryId: string; goal: Goal;
  baseline: Start | null; final: Final; attempts: number;
};

function bindings(): Binding[] {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(home, 'repositories.json'), 'utf8'));
    return Array.isArray(rows) ? rows.filter((row: Binding) => row?.enabled && typeof row.repositoryId === 'string' && typeof row.root === 'string') : [];
  } catch { return []; }
}
function bindingForRoot(root: string): Binding | undefined {
  const real = canonicalRoot(root);
  if (!real) return undefined;
  return bindings().find(row => canonicalRoot(row.root) === real);
}
function log(error: unknown): void {
  console.error('CodeForest Goal review', error instanceof Error ? error.message : String(error));
}

/**
 * The native goal/changed event covers local and remote goals alike. A completion is frozen
 * as soon as it happens; the final response is attached after the owning turn goes idle.
 */
export function installGoalReviewPublisher(ctx: any): () => void {
  const sc = ctx.sessionController;
  if (!sc || typeof ctx.on !== 'function') return () => {};
  let closed = false;
  const starts = new Map<string, Start>();
  const pending = new Map<string, Pending>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const idleChecks = new Set<string>();
  const enqueue = (sessionId: string, root: string, repositoryId: string, goal: Goal,
    baseline: Start | null, final: Final): void => {
    const key = goal.id + '@' + goal.revision;
    if (!pending.has(key)) pending.set(key, { key, sessionId, root, repositoryId, goal: { ...goal }, baseline, final, attempts: 0 });
  };

  const directoryOf = (agent: any): string => {
    try { return canonicalRoot(ctx.workingDirectory?.get(agent?.session ?? agent)); } catch { /* fall through */ }
    return canonicalRoot(agent?.session?.header?.cwd || '');
  };
  const readEvents = async (sessionId: string): Promise<any[]> => {
    try {
      const result = await sc.events({ address: { kind: 'session', sessionId }, maxMessages: 120 }, AbortSignal.timeout(20000));
      return Array.isArray(result?.records) ? result.records : [];
    } catch (error) { log(error); return []; }
  };
  const publishSession = async (sessionId: string): Promise<void> => {
    if (closed) return;
    const items = [...pending.values()].filter(item => item.sessionId === sessionId);
    if (!items.length) return;
    for (const item of items) pending.delete(item.key);
    let sessionTitle: string | null = null;
    try {
      const projection = await sc.projections({ sessionId }, AbortSignal.timeout(10000));
      sessionTitle = typeof projection?.values?.title === 'string' ? projection.values.title : null;
    } catch { /* The title is optional evidence. */ }
    const records = await readEvents(sessionId);
    for (const item of items) {
      try {
        publishGoalReviewHandoff({
          root: item.root, repositoryId: item.repositoryId, sessionId,
          sessionTitle, goal: item.goal, response: goalFinalResponse(records, item.goal)?.text ?? null,
          baseline: item.baseline, final: item.final,
        });
      } catch (error) {
        log(error);
        if (!closed && item.attempts < 2) {
          pending.set(item.key, { ...item, attempts: item.attempts + 1 });
          const timer = setTimeout(() => {
            timers.delete(timer);
            void publishSession(sessionId);
          }, 1500);
          timer.unref?.();
          timers.add(timer);
        }
      }
    }
  };
  function hasPending(sessionId: string): boolean {
    return [...pending.values()].some(item => item.sessionId === sessionId);
  }
  function scheduleIdleCheck(sessionId: string): void {
    if (closed || idleChecks.has(sessionId) || !hasPending(sessionId)) return;
    idleChecks.add(sessionId);
    const timer = setTimeout(() => {
      timers.delete(timer);
      idleChecks.delete(sessionId);
      void checkIdle(sessionId);
    }, 1500);
    timer.unref?.();
    timers.add(timer);
  }
  async function checkIdle(sessionId: string): Promise<void> {
    if (closed || !hasPending(sessionId)) return;
    try {
      const state = await sc.state({ sessionId }, AbortSignal.timeout(10000));
      if (state?.running === false) await publishSession(sessionId);
      else if (state?.running !== true) scheduleIdleCheck(sessionId);
    } catch { scheduleIdleCheck(sessionId); }
  }

  const offGoal = ctx.on('goal/changed', (payload: any) => {
    const agent = payload?.agent, change = payload?.change, goal = normalizeGoalView(change?.goal);
    if (!agent?.id || !change || !goal?.id) return;
    const root = directoryOf(agent);
    if (!root) return;
    if (change.operation === 'create') {
      const head = goalHeadNow(root);
      if (head) starts.set(goal.id, { ...head, source: 'working tree at native Goal creation' });
      return;
    }
    if (change.operation !== 'complete' || goal.phase !== 'complete') return;
    const repository = bindingForRoot(root);
    if (!repository) return;
    const final = goalHeadNow(root);
    const baseline = starts.get(goal.id) || null;
    enqueue(agent.id, root, repository.repositoryId, goal, baseline, final);
    void checkIdle(agent.id);
  });
  const offStatus = ctx.on('agent/status', (payload: any) => {
    if (payload?.status === 'idle' && payload?.agent?.id) void publishSession(payload.agent.id);
  });

  // Covers an already-completed Goal after a reload or a missed live event. It never reopens or edits the Goal.
  const reconcile = async (): Promise<void> => {
    try {
      const listed = await sc.list({}, AbortSignal.timeout(20000));
      const items = Array.isArray(listed?.items) ? listed.items : [];
      for (const item of items) {
        if (closed) return;
        const goal = normalizeGoalView(item?.projections?.values?.goal) as Goal | null;
        if (goal?.phase !== 'complete' || !goal.id || !item.cwd) continue;
        const root = canonicalRoot(item.cwd);
        const repository = bindingForRoot(root);
        if (!repository) continue;
        enqueue(item.sessionId, root, repository.repositoryId, goal, starts.get(goal.id) || null, null);
        if (item.running === false) await publishSession(item.sessionId);
        else void checkIdle(item.sessionId);
      }
    } catch (error) { log(error); }
  };
  void reconcile();

  return () => {
    closed = true;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    idleChecks.clear();
    pending.clear();
    if (typeof offGoal === 'function') offGoal();
    if (typeof offStatus === 'function') offStatus();
  };
}
