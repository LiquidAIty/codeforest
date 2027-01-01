# Hermes Bot Mode / Kanban review and fresh-chat handoff — 2026-12-31

Repo: `C:/Projects/LiquidAIty/main`. Installed Hermes source: `HermesLatest/`.

## Bottom line

- Do **not** expose every backend setting as a switch. Hermes Desktop's Bot Mode settings screen primarily edits per-agent model/provider, skills, toolsets, MCP, and SOUL. Those are already represented by LiquidAIty's Prompt / Runtime / Skills / Tools inspectors.
- Hermes does **not** present a UI form for `bot_loop_guard`, relay TTL, turn wait, or Kanban timeouts/caps. They are config defaults. Showing those as bespoke controls would not recover a hidden Hermes UI control; it would create a new admin surface. Do not make them editable casually.
- The genuine omission is **native recovery/lifecycle actions** that Hermes Desktop/CLI already owns: retire/archive the canonical Bot Chat and let/create a fresh one, manual context compression, inspect pending/held queue and cancel queued items, and task-level Kanban unblock/diagnostics. Those are where a stuck system otherwise needs an outside coder.

## Bot Mode — actual installed facts

Sources: `HermesLatest/apps/desktop/src/plugins/hermes-bots/profile-config.tsx` (`AdvancedProfileConfig`), `.../canonical-chat.ts`, installed docs `apps/docs/content/en/user-guide/bot-mode.md`, `hermes_cli/config_defaults.py`.

1. **Canonical Bot Chat is a forever-chat.** In it, `/new` or `/reset` is rerouted to `/compact` so the conversation is kept. The documented native way to start fresh is to archive the Bot Chat; the next click on the agent creates a new canonical Bot Chat. Archived old chat is hidden/retired but messages remain in Hermes storage. This is genuinely missing from LiquidAIty: our openBotChat always resumes the first existing Bot Chat. This is the clearest "no way out without a coder" gap and the best candidate for the single Agent Team inspector.
   - Native sequence used by our code: `session.archive({session_id,profile,archived:true})`, then canonical hidden **Bot Chat** creation (`session.create` with title `Bot Chat` / `hidden:true` / `follow_profile_config:true`, then `session.title`), reusing `openBotChat`.
   - Project knowledge (Thinks/Knows/Works, documents, assets, graph) is separate from Hermes sessions. Archive must not touch it. It does not change running processes or cancel an active turn; it only marks the chat archived.
2. **Manual context compaction.** Native canonical context operation `session.compress({session_id,profile})`; `/compact` is the sanctioned reset of working context while staying in the same chat. Our custom UI had no team-wide access to it and no context-size/usage view. This is recovery for an overfull/stuck model context, not a "new session".
3. **Queue state and control.** Canonical `session.resume` snapshot gives `running`, `pending[]`, `queue_held`, `message_count`, `info.context_length`; native actions are `session.interrupt({...,hold_queue:true})` (Stop with hold), `prompt.resume_queue`, `prompt.cancel({session_id,admission_id})`. Sol's Main chat already uses Stop/resumeQueue; the UI before this work did not expose general pending/held state or per-queue cancellation for the team. A wrong queued message or held queue otherwise sat indefinitely.
4. **What Bot Mode does NOT have as UI settings.** Config defaults (`hermes_cli/config_defaults.py`):
   - `gateway.bot_loop_guard`: `enabled:true, max_events:20, window_seconds:300, cooldown_seconds:600, max_hops:4, bot_replies_expect_reply:false`. The 4-message bot exchange guard is a safety protection and resets on a new human turn. It is expected to end agent chatter. Do not raise/disable it.
   - `bot_mode.envelope_ttl_seconds: 900`, `bot_mode.turn_wait_seconds: 120`, `agent.bot_mode_protocol: true`.
   These are backend defaults, not hidden Hermes Desktop controls. I removed the temporary read-only max_hops line from the inspector after checking: the permitted scope is native UI capabilities, not a new configuration screen.
5. **General, not Bot Mode:** effective `main` and `builder` profile configs hard-set `display.busy_input_mode: steer`; upstream default is `interrupt` (choices interrupt/queue/steer). This affects typing during a busy turn. It is not in Hermes Bot Mode settings; if ever exposed, put it with general chat/agent behavior, not this recovery drawer. Do not change its default.

## Kanban / Magnetic — actual installed facts

Sources: `hermes_cli/config_defaults.py` `kanban` block; `tools/kanban_tools.py`; `apps/docs/.../kanban*.md`; `HermesLatest/.hermes/profiles/card_magentic/config.yaml`.

