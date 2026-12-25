// Entity: Agent Integration
// Relationship: Serves authenticated DSH session discovery, state, event reads and prompt admission to the local CodeForest provider.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const SYMBOL = Symbol.for('codeforest.dsh-session-bridge');
const home = process.env.CODEFOREST_CONNECTION_DIR || path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'CodeForest', 'connections',
);
const stateFile = path.join(home, 'dsh-bridge.json');

function reply(res: http.ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64000) throw new Error('payload_too_large');
  }
  const parsed = raw ? JSON.parse(raw) : {};
  return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
}

function sessionIdOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) throw new Error('invalid_session');
  return value;
}

export function installDshBridge(ctx: any): void {
  const sc = ctx.get?.('sessionController') ?? ctx.sessionController;
  if (!sc) throw new Error('DSH session controller is unavailable.');

  const prior = (globalThis as any)[SYMBOL];
  if (prior?.close) prior.close();

  const token = randomBytes(32).toString('hex');
  const signal = (ms: number) => AbortSignal.timeout(ms);
  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.origin || !['GET', 'POST'].includes(req.method || '') ||
          req.headers.authorization !== 'Bearer ' + token) {
        reply(res, 401, { error: 'unauthorized' });
        return;
      }
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/health') {
        reply(res, 200, { ok: true, service: 'codeforest-dsh-session-bridge', version: 1 });
        return;
      }
      if (url.pathname === '/sessions' && req.method === 'GET') {
        reply(res, 200, await sc.list({}, signal(20000)));
        return;
      }
      if (url.pathname === '/create' && req.method === 'POST') {
        const input = await body(req);
        if (typeof input.cwd !== 'string' || !input.cwd) throw new Error('invalid_cwd');
        reply(res, 200, await sc.create({ cwd: input.cwd }, signal(30000)));
        return;
      }
      if (url.pathname === '/goal' && req.method === 'POST') {
        const input = await body(req);
        const sessionId = sessionIdOf(input.sessionId);
        if (typeof input.objective !== 'string' || !input.objective.trim() || input.objective.length > 50000) {
          throw new Error('invalid_objective');
        }
        if (input.maxGoalRounds !== undefined &&
            (!Number.isSafeInteger(input.maxGoalRounds) || Number(input.maxGoalRounds) < 1)) {
          throw new Error('invalid_max_goal_rounds');
        }
        const resolved = await sc.resolveAgent(sessionId);
        if (resolved?.error) {
          reply(res, 200, { ok: false, error: resolved.error.code || 'session_unavailable' });
          return;
        }
        const goals = ctx.get?.('goals') ?? ctx.goals;
        if (!goals) {
          reply(res, 200, { ok: false, error: 'goal_service_unavailable' });
          return;
        }
        const current = goals.get(resolved.agent);
        const expectedGoalId = typeof input.expectedGoalId === 'string' ? input.expectedGoalId : null;
        const expectedRevision = Number.isSafeInteger(input.expectedRevision) ? Number(input.expectedRevision) : null;
        if (!current) {
          if (expectedGoalId || expectedRevision !== null) {
            reply(res, 200, { ok: false, error: 'goal_not_found' });
            return;
          }
          const view = goals.create(resolved.agent, {
            objective: input.objective.trim(),
            ...(input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }),
          });
          reply(res, 200, { ok: true, action: 'created', goal: view });
          return;
        }
        if (expectedGoalId && expectedRevision !== null) {
          if (current.id !== expectedGoalId || current.revision !== expectedRevision) {
            reply(res, 200, { ok: false, error: 'goal_conflict', goal: current });
            return;
          }
          const view = goals.edit(resolved.agent, { id: expectedGoalId, revision: expectedRevision }, {
            objective: input.objective.trim(),
            ...(input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }),
          });
          reply(res, 200, { ok: true, action: 'edited', goal: view });
          return;
        }
        if (current.phase === 'complete') {
          const view = goals.create(resolved.agent, {
            objective: input.objective.trim(),
            ...(input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }),
          });
          reply(res, 200, { ok: true, action: 'created', goal: view });
          return;
        }
        reply(res, 200, { ok: false, error: 'goal_revision_required', goal: current });
        return;
      }
      if (url.pathname === '/state' && req.method === 'GET') {
        const sessionId = sessionIdOf(url.searchParams.get('sessionId'));
        reply(res, 200, await sc.state({ sessionId }, signal(20000)));
        return;
      }
      if (url.pathname === '/projections' && req.method === 'GET') {
        const sessionId = sessionIdOf(url.searchParams.get('sessionId'));
        reply(res, 200, await sc.projections({ sessionId }, signal(20000)));
        return;
      }
      if (url.pathname === '/events' && req.method === 'GET') {
        const sessionId = sessionIdOf(url.searchParams.get('sessionId'));
        const maxMessages = Math.max(1, Math.min(120, Number(url.searchParams.get('maxMessages')) || 60));
        reply(res, 200, await sc.events({
          address: { kind: 'session', sessionId }, maxMessages,
        }, signal(20000)));
        return;
      }
      if (url.pathname === '/wait' && req.method === 'GET') {
        const sessionId = sessionIdOf(url.searchParams.get('sessionId'));
        const timeoutMs = Math.max(0, Math.min(25000, Number(url.searchParams.get('timeoutMs')) || 10000));
        const afterSeq = url.searchParams.has('afterSeq') ? Number(url.searchParams.get('afterSeq')) : undefined;
        reply(res, 200, await sc.wait({ sessionId, timeoutMs, ...(Number.isFinite(afterSeq) ? { afterSeq } : {}) },
          signal(timeoutMs + 5000)));
        return;
      }
      if (url.pathname === '/prompt' && req.method === 'POST') {
        const input = await body(req);
        const sessionId = sessionIdOf(input.sessionId);
        if (typeof input.requestId !== 'string' || !input.requestId || input.requestId.length > 200 ||
            typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 16000) {
          throw new Error('invalid_prompt');
        }
        const mode = input.mode === 'steer' ? 'steer' : 'queue';
        reply(res, 200, await sc.prompt({
          requestId: input.requestId, sessionId, mode, content: [{ type: 'text', text: input.prompt }],
        }, signal(30000)));
        return;
      }
      if (url.pathname === '/cancel' && req.method === 'POST') {
        const input = await body(req);
        reply(res, 200, await sc.cancel({ sessionId: sessionIdOf(input.sessionId) }, signal(20000)));
        return;
      }
      reply(res, 404, { error: 'not_found' });
    } catch (error) {
      reply(res, 400, { error: String((error as Error)?.message || error).slice(0, 300) });
    }
  });

  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.writeFileSync(stateFile, JSON.stringify({ version: 1, port, token, pid: process.pid }), { mode: 0o600 });
    console.log('CodeForest DSH session bridge listening on loopback port ' + port + '.');
  });
  server.on('error', error => console.error('CodeForest DSH session bridge', error.message));

  const close = () => {
    try {
      const current = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (current.token === token) fs.rmSync(stateFile, { force: true });
    } catch { /* the bridge file is optional after shutdown */ }
    server.close();
    if ((globalThis as any)[SYMBOL]?.token === token) delete (globalThis as any)[SYMBOL];
  };
  (globalThis as any)[SYMBOL] = { token, close };
  ctx.effect(() => close, 'codeforest: DSH session bridge');
}
