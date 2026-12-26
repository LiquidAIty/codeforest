---
name: codeforest
description: Lead repository coding tasks with a visual CodeForest proposal, user approval in chat, and Git review. Use proactively for planned edits, fixes, refactors, tests, and feature changes in a CodeForest workspace.
---

# CodeForest

USE CODE BASED MEMORY MCP. Follow the selected repository's rules for structural queries and index lifecycle. Treat indexed structure as a map and verify against current files. Keep planning and authorization in the active conversation.

## Use the context the repository actually has

- **CodeGraph and CBM together:** when maintained Entities exist, start from their membership and Wiki context, then use CBM for functions, classes, imports, calls and other verified structural relationships. Read current source before editing.
- **CBM without CodeGraph:** for an untagged repository, use actual repository files for discovery and CBM for structural context. Do not invent Entity membership or architectural relationships.
- **Without CBM:** keep working from CodeGraph, repository files, focused search, Git and tests. Start the existing local multi-agent CBM indexing action from Settings when a structural index is needed; do not create a second daemon or retry loop.

## Respect and record scope

Scope is the existing selection context shared by ordinary coding tasks and native Goals. All selected means unrestricted scope; some selected narrows the task; none selected is an empty scope. On handoff, capture the selected scope once. Later selection changes must not rewrite that recorded scope. Review compares the recorded scope with actual inspected and modified files, relevant tests and verification evidence. Out-of-scope changes are shown for attention, never automatically rejected. Read relevant dependencies when required, without silently widening the declared scope.

## Default workflow for changes

1. Identify the exact Git worktree, branch and HEAD. Use the existing CodeForest service on port 5288. Start with the installed plugin's `scripts/launch.mjs` if necessary. Use Codex Preview or the open DeepSeek Harness view. Always pass the exact root as `repo`. Read `get_selection` first and choose the correct `view`. Respect existing human checks and manual camera control.
2. Use native CodeGraph for structure and read current source. Query `list_entities`, the relevant Wiki pages and file contexts. The agent leads. Pick the smallest feature groups that actually own the requested change. Separate read-only dependencies and candidate tests from the files to edit.
3. Read Git status before editing. In a single `focus_files` call set `action: "propose"`, `view`, `repo`, `entities`, `files` and `tests`. Propose replaces the current visual checks. Preserve relevant human selections. Wiki pages are shown as context without checking them for edits. Name any planned new paths in chat until they exist. If Follow agent is paused, leave it paused and use Show when the user asks to display the proposal. Verify the actual checks via `get_selection` with `compare: true`. Missing visual confirmation must be disclosed.
4. Explain the proposed groups, exact code targets, protected behavior and tests in the active chat. Preserve the initial Git state and proposed paths here. Wait for the user's approval before implementation unless the user has explicitly approved this exact scope already or directs immediate execution. A checkbox is never authorization. Read back the human's final checks. Resolve discrepancies with the approved scope before writing. Return to the user before expanding the scope.
5. After the user says go, arm one review with `focus_files` using `action: "arm"`, the exact `repo`, `view` and approved `tests`. Only arm for an authorized implementation turn. Use an empty test array for a Git-only review. Never arm on a proposal, a question or a read-only audit. Implement only the approved changes. Maintain CodeGraph headers and Wiki links. Check new files as they appear. Use `focus_files` with `action: "finish"`, `repo` and `view` before your final reply. This consumes the armed selection once, runs those tests, streams results and opens Diff Compare if Follow agent is enabled. The optional Codex Stop hook consumes only unused arms. DeepSeek Harness uses the same MCP calls through this skill. For tests already run through `run_tests`, arm an empty array to avoid a duplicate run. If no tests ran, say so. Separate confirmed cases, stale results and inferred impact.
6. Review `get_selection` with `compare: true` and the actual per-path `git_diff` with `base` equal to `comparison.base`. Compare with the approved paths in this chat and account for pre-existing Git changes. Report planned changes, unexpected files, untouched targets and test evidence separately. Never attribute concurrent changes to an author based only on Git status. Do not stage, undo or publish changes without authorization.