- Magnetic profile hard-sets only `kanban.task_mode: magnetic` (plus the same value in the general profile config). All other Kanban settings are Hermes defaults.
- Useful native defaults (do **not** expose as switches just because they exist): `dispatch_in_gateway:true`, `dispatch_interval_seconds:60`, `failure_limit:2`, `dispatch_stale_timeout_seconds:14400`, `review_dispatch:true`, `auto_decompose:true`, `auto_decompose_per_tick:3`, `reconcile_orphans:true`, `auto_subscribe_on_create:true`, `notify_in_gateway:true`, `max_in_progress:null`, `max_in_progress_per_profile:null`, `done_sub_retention_days:30`, worker-log rotation settings. These already run natively; making them casual UI knobs risks breakage and duplicates Hermes dashboard authority.
- Genuine recovery gap candidates for the separate Magnetic read: task-level native **unblock/diagnostics/schedule/review** actions. Installed Kanban tools include `kanban_show`, `kanban_list`, `kanban_unblock`, `kanban_schedule`, `kanban_request_review`, `kanban_request_changes`, `kanban_heartbeat`, notifications/comments. A task auto-blocks after `failure_limit:2`; dispatcher may reclaim a stale running task after four hours; a paused/dead dispatcher leaves ready tasks unmoved. Without a native unblock/diagnose action, Magnetic can show a blocked card but requires Hermes CLI/external coder to recover it.
- Board-level vs task-level split: no task selected → dispatcher effective state, board counts/blocked list, notifications health; task selected → exact state/attempts/dependencies and native recovery actions. Same existing inspector pattern. Magnetic retains Kanban authority; no new task DB/dispatcher/queue. Do not design or implement Magnetic until the Agent Canvas inspector is visible/approved in live UI.

## Other findings

- Builder timeouts equal the model-selected terminal.timeout + 2 s grace; Hermes attempts process-tree termination. Terminal path is real Hermes `terminal` + LocalEnvironment and visible CLI is native `/api/pty` resume/attach. No middleware bug was proven. Existing skill now directs short foreground commands to use generous budgets and long commands to use `terminal(background=true, notify=true)` plus rare bounded `process_manage(wait)`; since Builder has the terminal toolset, process_manage is included. Cold/warm CLI latency still lacks direct separate measurement.
- `display.busy_input_mode: steer` is our nondefault general setting; keep out of Bot Mode recovery.
- No new middleware, queues, pollers, or timers were added.

## Implementation state (uncommitted, not live-verified)

- Changed: `client/src/pages/agentbuilder.tsx` (existing right inspector gets new `agent-team` role/context when Agent Canvas has no card selected); added `client/src/features/agentbuilder/console/AgentTeamInspector.tsx` and its spec.
- Reuses existing `RightGlassDrawer`/`WallGrip`; closed by default; existing card inspector untouched. Content: teams list from deck, manual Refresh, per-agent native snapshot (state, session, message count, context length, queued), checkbox selection + Select all, Compact context, Resume held queue, Cancel queued per agent, Start fresh session for selected or all with `window.confirm` preflight and native archive + fresh canonical Bot Chat. Only native action contracts; no config editing.
- Passed: 3 focused vitest tests, client TypeScript check (`tsc --noEmit`), standard build (`start-joomla-workspace.ps1 -BuildOnly`, nx workspace + Docker image). Not done: install/live browser verification, and not committed. Do not claim the UI is live. The previous build may have installed nothing; verify current live dist.
- Pre-existing commit baseline was `55c632d6db3a8af1510a966e77d980f08abb9e39`; later concurrent changes must be reviewed, not reverted.

## Fresh-chat continuation prompt

```
Continue the LiquidAIty Hermes integration review and implementation in C:/Projects/LiquidAIty/main from the 2026-12-31 handoff. Use CodeForest MCP and CBM, read AGENTS/DONT and repo skills first. Read evidence/liquidaity-hermes-botmode-kanban-review-and-handoff-2026-12-31.md before acting.

User-approved scope: ONE team-level contextual inspector in Agent Canvas, reusing existing RightGlassDrawer/WallGrip exactly; hidden by default; no controls in individual card inspectors or chat; general team controls only. No Hermes middleware edits, no new middleware/queues/pollers. Preserve current native defaults and all prior chat/layout/CLI repairs.

First inspect the uncommitted AgentTeamInspector implementation and proof, then install/verify it in the real app and show the user a screenshot before Magnetic. Do not expand into config knobs that Hermes Desktop itself does not expose. Only native recovery/lifecycle actions supported by installed contracts: archive Bot Chat + create fresh canonical Bot Chat (for selected agents or full team with preflight/confirm), manual compact context, held-queue resume, pending cancellation, and state diagnostics. Keep loop-guard/TTL/timeout defaults invisible and unchanged. Do not begin Magnetic Kanban UI or additional settings until the Agent Canvas inspector is verified and the user approves the next scope.

When Magnetic is approved: use the same existing inspector pattern, board-level vs selected-task, backed by native Kanban tools/state only; no separate Kanban DB/dispatcher/retry engine and no blanket settings screen.
```
