// @vitest-environment jsdom
// Entity: Repository Selection
// Relationship: Verifies session context, last-opened preference and fallback precedence for CodeForest startup.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  apiGet: vi.fn(),
  bindWorkspace: vi.fn(),
  workspaceRoot: vi.fn(),
  workspaceHost: vi.fn(),
}));

import { apiGet, bindWorkspace, workspaceRoot, type RepoInfo } from './api';
import { LAST_REPOSITORY_KEY, readLastRepository, rememberRepository, resolveStartupRepository } from './repositoryStartup';

const get = vi.mocked(apiGet);
const bind = vi.mocked(bindWorkspace);
const root = vi.mocked(workspaceRoot);

function repo(path: string): RepoInfo {
  return { root: path, name: path.split('/').at(-1) || path, source: 'explicit' };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('CodeForest startup repository', () => {
  it('uses a Git worktree resolved from the session directory before the saved preference', async () => {
    root.mockReturnValue('C:/work/session-repo');
    get.mockResolvedValue(repo('C:/work/session-repo'));
    localStorage.setItem(LAST_REPOSITORY_KEY, 'C:/work/older-repo');

    await expect(resolveStartupRepository()).resolves.toMatchObject({ root: 'C:/work/session-repo' });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/api/codeforest/repo');
  });

  it('falls back to the last opened repository when the session directory is not a Git worktree', async () => {
    root.mockReturnValue('C:/work/default-workspace');
    localStorage.setItem(LAST_REPOSITORY_KEY, 'C:/work/example-repo');
    get.mockRejectedValueOnce(new Error('repository_not_found')).mockResolvedValueOnce(repo('C:/work/example-repo'));

    await expect(resolveStartupRepository()).resolves.toMatchObject({ root: 'C:/work/example-repo' });
    expect(get).toHaveBeenNthCalledWith(2, '/api/codeforest/repo?repo=' + encodeURIComponent('C:/work/example-repo'));
  });

  it('discards a stale saved path and reaches the configured fallback with no repository context', async () => {
    root.mockReturnValue('');
    localStorage.setItem(LAST_REPOSITORY_KEY, 'C:/missing/repo');
    get.mockRejectedValueOnce(new Error('repository_not_found')).mockResolvedValueOnce(repo('C:/fallback/example'));

    await expect(resolveStartupRepository()).resolves.toMatchObject({ root: 'C:/fallback/example' });
    expect(bind).toHaveBeenCalledWith('');
    expect(get).toHaveBeenLastCalledWith('/api/codeforest/repo');
  });

  it('reads and remembers only a non-empty repository path', () => {
    rememberRepository('');
    expect(readLastRepository()).toBe('');
    rememberRepository('C:/work/example-repo');
    expect(readLastRepository()).toBe('C:/work/example-repo');
  });
});
