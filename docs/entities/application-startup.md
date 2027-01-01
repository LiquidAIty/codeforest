# Application Startup

Open one local application for the two coding hosts.

## How it works

The launcher checks the loopback health endpoint. Opening a repository reads the persisted CodeForest graph without waiting for CBM. Refresh is explicit; reindex repository and CBM enrichment remain explicit operations.

## Source

- [active-repo.mjs](../../graph-ui/server/active-repo.mjs) Resolves an existing local folder to a Git root and chooses the initial host workspace.
- [build-info.mjs](../../graph-ui/server/build-info.mjs) Compares the canonical application source digest with the linked Harness build.
- [launch.mjs](../../graph-ui/server/launch.mjs) Reuses the local CodeForest service or starts it for the selected checkout.
- [index.ts](../../graph-ui/integrations/dsh/src/index.ts) Starts the loopback CodeForest service when the Harness loads the integration.
- [main.tsx](../../graph-ui/src/main.tsx) Mounts the repository graph and its Inspector at the browser entry point.

## Relationships

[Repository Selection](repository-selection.md) chooses the worktree. [Application Shell](application-shell.md) renders the workspace.

## Important interfaces

The browser entry mounts CodeForestApp. buildInfo compares the source and installed native bundle. The native host starts the same loopback service.

## Verification

Open the example twice and compare the port and index timestamp. A large repository may display its files before native dependencies finish.
