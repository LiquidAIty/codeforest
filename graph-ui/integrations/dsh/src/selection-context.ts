// Entity: Agent Integration
// Relationship: Supplies the human-selected CodeForest graph object as read-only context to the next human-directed Harness model step.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const DEFAULT_BASE = 'http://127.0.0.1:5288';

type SelectionTarget = {
  kind: string; id: string; name?: string; file?: string | null; entities?: string[];
  label?: string; predicate?: string; source?: string; target?: string;
};
type SelectionView = {
  view: string; plan?: { files?: string[]; tests?: string[]; entities?: string[] };
  files?: string[]; tests?: string[]; entities?: string[]; activeFile?: string;
  selectionTarget?: SelectionTarget | null;
};
type Message = { role?: string; source?: { kind?: string }; content?: unknown };

function text(content: unknown): string {
  return Array.isArray(content) ? content.filter(part => part?.type === 'text').map(part => String(part.text || '')).join('\n') : '';
}
function gitRoot(cwd: string | undefined): string {
  if (typeof cwd !== 'string' || !cwd) return '';
  let cursor = path.resolve(cwd);
  for (let depth = 0; depth < 40; depth++) {
    try { if (fs.statSync(path.join(cursor, '.git'))) return cursor.replaceAll('\\', '/'); } catch { /* walk up */ }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return '';
}
function list(label: string, values: string[] | undefined, limit = 40): string {
  if (!values?.length) return '';
  const shown = values.slice(0, limit);
  return `${label}: ${shown.join(', ')}${values.length > limit ? ` (+${values.length - limit} more)` : ''}`;
}
function selectionState(view: SelectionView): string {
  return JSON.stringify({ view: view.view, target: view.selectionTarget || null, activeFile: view.activeFile || null,
    files: view.files || [], tests: view.tests || [], entities: view.entities || [],
    plan: view.plan ? { files: view.plan.files || [], tests: view.plan.tests || [], entities: view.plan.entities || [] } : null });
}
function describe(view: SelectionView): string {
  const target = view.selectionTarget;
  const lines = ['CodeForest graph context from the human. This is proposed focus and context, not approval to edit or permission to expand scope.'];
  lines.push(`View: ${view.view}`);
  if (target?.kind === 'relationship') {
    lines.push(`Selected relationship: ${target.source || target.id} → ${target.label || target.predicate || 'related to'} → ${target.target || ''}`.trim());
  } else if (target) {
    lines.push(`Selected ${target.kind}: ${target.name || target.id}${target.file ? ` (${target.file})` : ''}`);
    if (target.entities?.length) lines.push(list('Entities', target.entities));
  } else {
    lines.push('No specific graph node is selected.');
  }
  if (view.activeFile) lines.push(`Active file: ${view.activeFile}`);
  for (const [label, values] of [['Checked files', view.files], ['Checked tests', view.tests], ['Selected Entities', view.entities],
    ['Proposed files', view.plan?.files], ['Proposed tests', view.plan?.tests], ['Proposed Entities', view.plan?.entities]] as const) {
    const value = list(label, values);
    if (value) lines.push(value);
  }
  lines.push('Use the CodeForest MCP tools get_selection, read_source, get_entity or get_file_context for the current object and its relationships. A selection or checkbox does not authorize writes.');
  return lines.join('\n');
}

export function installSelectionContext(ctx: any): void {
  const workingDirectory = ctx.get?.('workingDirectory') ?? ctx.workingDirectory;
  if (!workingDirectory || typeof ctx.on !== 'function') return;
  const base = (process.env.CODEFOREST_WORKSPACE_URL || DEFAULT_BASE).replace(/\/$/, '');
  const delivered = new WeakMap<object, string>();

  async function readSelection(root: string, signal?: AbortSignal): Promise<SelectionView[]> {
    const timeout = AbortSignal.timeout(2500);
    const response = await fetch(base + '/api/codeforest/mcp', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_selection', arguments: { repo: root } } }),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (!response.ok) return [];
    const payload = await response.json() as any;
    if (payload.result?.isError) return [];
    const value = JSON.parse(payload.result?.content?.[0]?.text || '{"views":[]}');
    return Array.isArray(value.views) ? value.views : [];
  }

  ctx.on('agent/pre-step', async (payload: any, next: () => Promise<any>) => {
    const decision = await next();
    if (decision?.kind !== 'enter' || !payload?.agent) return decision;
    const agent = payload.agent;
    if (agent.session?.header?.origin === 'subagent') return decision;
    const human = (payload.messages || []).some((message: Message) =>
      message?.role === 'user' && message.source?.kind === 'user' && text(message.content).trim());
    if (!human) return decision;
    const root = gitRoot(workingDirectory.get(agent.session) || agent.session?.header?.cwd);
    if (!root) return decision;
    try {
      const views = await readSelection(root, payload.signal);
      const usable = views.filter(view => view.selectionTarget || view.activeFile || view.files?.length || view.tests?.length ||
        view.entities?.length || view.plan?.files?.length || view.plan?.tests?.length || view.plan?.entities?.length);
      if (!usable.length) return decision;
      const state = usable.map(selectionState).join('|');
      if (delivered.get(agent) === state) return decision;
      delivered.set(agent, state);
      const context = usable.map(describe).join('\n\n');
      return { ...decision, messages: [...decision.messages, {
        id: randomUUID(), role: 'user', source: { kind: 'codeforest-selection' },
        content: [{ type: 'text', text: context }],
      }] };
    } catch (error) {
      console.error('CodeForest selection context', error instanceof Error ? error.message : error);
      return decision;
    }
  });
}
