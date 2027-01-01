# Hermes settings and contextual Agent Canvas inspector — design review

Date: 2026-12-31. Repository: `C:/Projects/LiquidAIty/main`. No visible inspector, menu, tab, or recovery control was implemented. The mock below is an annotation of the existing Agents view, not an application change.

## Direction from the owner

The primary recovery surface is a **general pull-out inspector in Agent Canvas**, matching the existing right-edge inspector pattern. It is easy to find when something is wrong and keeps the team-level view out of any individual worker (for example Hedger). When a card is selected, the same drawer continues to show that card's existing inspector. A general inspector is preferred over the earlier Hedger title-bar overflow proposal.

## Existing and proposed placement

- Existing screenshot: `liquidaity-agent-canvas-existing.png` (Agents view, no card selected, existing canvas and Main chat).
- Proposed mock: `liquidaity-agent-canvas-proposed-team-inspector.png` — **Design mock — proposed, not implemented.**
- Closed state: one slim **right-edge pull tab** (same WallGrip/RightGlassDrawer language). No card carries team controls.
- Open, no card selected: floating **AGENT TEAM** inspector over the canvas; existing chat and canvas interactions stay in place.
- Select an agent card: the same drawer switches to the existing card inspector with Prompt / Runtime / Skills / Tools / CLI. No second inspector is created. Deselect returns to Agent Team.
- Closing: Escape/outside click, matching the existing inspector. Hidden during normal use; no permanent chat toolbar.
- Magnetic: same contextual drawer principle. No task selected → board-level Kanban inspector; task selected → task-specific diagnostics. This is a proposal; the Magnetic live surface still needs to be shown for visual sign-off before any implementation.

## Practical native settings and controls selected for the proposal

These are deliberately small sets, not a reproduction of Hermes settings. Defaults remain unchanged unless the owner explicitly edits with confirmation.

| Surface | Native setting/operation | Default / installed contract | Currently exposed in LiquidAIty? | Recommendation |
|---|---|---|---|---|
| Agent Team → Overview | `gateway.bot_loop_guard.max_hops` | 4 hops per bot exchange; loop guard enabled; resets on new human turn (`config_defaults.py:2082-2083`) | No UI control found | Show the safety value read-only with a note that it resets per human turn. Do not casually edit or disable; this protects Bot Mode. |
| Agent Team → Sessions | canonical `session.resume` snapshot: `pending`, `queue_held`, running state | Installed canonical gateway snapshot | Partially: pending rows and held-queue resume already exist in Main chat | Reuse the same snapshot for a compact session/queue overview; no new store. |
| Agent Team → Recovery | `prompt.resume_queue`, `prompt.cancel`, `session.interrupt` | Native; `resume_queue` already wired; cancel individual missing; Stop hold_queue wired in Sol's repair | Partial | Put cancel-pending/resume/stop behind preflight and explicit selection. Preserve existing resume affordance. No blind bulk action. |
| Agent Team → Recovery | `session.create`, native reset (`session.detach` with `reset_to_session_id`) | Both installed; reset is a native `/new`-style continuation, not identical to creating a fresh session | No | Show as two distinct choices only after verifying the installed implementation's active-turn and history behavior: **New conversation** vs **Reset session**. Neither deletes Project knowledge. |
| Selected agent → existing inspector | `session.compress`, `session.context_breakdown` | Installed canonical context operations | No native controls in current inspector | Optional "Context" section/tab later, showing usage then explicit Compress action. Preserve normal automatic compression; do not expose arbitrary threshold knobs first. |
| Selected agent → existing inspector | Session state, pending/queue, current assignment | Same canonical snapshot + existing app data | Partial via Main chat only | If owner approves, one contextual Session area or compact overflow in the existing inspector; do not create a separate drawer. |
| Magnetic → board (no selection) | Board settings from native `kanban` config: `auto_subscribe_on_create`, `notify_in_gateway`, `dispatch_in_gateway`, `review_dispatch`, `failure_limit`, `dispatch_stale_timeout_seconds`, `auto_decompose`, `task_mode` | Installed defaults at `config_defaults.py:1822-1890` | `task_mode` exists in Card configuration; other board controls not exposed in LiquidAIty | Start read-only: dispatcher effective state, active/blocked task counts, notification-completion state. If an edit is useful, offer only the few clearly safe ones after approval (e.g. notification subscription behavior). Do not surface all defaults or change safety thresholds automatically. |
| Magnetic → task selected | `kanban_show`/`kanban_list` diagnostics; native `kanban_unblock`, schedule/review actions | Installed native Kanban tools (`tools/kanban_tools.py:1490-1510`) | Existing Magnetic task UI partially uses native data; recovery controls not reviewed as UI yet | Context panel shows task status, attempts, dependency IDs, worker heartbeat, last failure; recovery uses native `kanban_unblock` or supported review actions. Magnetic keeps task/worker recovery authority. No separate Kanban store, dispatcher, or retry engine. |

## Team-wide safety

- Preflight is mandatory for any multi-agent action: show exact affected agent identities/profiles, session IDs, active turns, pending/held counts, and running work before confirmation.
- Consequential operations (cancel, stop, reset, fresh session, group recovery) state the target and effects. "Reset all" is not proposed; selection is per-agent or explicitly scoped.
- Recovery changes conversation/session/work state only. Thinks, Knows, Works, documents, assets, graphs, trading automation, budgets/orders, and application state are not touched. Existing assignments are not cancelled by merely starting/resetting a conversation.
- If an agent is stuck, Main should be able to inspect/recover **Builder** without depending on Builder; Builder owns wider technical diagnostics/recovery for the team. This permission matrix and its native MCP operations are a design decision for the owner, not implemented here.
- No automatic reset loops, retry loops, new polling, or second queue. Native Hermes completion notifications and held queue semantics are preferred.

## Builder skill update completed

`HermesLatest/.hermes/profiles/builder/skills/builder/SKILL.md` now instructs Builder to use foreground `terminal` with a generous budget for short checks, native `terminal(background=true, notify=true)` for builds/tests/installs/long work, one bounded `process_manage(action="wait", ...)` only when blocking is necessary, and to inspect state after a timeout rather than blindly retrying. It retains the real Hermes CLI/session and does not change deadlines or add a queue.

## Approval requested before implementation

1. Confirm the general right-edge pull tab + contextual AGENT TEAM drawer placement (mock provided).
2. Confirm that selecting a card swaps to the existing inspector and whether a small Session/Context section should be added there now or later.
3. Confirm the initial minimal control set: loop-guard value read-only, queue/session summary, cancel pending/resume/stop, New conversation vs Reset session with confirmation, compress-context on selected agent; Magnetic board/task read-only summary plus native task recovery. No settings defaults changed yet.
4. Decide whether to inspect/show the Magnetic live surface next for visual sign-off before implementation.
