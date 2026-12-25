# Repository Selection

Bind every graph, file and test operation to the chosen Git checkout.

## How it works

Under Settings, open Repository, enter a folder and select Choose folder. Inspect the resolved root and branch before opening it. Return to the example whenever you want.

Expand Repository in Settings for folder selection and refresh. Advanced Diagnostics contains the full index operation, connection health and file coverage.

## Source

- [active-repo.mjs](../../graph-ui/server/active-repo.mjs) Resolves explicit worktrees and locates the installed CodeForest example without reading any conversation.
- [SettingsView.tsx](../../graph-ui/src/codeforest/SettingsView.tsx) Resolves a typed folder to its Git worktree, previews the root and offers the installed example.

## Relationships

[Application Startup](application-startup.md) locates the example. [Agent Integration](agent-integration.md) validates each visual operation against a connected worktree.

## Important interfaces

repositoryFor walks up to the Git root. The browser remembers deliberately opened worktrees. A switch resets the current graph and preserves appearance preferences.

## Verification

Try a nested folder and a nonexistent folder. The invalid one should leave the current repository unchanged.
