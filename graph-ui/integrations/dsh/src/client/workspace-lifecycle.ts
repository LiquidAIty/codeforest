// Entity: Agent Integration
// Relationship: Notifies the Harness restore control when the workspace expands or collapses.
// Re-render the shell-level restore affordance when the native rightbar changes expansion.
let revision = 0;
const listeners = new Set<() => void>();

export function notifyCodeForestWorkspace(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

export function subscribeCodeForestWorkspace(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getCodeForestWorkspaceRevision(): number {
  return revision;
}
