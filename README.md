# CodeForest

CodeForest is a local, graph-backed coding workspace. It shows a Git worktree as a map, lets you inspect files and their connections, edit source in place, compare proposed work with Git, and review the evidence from test runs.

It is one application with two host adapters:

- **DeepSeek Harness** uses the embedded React surface in `graph-ui/integrations/dsh`.
- **Codex** uses the same standalone workspace in Codex Preview or a browser, plus the same local MCP surface. The thin Codex adapter is in `plugins/codeforest`.

The graph, editor, Git review, verification, and MCP contract are shared. Host-specific session history, goals, activity, and approvals stay with the host.

## Live activity and saves

The **Activity** tab displays the progress and tool activity supplied by the working coder in a translucent glass-film surface. Markdown and code fences are rendered automatically, with syntax coloring for fenced code and JSON-like blocks; inline commands and identifiers keep a highlighted chip. DeepSeek Harness supplies its visible trajectory. For Codex sessions that load this plugin, the `PreToolUse`/`PostToolUse` hooks report shell commands and `apply_patch` file paths. Those hooks report no reasoning summaries or command output. Codex may ask you to trust the plugin hooks once after install or update; restart the session to load them.

Codex owns its own conversation. CodeForest never spawns a Codex App Server, resumes a Desktop thread, or takes over its writer lock. Codex activity from plugin hooks is kept in memory and shown in the local Inspector; durable coding receipts and frozen review handoffs belong to DeepSeek tasks.

An adapter can associate a tool event with exact worktree file paths. Those paths light existing graph nodes, and **Follow agent** can center the view on the current visible file. Shell operations without structured file actions have no reliable node target. A saved file has a separate path to the graph. The filesystem watcher delivers verified inventory changes to the view and the existing Python rail derives source facts in the background. Codebase Memory remains responsible for indexed symbols and relationships.

Other coders can use the portable MCP manifest if their host supports MCP. Automatic Activity and camera following also require a host adapter that supplies its own public events. MCP registration alone provides the repository tools.

CodeForest keeps one coder session per repository. A new coder calls the repository MCP tool `start_codeforest_session` first to drop all CodeForest session data for that repository — requests, verification receipts, review handoffs, recorded test evidence and activity — then scopes its plan with `focus_files` action propose. The human can do the same in Settings → Reset CodeForest. The code graph and repository files are untouched, and other repositories keep their data.

## Goal and PromptSpec

The host's native Goal is the single authoritative specification. A looping Goal carries its complete right-sized PromptSpec in the native Goal objective: objective, scope, requirements, tests, acceptance criteria and stop conditions. Simple questions and one-shot tasks do not create a Goal. CodeForest reads the existing native Goal/TODO projection and shows it in the Goal tab; it does not maintain a second specification file or Goal store. MCP callers read `connected_coder.coders[].goal`; `coder_goal` creates or revises that native Goal through the authorized connection, and `coder_message` executes it. `recent_requests` lists the thread's receipts and `work_status` returns the completed `finalResponse`.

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

Start a new Codex session and open the printed URL in Codex Preview. The Codex plugin loads its stdio bridge (`scripts/mcp.mjs`), which targets the same local HTTP endpoint and can launch the shared service if it is not running.

Codex is not remotely controlled. It participates in the shared workflow by pulling a review from CodeForest. Whenever a native DeepSeek Goal completes, whether initiated locally or remotely, CodeForest freezes a review handoff containing the actual Goal revision and PromptSpec, starting and final Git revisions, final response, recorded test evidence and any explicitly missing evidence. In a Codex session opened in that repository, ask:

```text
Use CodeForest MCP. Pick up the latest completed Goal review for this repository.
```

Codex calls the read-only `review_assignment` tool, reviews, then publishes actionable findings with the harness-independent `publish_review_findings` operation against the same assignment. The authenticated connector returns those findings in `reviewAssignment.findings` for ChatGPT. No conversation picker, trust toggle or App Server process is part of the normal workflow.

When Review is opened for a completed native Goal, its existing Changes and Tests views automatically use the frozen handoff: the baseline selector adopts the handoff's starting commit, Git lists changed files from it, and the Tests view shows the recorded revision, summary, files and cases. Choosing another baseline manually remains supported.

Without the plugin, Codex can connect directly to the HTTP MCP endpoint:

```toml
[mcp_servers.codeforest]
url = "http://127.0.0.1:5288/api/codeforest/mcp"
enabled = true
```

Use one registration. When moving from a manual global registration to the plugin, remove the manual entry with `codex mcp remove codeforest` after confirming the installed plugin is enabled. Start a new session to load the plugin registration.

