# CodeForest

CodeForest is a local, graph-backed coding workspace. It shows a Git worktree as a map, lets you inspect files and their connections, edit source in place, compare proposed work with Git, and review the evidence from test runs.

It is one application with two host adapters:

- **DeepSeek Harness** uses the embedded React surface in `graph-ui/integrations/dsh`.
- **Codex** uses the same standalone workspace in Codex Preview or a browser, plus the same local MCP surface. The thin Codex adapter is in `plugins/codeforest`.

The graph, editor, Git review, verification, and MCP contract are shared. Host-specific session history, goals, activity, and approvals stay with the host.

## Requirements

- Git
- Node.js 22.13 or newer (`node:sqlite` is required by the local server)
- The installed `codebase-memory-mcp` executable on `PATH` (tested with 0.11.0)

Codebase Memory is an external dependency, like Git or Node.js. It is not included in this repository and its source is not modified here. CodeForest uses its supported CLI/MCP surfaces and reads an existing index for the selected worktree.

## Install and run

```powershell
cd C:\Projects\CodeForest\graph-ui
npm ci --ignore-scripts
npm run build
npm start
```

Open:

```text
http://127.0.0.1:5288/?repo=C%3A%2FProjects%2FCodeForest
```

The server listens only on `127.0.0.1:5288`. It exposes the workspace MCP at:

```text
http://127.0.0.1:5288/api/codeforest/mcp
```

The former `/api/deepgraph` prefix remains a narrow compatibility alias for already-loaded DeepSeek surfaces; new clients must use `/api/codeforest`.

## Use with Codex

From the repository root:

```powershell
codex plugin marketplace add C:\Projects\CodeForest
codex plugin add codeforest@codeforest-local
```

Start a new Codex session and ask Codex to use the `codeforest` MCP tools. Open the URL printed by `npm start` in Codex Preview or a browser for the visual workspace. The plugin's stdio adapter launches the same local CodeForest service if it is not already running.

Without the plugin, Codex can connect directly to the HTTP MCP endpoint:

```toml
[mcp_servers.codeforest]
url = "http://127.0.0.1:5288/api/codeforest/mcp"
enabled = true
```

Do not use both the plugin stdio server and a manual HTTP server under the same name at once.

## Use with DeepSeek Harness

The DeepSeek adapter is provided by:

- `graph-ui/integrations/dsh` — the embedded React surface (`@codeforest/react-surface`)
- `graph-ui/integrations/dsh-mcp` — the MCP registration (`@codeforest/dsh-mcp`)

The host profile links those directories to the CodeForest workspace. Both adapters point at the same server and endpoints as Codex. The DSH adapter keeps a legacy `deepgraph` MCP registration for already-installed skills while publishing the new `codeforest` registration.

## Development checks

```powershell
cd C:\Projects\CodeForest\graph-ui
npm run check
npm run test:unit
node --test tests/scaffold/codex-policy.test.mjs tests/scaffold/comparison.test.mjs tests/scaffold/connected-coder.test.mjs tests/scaffold/dsh-workspace-origin.test.mjs tests/scaffold/entity-discovery.test.mjs tests/scaffold/graph-rail.test.mjs tests/scaffold/graph-store.test.mjs tests/scaffold/repo-watch.test.mjs tests/scaffold/repository-editor.test.mjs tests/scaffold/review-policy.test.mjs
```

`npm run build` runs the TypeScript check and the production Vite build. Generated `dist/`, `node_modules/`, `.vite/`, and the built DSH surface are intentionally ignored by Git.

## Repository map

- `graph-ui/src/` — one React application; the CodeForest surface and graph engine live here.
- `graph-ui/server/` — loopback HTTP API, MCP transport, repository binding, files, Git, test runner, and optional shared-connection provider.
- `graph-ui/integrations/dsh/` — DeepSeek React surface adapter.
- `graph-ui/integrations/dsh-mcp/` — DeepSeek MCP registration.
- `graph-ui/tests/` — retained focused tests for repository, review, editor, and host boundaries.
- `graph-ui/tools/` — build/licensing and portable Windows packaging tools.
- `plugins/codeforest/` — Codex plugin: MCP stdio bridge, skills, and lifecycle hook.
- `docs/` — CodeForest documentation and the imported CodeGraph authoring chapters.
- `THIRD_PARTY.md` and `LICENSE` — upstream package and Codebase Memory attribution.

## Known limits

- CodeForest's semantic candidate retrieval is not wired to CBM's semantic query yet; current CodeForest search remains structural/textual.
- The standalone React surface is shared with DeepSeek. Codex has the companion window and MCP tools, not a native sidebar slot. Custom in-conversation UI would use MCP Apps, which the installed Codex CLI currently exposes as an under-development feature.
- Codex read-only MCP annotations and duplicate user-level MCP/server configuration still need completion and are the first handoff items for Codex.
- The CodeForest application is ready for development from this checkout; public redistribution still requires the owner's final license review.
