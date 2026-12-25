---
name: promptspec
description: Read, author and execute a PromptSpec stored directly in the host's native Goal, and carry its CodeForest review evidence through corrective verification and optional polish. Use when a Goal already carries an approved specification or when the human asks the local coder to plan or implement a looping task from selected source and no Goal yet exists.
---

# PromptSpec in the native Goal

The native Goal is the single authoritative specification. Do not create or maintain a separate `PROMPTSPEC.md` or another specification store. Do not create a Goal for a simple question or one-shot task.

## Standard workflow

1. ChatGPT or the local coder authors one PromptSpec as the native Goal.
2. DeepSeek implements and tests it. Run the relevant tests through CodeForest MCP so their results are recorded against the worktree revision.
3. Terra or Sol independently reviews that same completed Goal using its frozen review assignment, CodeGraph/CBM evidence, actual Git changes and recorded tests. Reviewers publish confirmed findings with `publish_review_findings`; when asked to fix confirmed defects, they fix and verify only those corrections.
4. Sol or Astra may optionally perform final polish.

Keep one Goal, one Goal identity/revision history and the same CodeForest review evidence throughout these stages. Do not create a second Goal or workflow for review, correction or polish. New additive instructions extend the unfinished work; do not abandon earlier requirements because another task arrived. Only a conflicting instruction explicitly overriding the current work replaces it.

A looping Goal carries a complete PromptSpec in its native Goal objective. Scale the detail to the work, but every looping Goal must state:

- Objective.
- Implementation scope and relevant architecture/relationship context.
- Requirements and preservation constraints.
- Tests and acceptance criteria.
- Stop conditions: acceptance met, genuine blocker, scope expansion, or user stop.

Add tasks, progress and verification notes only when useful. Put the relevant files, Entities, functions and tests in the Goal. The existing host owns the Goal phase, continuation, TODOs and history.

## Reading an approved PromptSpec

1. Read the current native Goal and TODOs through the host, and read the current CodeForest selection with `get_selection`. The Goal objective contains the approved requirements; do not replace them without approval.
2. Resolve the named files, Entities, functions, relationships and tests with Code Based Memory MCP (`search_cbm`), CodeForest MCP (`list_entities`, `get_entity`, `get_file_context`) and then current source. Authored Entity/Relationship pairs and indexed structure are distinct evidence.
3. Respect scope and preservation requirements. If current source conflicts with the Goal or a decision is materially missing, report the blocker instead of inventing requirements.
4. Maintain a bounded native TODO list when helpful. Execute through the existing native Goal loop. CodeForest selection is context, not edit authorization.
5. Verify with the existing test runner and actual Git comparison. Update native TODOs and report real progress; do not copy the whole specification into another file.
6. Stop at the Goal's acceptance boundary. Do not invent further defects or Goals to continue.

## Authoring when no Goal exists

Use this path only when the human asks the local coder to plan or implement work that is large enough to need a native Goal loop. Do not generate unsolicited work because no Goal exists.

1. Start from the human's actual request and current code selection. Use CodeForest MCP and Code Based Memory MCP to inspect the relevant neighborhood. Use `focus_files` to propose files and tests when a CodeForest view is available.
2. Draft a properly engineered PromptSpec directly as the Goal objective. State the smallest useful scope, requirements, architecture/relationship context, tests, acceptance criteria and stop conditions. Do not include unrelated cleanup.
3. Present the PromptSpec for the approval required by the existing host. After approval, create or revise the native Goal through its existing mechanism. Preserve the current Goal revision and history when editing.
4. Do not silently shorten or truncate a specification to fit a host limit. If the host rejects the length, report that limitation and keep the approved text intact for the human.
5. Execute the Goal through the native loop. Simple questions and one-shot edits remain ordinary conversation turns without a Goal.