## Use with DeepSeek Harness

The DeepSeek adapter is provided by:

- `graph-ui/integrations/dsh` — the embedded React surface (`@codeforest/react-surface`)
- `graph-ui/integrations/dsh-mcp` — the MCP registration (`@codeforest/dsh-mcp`)

The host profile links those directories to the CodeForest workspace. Both adapters point at the same server and endpoints as Codex. The DSH adapter keeps a legacy `deepgraph` MCP registration for already-installed skills while publishing the new `codeforest` registration.

The DSH adapter also exposes an authenticated loopback bridge to DSH's native `sessionController`. While a CodeForest surface is open in a DeepSeek session, it publishes an expiring local presence signal for the session and its verified repository. Discovery targets only that exact open session; it never reads a stored session ID, creates a background session, or selects among same-repository sessions when more than one CodeForest surface is open. Sessions without an open CodeForest surface remain `candidates`, not connected coders. The Settings **Connections** section shows the active session title and review handoff; switching sessions in DSH changes the target. The provider uses the bridge to send approved `submit_prompt` tasks and read real session Activity and the completed reply through `work_status` and `recent_requests`. Read-only message mode is rejected for DeepSeek. DSH owns sessions, Goals and the native queue; CodeForest keeps its per-worktree receipt store and does not copy DSH transcripts or create a second Goal database. Receipts stay pinned to their original session ID after a switch. The native `goal/changed` event publishes a frozen handoff for every completed Goal, whether it was started locally or remotely, and startup reconciliation covers an already-completed Goal. `connected_coder` returns the DeepSeek session in `coders`, including repository, session, title, model, permissions, native Goal capability and TODOs, task status, public Activity, completed response, and the latest `reviewAssignment` with its missing-evidence list and published review findings.

The reusable DeepSeek PromptSpec skill is `.agents/skills/promptspec/SKILL.md`. It covers reading a Goal's PromptSpec, authoring a right-sized one from the human's request and CodeForest selection, and placing the full text in the native Goal for execution. It leaves the native DSH Goal loop in charge and never writes a separate specification file.

## Development checks

```powershell
cd C:\Projects\CodeForest\graph-ui
npm run check
npm run test:unit
node --test tests/scaffold/codex-activity.test.mjs tests/scaffold/comparison.test.mjs tests/scaffold/connected-coder.test.mjs tests/scaffold/deepseek-binding.test.mjs tests/scaffold/dsh-workspace-origin.test.mjs tests/scaffold/entity-discovery.test.mjs tests/scaffold/graph-rail.test.mjs tests/scaffold/graph-store.test.mjs tests/scaffold/repo-watch.test.mjs tests/scaffold/repository-editor.test.mjs tests/scaffold/review-assignment.test.mjs tests/scaffold/review-handoffs.test.mjs tests/scaffold/review-policy.test.mjs
```

`npm run build` runs the TypeScript check and the production Vite build. Generated `dist/`, `node_modules/`, `.vite/`, and the built DSH surface are intentionally ignored by Git.

## Repository map

- `graph-ui/src/` — one React application; the CodeForest surface and graph engine live here.
- `graph-ui/server/` — loopback HTTP API, MCP transport, repository binding, files, Git, test runner, and optional shared-connection provider.
- `graph-ui/integrations/dsh/` — DeepSeek React surface adapter and its authenticated DSH session bridge.
- `graph-ui/integrations/dsh-mcp/` — DeepSeek MCP registration.
- `graph-ui/tests/` — retained focused tests for repository, review, editor, and host boundaries.
- `graph-ui/tools/` — build/licensing and portable Windows packaging tools.
- `plugins/codeforest/` — Codex plugin: MCP manifest, skills, and lifecycle hooks.
- `docs/` — CodeForest documentation and the imported CodeGraph authoring chapters.
- `THIRD_PARTY.md` and `LICENSE` — upstream package and Codebase Memory attribution.

## Known limits

- CodeForest's semantic candidate retrieval is not wired to CBM's semantic query yet; current CodeForest search remains structural/textual.
- The standalone React surface is shared with DeepSeek. Codex has the companion window and MCP tools, not a native sidebar slot. Custom in-conversation UI would use MCP Apps, which the installed Codex CLI currently exposes as an under-development feature.
- The loopback MCP catalog distinguishes read-only queries, investigation events and operations that can replace a proposal or execute tests. The host controls when to prompt. DeepSeek requires an approved task; Codex participates by pulling `review_assignment` and reviewing in its own conversation.
- The CodeForest application is ready for development from this checkout; public redistribution still requires the owner's final license review.
