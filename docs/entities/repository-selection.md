# Repository Selection

Bind graph, file and test operations to the chosen local folder.

## How it works

Under Settings, open Repository, enter an existing folder and select Choose folder. Inspect the canonical path before opening it. Return to the example whenever you want.

Expand Repository in Settings for folder selection and refresh. Advanced Diagnostics contains the full index operation, connection health and file coverage.

## Source

- [active-repo.mjs](../../graph-ui/server/active-repo.mjs) Resolves explicit folders and locates the installed example.
- [SettingsView.tsx](../../graph-ui/src/codeforest/SettingsView.tsx) Resolves a typed folder and offers the installed example.

## Relationships

[Application Startup](application-startup.md) locates the example. [Agent Integration](agent-integration.md) validates each visual operation against a connected worktree.

## Important interfaces

repositoryFor resolves the selected folder's real path without walking up to a Git root. The browser remembers deliberately opened folders. A switch resets the current graph and preserves appearance preferences. Opening and selecting read the persisted CodeForest graph. CBM is used for agent code-intelligence searches and contextual enrichment; creating or refreshing its index is explicit.

## Verification

Try a nested folder and a nonexistent folder. The invalid one should leave the current repository unchanged.
