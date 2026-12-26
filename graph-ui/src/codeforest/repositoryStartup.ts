// Entity: Repository Selection
// Relationship: Resolves a session worktree, then the last opened repository, before the configured fallback.
import { apiGet, bindWorkspace, workspaceRoot, workspaceHost, type RepoInfo } from './api';

export const LAST_REPOSITORY_KEY = 'codeforest.lastRepository';

export function readLastRepository(): string {
  try { return localStorage.getItem(LAST_REPOSITORY_KEY) || ''; } catch { return ''; }
}

export function rememberRepository(root: string): void {
  if (!root || workspaceHost()) return;
  try { localStorage.setItem(LAST_REPOSITORY_KEY, root); } catch { /* optional local preference */ }
}

/**
 * A Harness session directory wins when it resolves to a Git worktree. A non-Git
 * workspace directory falls back to the repository the user last opened, never
 * straight to CodeForest's installed example.
 */
export async function resolveStartupRepository(): Promise<RepoInfo> {
  if(workspaceHost())return apiGet<RepoInfo>('/api/codeforest/repo');
  let currentError: unknown;
  if (workspaceRoot()) {
    try { return await apiGet<RepoInfo>('/api/codeforest/repo'); } catch (error) { currentError = error; }
  }
  const saved = readLastRepository();
  if (saved) {
    try { return await apiGet<RepoInfo>('/api/codeforest/repo?repo=' + encodeURIComponent(saved)); } catch { /* stale preference */ }
  }
  bindWorkspace('');
  try { return await apiGet<RepoInfo>('/api/codeforest/repo'); } catch (error) { throw currentError ?? error; }
}
