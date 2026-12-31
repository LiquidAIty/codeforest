# Agent Integration

Let a coding agent show its investigation in an open graph.

## How it works

The agent passes the exact repository root. It can check relevant paths, focus a file and show a range. Follow agent can be paused during manual exploration. The coding conversation remains outside the graph.

An open CodeForest view also streams working-tree file events from a read-only watcher. Relevant source, documentation and config changes are coalesced and refresh the file and Entity inventory immediately, without triggering CodeGraph on every save. CodeGraph-derived symbols and dependencies are marked pending until a semantic refresh runs; the existing Git poll remains the reconciliation fallback.

Use focus_files with propose to show the targets. Wait for approval in chat. After approval, arm the selected tests once and call finish at the end of the coding turn. Finish runs those tests before opening Diff. Use review for a comparison only. Manual navigation pauses automatic framing. An optional Codex Stop hook can finish an unused arm when one view is open. An arm expires after one hour or when the view disconnects. Reopening a view starts without a proposal.

When DeepSeek Harness supplies its existing native Goal and TODO session projections, CodeForest shows them read-only as PLAN, GOAL and REVIEW views of the same work. The plan is the Goal: its opening proposal becomes the Goal’s objective and initial scope, is retained before the Goal exists, carried into that Goal and never overwritten by later checks. The native Goal system remains the sole lifecycle authority; CodeForest does not create, pause, resume, complete or stop it. The generic CodeForest MCP workflow is unchanged when those optional projections are absent.

The Inspector's **CLI** tab, labelled Activity, mirrors the current Harness session's real tool trajectory in a layered glass-film surface. It reads `useTrajectory` from the native slot, keeps completed tool results and currently running calls, and shows the real command text plus stdout/stderr. Visible progress preserves its text and renders Markdown, automatically colors fenced code, inline code and JSON-like blocks with the shared Monaco palette, and never creates a shell or synthesizes a command. Selecting a code node opens a clean read-only source view, and selecting an Entity opens its maintained Markdown. The explicit Edit action opens the existing Monaco editor. Switching selections leaves command and rail history in the parent Inspector state.

The save-triggered **Graph rail** adds its examined files to the graph working set and persists hashes, membership counts, verified imports, exports, tests, CodeGraph index state, and SQLite results. The graph HUD keeps counts only: a CodeGraph button opens its actual index counts. Graph edits come from saved files and CodeGraph evidence, never from terminal prose.

Open Settings, then Connections, to see the live DSH session and the latest completed review handoff. The DeepSeek bridge targets only the session whose CodeForest panel is open. When a native Goal completes, whether started locally or remotely, CodeForest freezes its actual revision, starting and final Git revisions, final response, recorded test evidence and any explicitly missing evidence for Codex. Codex reviews in its own conversation with read-only `review_assignment`, then publishes actionable findings with harness-independent `publish_review_findings`. The authenticated connector returns them to ChatGPT in `reviewAssignment.findings`. In the existing Review tab, a matching frozen Goal automatically supplies the baseline and recorded tests while changed files come from Git; a manual baseline choice is preserved. There is no Codex conversation picker, trust toggle or remote prompt control.

## Source

- [codeforest-api.mjs](../../graph-ui/server/codeforest-api.mjs) Routes worktree-scoped MCP reads, runner requests and visual operations through the shared local service.
- [visual.mjs](../../graph-ui/server/visual.mjs) Validates proposal groups and worktree paths, delivers visual checks and compares current selections with Git.
- [repo-watch.mjs](../../graph-ui/server/repo-watch.mjs) Watches the active worktree, filters irrelevant paths and coalesces file events for immediate graph refresh.
- [index.tsx](../../graph-ui/integrations/dsh/src/client/index.tsx) Registers the native CodeForest tab and its restore control with DeepSeek Harness.
- [surface-root.tsx](../../graph-ui/integrations/dsh/src/client/surface-root.tsx) Mounts the shared React workspace on the native Harness surface and binds the loopback API.
- [CliView.tsx](../../graph-ui/src/codeforest/CliView.tsx) Renders the real CLI trajectory inside its own Inspector tab without editing or rail clutter.
- [trajectory-work.ts](../../graph-ui/integrations/dsh/src/client/trajectory-work.ts) Projects actual completed and running Harness tool calls into the read-only CLI model.
- [NativeGoal.tsx](../../graph-ui/src/codeforest/NativeGoal.tsx) Displays optional native Goal and TODO projections and retains the opening CodeForest selection for that Goal without owning its lifecycle.
- [goalExecution.ts](../../graph-ui/src/codeforest/goalExecution.ts) Builds the bounded handoff prompt from the locked Goal scope and directs the next agent to current Code Based Memory and CodeGraph MCP evidence.
- [selection-context.ts](../../graph-ui/integrations/dsh/src/selection-context.ts) Adds the human-selected CodeForest graph object to the next human-directed Harness model step as read-only context.
- [graph-store.mjs](../../graph-ui/server/graph-store.mjs) Stores the authored Entity/Relationship graph and file synchronization hashes in CodeForest's own SQLite database, separate from the web-agent request database.
- [workspace-lifecycle.ts](../../graph-ui/integrations/dsh/src/client/workspace-lifecycle.ts) Notifies the Harness restore control when the workspace expands or collapses.
- [useSignals.ts](../../graph-ui/src/codeforest/useSignals.ts) Reports the active visual selection and receives the agent's requests via the local event stream.

