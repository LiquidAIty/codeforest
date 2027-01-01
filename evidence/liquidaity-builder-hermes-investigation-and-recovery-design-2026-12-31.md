# Builder/Hermes investigation and native recovery design review — read-only

Date: 2026-12-31. Repository: `C:/Projects/LiquidAIty/main`, HEAD `d5b1efa7a40caf16d93e07367bca18b3efcd8bbc`.

No Hermes deadline middleware, Builder CLI, conversation runtime, or UI was modified. The only live UI actions were opening a new tab, selecting the Hedger agent read-only in a disposable tab, and closing it; no saved Card or presentation was edited.

## 1. Why Builder hits terminal deadlines

- Hermes terminal tool schema accepts a `timeout` from the calling agent; default 180 s, foreground maximum 600 s (`HermesLatest/tools/terminal_tool.py:1833-1883`; default config at line 1018). Only the Builder model chooses per-call timeouts; LiquidAIty does not set them.
- Latest Builder conversation store sample: **808 terminal tool calls** with timeout values: **326 default**, **240 × 60 s**, **110 × 120 s**, **40 × 300 s**, **29 × 180 s**, **19 × 90 s**, **16 × 420 s**, **14 × 240 s**, **6 × 600 s**, plus a few 30–590 s. **No `process_manage` calls** were found.
- The `terminal.wait:LocalEnvironment … timed out after 62/92/122/182/302/422 s; worker abandoned` warnings exactly equal the chosen command timeout plus **2 s execution grace**. They come from `terminal_backends/environment.py:806-828`: `run_bounded_sync(_spawn_and_wait, effective_timeout + grace, label="terminal.wait:LocalEnvironment", on_timeout=_on_timeout)`.
- On expiry Hermes’s own `_on_timeout` attempts to kill the spawned process tree (`environment.py:796-798`) and returns a **timeout/returncode 124** result with partial output (`806-828`). “Worker abandoned” means the blocked worker thread is not awaited; it does not make the command a continued background job. The command is not silently treated as successful.

## 2. Is LiquidAIty using the intended native path?

Yes, for both distinct mechanisms:

1. **Agent terminal tool:** Builder’s Hermes profile enables native `terminal`; calls go through Hermes `terminal_tool.py`, which uses `LocalEnvironment` and Hermes deadlines. No LiquidAIty wrapper, middleware, or substitute runtime is involved.
2. **Builder’s visible CLI workplace:** `AgentTerminalPanel.tsx:104-124` requests `builderTerminalUrl(profile, params)`. `hermesHost.ts:339-352` resolves the exact existing **Bot Chat** session from Hermes `session.list`, then opens native `/api/pty` with `resume=<session>` and a stable per-Card/tab `attach` token. This is the real Hermes TUI (`hermes --tui`) behind Hermes’s PTY bridge (`hermes_cli/web_server_chat.py:31,503-604`), not a simulated terminal.
   - With `attach`, the keep-alive `PtySessionRegistry` path runs (`web_routers/chat_ws.py:560-608`); on disconnect it detaches, not closes the PTY (`627-649`). Reopening from the same Card/tab reattaches via `attach_or_spawn`.
   - On Windows the resolved default is source `ui-tui/dist/entry.js`; the prepared bundle is newer (12/21) than first-party TUI sources (12/20), so `_tui_need_rebuild` (`hermes_cli/main_tui_launch.py:66-69,174-188`) should not trigger a build on every cold attach.
   - **Not yet measured directly:** exact cold PTY launch, warm attach latency, time-to-first-prompt, and whether the visible panel is opened often cold. Existing logs establish command and turn timing, not those separate attach intervals. No evidence-backed startup/reattachment defect was found, so no optimization was justified.

## 3. Is synchronous waiting or use of background wrong here?

- Builder is choosing short foreground budgets (60/90/120 s) for many commands that may run longer. Hermes native semantics are explicit: foreground finishes early; `background=true` returns a tracked `session_id`; `notify=true` (or a pattern) sends one completion notification; `process_manage(action="wait", timeout=…)` can wait once when necessary (`terminal_tool.py:1833-1880,1362-1365`); a foreground timeout over 600 s is auto-promoted to background with notification (`1440-1465`, `1845-1848`).
- **No LiquidAIty or Hermes integration correction is confirmed.** LiquidAIty is not forcing foreground waits itself, and changing deadline middleware/defaults would mask caller choices. The likely useful change is agent guidance: use native background + completion for expected long builds/tests instead of setting a tight foreground timeout and looping; use generous foreground timeouts only where the result is immediately needed. That is a workflow/model-behavior change, not a reason to bypass Hermes. No prompt change was made in this review.

