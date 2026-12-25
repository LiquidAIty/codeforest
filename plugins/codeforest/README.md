# CodeForest Codex plugin

This is the Codex adapter for the single CodeForest application in `graph-ui/`. It uses the shared local server, graph engine, Inspector, Git review, and verification contract as the standalone window and DeepSeek Harness surface. Codex loads the plugin's stdio bridge (`scripts/mcp.mjs`), which targets the local HTTP MCP endpoint; the shared service can be started by `npm start` or on demand through that bridge.

## Requirements

- Node.js 22.13 or newer
- Git
- the installed `codebase-memory-mcp` executable (tested with 0.11.0)

## Install

From the repository root:

```powershell
cd C:\Projects\CodeForest\graph-ui
npm ci --ignore-scripts
npm run build
npm start
```

Then, from the repository root:

```powershell
cd C:\Projects\CodeForest
codex plugin marketplace add .
codex plugin add codeforest@codeforest-local
```

Start a new Codex session. It gets the `codeforest` MCP tools and the two CodeForest skills. Open the printed URL in Codex Preview or a browser for the graph workspace. For ordinary Codex sessions, the plugin's `PreToolUse`/`PostToolUse` hooks report shell commands and `apply_patch` file paths to the local Activity view. They report no reasoning summaries or command output. Codex may ask you to trust the updated hooks once; restart the session after installing or updating the plugin.

The MCP endpoint is `http://127.0.0.1:5288/api/codeforest/mcp`. Do not also configure a separate manual HTTP MCP server named `codeforest`; one transport should own that name.

## DeepSeek Harness

The existing embedded adapter is in `graph-ui/integrations/dsh`; the DSH MCP registration is in `graph-ui/integrations/dsh-mcp`. Both are linked into the DeepSeek profile and use the same service and canonical `/api/codeforest` API. The old `/api/deepgraph` prefix remains only as a temporary compatibility alias for already-loaded surfaces.

## Agent workflow

Use the `codeforest` skill for the proposal, approval, implementation, and review loop. Use the `codegraphing` skill when editing a repository that documents Entities and Relationships. The agent itself owns implementation and verification; CodeForest provides the graph, scope, source, Git, and evidence surfaces.

Never publish ports 5288 or 5292. Local CodeForest data can contain prompts, source excerpts, Git baselines, and test output. Keep the repository-local `.codeforest` directory and the per-user connection directory private.