## Relationships

[Change Review](change-review.md) compares the checked files to Git. [Verification Impact](verification-impact.md) presents the observed results.

## Important interfaces

CodeForest keeps one coder session per repository. A new coder calls the repository MCP tool `start_codeforest_session` (with the repository root) first: it drops that repository's requests, verification receipts, review handoffs, recorded test evidence and activity, then the coder scopes its plan with `focus_files` action propose. The same reset is available to the human in Settings → Reset CodeForest. The code graph and repository files are untouched; other repositories keep their data.

Send the proposed feature names, source files and tests to focus_files with action propose. The graph frames those files with the matching Wiki pages. Review the choices together and confirm them in chat. Use get_selection with compare enabled to see where Git and the checked paths differ. run_tests uses the chosen repository’s installed test runners.

## Verification

Ask for a known file and test, then confirm their checkboxes. Selecting a test and running it are separate operations.

- [entity-discovery.test.mjs](../../graph-ui/tests/scaffold/entity-discovery.test.mjs) Checks group proposals, contextual Wiki files and Git differences.
- [trajectory-work.test.ts](../../graph-ui/src/codeforest/trajectory-work.test.ts) Checks completed command output and a running command survive projection while non-tool reasoning is ignored.
- [goalExecution.test.ts](../../graph-ui/src/codeforest/goalExecution.test.ts) Checks the handoff carries the real Goal identity and locked file, test and Entity selection.
- [CliView.test.tsx](../../graph-ui/src/codeforest/CliView.test.tsx) Checks real command text and output appear, rail evidence exposes the saved hash and Entity, and an empty session shows no invented output.

## Shared ChatGPT connection

The registered LiquidAIty MCP endpoint separately authorizes CodeForest repositories. The local provider never accepts an upstream URL or a worktree path from ChatGPT. Builder manages internal project requests. The local graph and coding plugin function independently.

Codex does not accept pushed messages or Goals. The Codex plugin uses the repository MCP only: `review_assignment` reads the latest frozen handoff and existing source, Git and test tools support the review. CodeForest never creates or resumes a Codex App Server thread.

- [coding.mjs](../../graph-ui/server/coding.mjs) validates the worktree and locates private CodeForest state under the repository's Git directory.
- [provider.mjs](../../graph-ui/server/provider.mjs) enforces repository and scope checks for the connected DeepSeek session.
- [receipts.mjs](../../graph-ui/server/receipts.mjs) keeps approved requests, timestamps and final results under the local Git directory. No worktree source file or unrelated chat is copied.
- [review-handoffs.mjs](../../graph-ui/server/review-handoffs.mjs) stores immutable review handoffs and attached findings under the same repository-private state.
- [goal-review.mjs](../../graph-ui/server/goal-review.mjs) resolves a completed native Goal's real commits from Git history and its final response from the session log, then publishes through that store.
- [goal-review.ts](../../graph-ui/integrations/dsh/src/goal-review.ts) listens to native `goal/changed` completions for locally or remotely initiated Goals and reconciles existing completed Goals when the DSH plugin loads.
- [test-evidence.mjs](../../graph-ui/server/test-evidence.mjs) records normal CodeForest test results with their tested revision and paths.
- [CoderReview.tsx](../../graph-ui/src/codeforest/CoderReview.tsx) shows the DeepSeek connection and the frozen review handoff; it does not take control of Codex.
- [connected-coder.test.mjs](../../graph-ui/tests/scaffold/connected-coder.test.mjs) checks receipts, isolation and that retired Codex controls are rejected.
- [review-handoffs.test.mjs](../../graph-ui/tests/scaffold/review-handoffs.test.mjs) checks immutable handoffs and revision-scoped test evidence.
- [review-assignment.test.mjs](../../graph-ui/tests/scaffold/review-assignment.test.mjs) checks review pickup, `publish_review_findings`, connector findings retrieval and normal test evidence.
- [goal-review-publication.test.mjs](../../graph-ui/tests/scaffold/goal-review-publication.test.mjs) checks native completion, missing-event attribution, actual baseline/final commits, reflog boundaries, final response, revision-scoped evidence, missing-evidence labels and reconciliation waiting for an idle turn.