## 4. Native recovery controls — design review only

### Existing UI location and proposed placement

- Existing agent inspector is the floating `RightGlassDrawer` titled with the selected Card (for example **HEDGER**) in Agents view (`client/src/pages/agentbuilder.tsx:1846-1943`; drawer header at `client/src/components/graph/RightGlassDrawer.tsx:295-308`). It already has the Prompt/Runtime/Skills/Tools/CLI tabs and existing controls below.
- **Proposed placement:** one compact overflow button (`⋯`) at the far right of that existing inspector title bar, only for the agent role. Clicking it opens a secondary menu/popover. There is no existing menu in this header; nothing has been added. No permanent chat toolbar items, board, or extra panel.
- Existing UI screenshot: `liquidaity-agent-inspector-existing.png`. Proposed placement illustration: `liquidaity-agent-inspector-proposed-placement.png` (annotation only; no app change).

### Control-by-control review

| Native control | What it does | Why/which problem it solves | Existing LiquidAIty support | Effect on active work, history, knowledge | Proposed placement |
|---|---|---|---|---|---|
| **Open native Hermes conversation** | Opens Hermes Webapp’s own Chat surface for the same profile/Bot Chat; Hermes remains the viewer/owner. | Gives an escape hatch for recovery inspection and the UI user can see Hermes behavior directly. | Not exposed from the inspector; LiquidAIty has its own Main chat. Native Hermes Webapp `/chat` exists; a verified session-specific deep link was not confirmed. | Read/open only; no automatic cancellation or history change. Project knowledge unaffected. | First item in the overflow menu: “Open in Hermes” (opens a new browser tab). |
| **Inspect native queue** | Shows canonical `session.resume` pending admissions (`pending`, `queue_held`) and their status. | Explains why accepted messages have not started; replaces guessing and repeated sends. | Partially: Sol’s hook consumes `pending`/`queue_held`; pending rows and queued state are already reflected, with a resume affordance when held. No dedicated expanded queue view. | Read-only; active work/history untouched. | Inside overflow menu: small read-only “Pending” list derived from the same canonical snapshot; no second queue/store. |
| **Resume held queue** | `prompt.resume_queue` releases inputs held by Stop’s `session.interrupt(hold_queue=true)`. | Restarts queued follow-ups after a pause without resending them. | **Already supported** by `useHermesMainChat.resumeQueue` (`useHermesMainChat.ts:895-908`), wired when `queueHeld` (`agentbuilder.tsx:1448`). | Starts existing queued work; history preserved; knowledge unaffected. | Do not duplicate/move. Leave existing resume control; menu can show state if needed. |
| **Cancel one pending message** | `prompt.cancel` retires a still-queued admission, or interrupts a started one in the same native call. | Removes exactly one wrong/stale queued item without stopping other work. | Not exposed; no `prompt.cancel` call in the client. | Queued item becomes terminal cancelled; started item interruption affects that turn. Other history remains; Project knowledge untouched. | “Cancel pending…” secondary list/confirm inside overflow; explicit action and confirmation, no inline x on every bubble. |
| **Start a fresh conversation** | `session.create` creates a new native Hermes session, with fresh context. | Lets the owner start clean work when the current thread is cluttered, without altering old history. | Not exposed; `openBotChat` resumes the first existing Bot Chat. | Does **not** delete old history or Project knowledge; old active turn is a separate concern and should not be silently disturbed. | Overflow item “New conversation…” with confirmation; after create, switch the active view to the new session. |
| **Reset a stale session (native semantics)** | Hermes `/new`-style reset opens the replacement first and detaches the old session with `reset_to_session_id` (`session_controls.py:961-984`). | Recovers when the current Bot Chat/worker is stale without inventing a second conversation system. | Not exposed; no detach-with-reset action in client. | Producer must use Hermes reset; old rows remain in Hermes history unless separately deleted. It is **not** the same as starting a fresh conversation. Project knowledge is independent. | Separate overflow item “Reset session…” with stronger confirmation and a short note that this is not “New conversation”; show old/new identity before confirming. |

Installation facts: canonical `session.create`, `session.detach(reset_to_session_id)`, `prompt.cancel`, `prompt.resume_queue`, `prompt.receipt` and `prompt.resolve_unknown` are present (`gateway/session_controls.py:334-351`; generated contract `gateway-contract.generated.ts:7880-7990`). `session.delete` exists but is a destructive deletion and was not part of this proposal.

**Approval gate:** no menu, button, panel, or recovery control was added. User interface design and placement require the owner’s approval first; after approval, DeepSeek can implement in that single overflow and test via computer use.