Use this workflow for repository edits. For a question, read-only audit or urgent directed action, follow the user's scope. Never persist a plan or transfer it between sessions. A closed view can be rebuilt from the approved paths in this conversation using `propose` with the original `startCommit` and `preexisting` paths. Preserve the originally approved paths even after navigation. Actions `focus`, `check` and `uncheck` never replace the comparison. `review` opens Diff alone. If the agent cannot reach the graph, disclose this in chat.

## Native Goals (optional)

When the coding harness has its own Goal and TODO features and the work genuinely needs a multi-turn continuation, use that native system; CodeForest does not create or control one. First inspect the repository and make the opening CodeForest `focus_files` proposal with the exact files, tests and Entities. Give the native Goal a self-contained objective from the user's request and that inspected scope: intended outcome, constraints, acceptance criteria, verification and exclusions. Keep the native TODOs as the task plan, and let only the harness pause, resume, complete, or stop its Goal. A CodeForest checkbox is not authorization or proof of completion.

The optional DeepSeek Harness integration reads its existing `goal` and `todos` session projections and shows them read-only in CodeForest. It records only the opening CodeForest selection for that native Goal; other harnesses simply continue to use CodeForest's portable MCP workflow.

When a human-directed Harness step begins with an open CodeForest selection, the adapter adds that selected graph object and its proposed/checked scope as read-only context. Treat it as proposed focus, not approval to edit or permission to expand scope.

## CodeGraph and navigation

Apply the codegraphing skill to every new or edited first-party source in scope. Call `validate_knowledge` with `scope: "changed"`, `scope: "selected"` or one `file`. Keep accurate pairs. Tagging remains optional for repositories without this convention.

Use `focus_files` with `action: "focus"`, the selected `file` or `anchors`, `rangeMode` (depth, strength, impact, full), `lower`, `upper` or `all`. Direction is incoming, outgoing or both. Impact follows consumers. Strength uses a normalized 0–1 interval. For multiple failures select `anchorGroup: "failures"`. To select verified regression candidates, set `checkAffected: true` in impact mode. Read `get_selection` with `navigation: true` for the actual paths, candidates and active explanation. Wait for the matching view to report readiness. Respect manual navigation and the user's Follow agent choice.

## Picking up a Codex review

Codex owns its own conversation; CodeForest never resumes or interrupts it. When the user asks you to review the latest completed Goal for this repository:

1. Pass the exact worktree root as `repo` and call `review_assignment`. Omit `assignmentId` for the newest handoff. If no handoff is available, say so instead of inventing a task.
2. Use the returned frozen `baseline.head`, `final.head`, `goal` PromptSpec, `scope` and `verification` as the review boundary. Later commits or another session do not move that baseline. Read the actual changes with `git_diff`, `git_status`, `read_source` and CodeGraph evidence; run relevant tests with `run_tests` when needed.
3. Report findings in this Codex conversation, prioritized by severity, with file and line evidence. Separate confirmed failures from unverified areas. Check `missingEvidence`; state when `verification.state` is `not_recorded` or a baseline, final commit or response is missing rather than claiming it exists.
4. Publish the actionable findings with `publish_review_findings` against the same `assignmentId` before finishing. Supply `severity`, `title`, `summary`, and `file`/`line`/`evidence`/`recommendation` where known. This harness-independent write stores review findings beside the frozen handoff without editing the Goal, files or Git; ChatGPT reads them from the authenticated connector's `reviewAssignment.findings`. Re-read `review_assignment` to confirm the publication.

The ChatGPT connector can author and execute a native Goal only on the exact deepseek session whose CodeForest panel is open. Codex does not accept remote messages or Goals from that connector. Use `connection_status` only for project context; an ordinary LiquidAIty login grants no repository rights. Never route a platform request to the Trading team.
