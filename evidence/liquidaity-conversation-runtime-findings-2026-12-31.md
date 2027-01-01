# LiquidAIty conversation and runtime findings — read-only investigation, 2026-12-31

Repository: `C:/Projects/LiquidAIty/main` at `f77b24a7a57a5656547014b06c9eb9c8a97eaf7a`.

This is a read-only investigation. No conversation handling, Hermes queue, persistence, runtime, UI, or agent state was modified. No live prompt was sent, no CUA action was taken, and no service was restarted. Findings below are from current source and installed Hermes implementation/documentation; the loaded browser bundle may differ from current source. None of these was confirmed against a specific historical incident log.

## Source-confirmed findings

### 1. Critical — frontend expects legacy resume shape and ignores the canonical Hermes queue/stream snapshot

- `client/src/features/hermes/useHermesMainChat.ts:175-184, 451-464, 579-591` types resume as the legacy `SessionResumeResult` plus two optional canonical fields; it reads optional `inflight`. It never consumes `pending` or `queue_held`.
- Canonical `session.resume` returns `pending: CanonicalPendingAdmission[]`, `queue_held`, `prompts`, and no `inflight` (`HermesLatest/gateway/session_controls.py:929-950`; `HermesLatest/apps/shared/src/gateway-contract.generated.ts:5670-5708`). `InflightTurn` belongs to the legacy result (`gateway-contract.generated.ts:3597-3632`).
- **Effects:** reloading while messages are queued loses their visible bubbles until a turn starts. Reload/reconnect mid-stream restores durable history but not partial assistant text; the next non-zero-offset delta is treated as a new pending bubble containing only the suffix and is replaced only when `message.complete` arrives with the final text.
- The passing “inflight” test supplies the legacy `inflight` fixture (`useHermesMainChat.spec.tsx:1039-1067`) instead of the canonical shape returned by the current handler.
- **Reproduction:** send a prompt during a long turn, then reload/reconnect before completion: `pending` contains it but no bubble appears. Reload after several streamed words: the next delta renders only its suffix.

### 2. High — timestamp reconciliation deletes valid local queued prompts

- `applyHistory` (`useHermesMainChat.ts:290-320`) keeps an optimistic user row only if its `submissionId` appears in history, otherwise only when its client timestamp is at least the newest history timestamp.
- Hermes persists an admission immediately (`HermesLatest/gateway/session_authority.py:1107-1136`) but does not create the transcript user row until the queued turn is claimed (`session_authority.py:1635-1669`).
- **Reproduction:** start turn A, send B while A runs, then let A complete. Completion triggers `refreshHistory` (`useHermesMainChat.ts:658-695`). B has no matching history ID and is older than A’s completed timestamp, so it disappears. Its eventual reply can appear under A’s answer until a later refresh restores the prompt.

### 3. High — post-turn history refresh replaces display history with active-only rows

- The completion handler calls `session.history`; `applyHistory` replaces the whole list (`useHermesMainChat.ts:546-565, 691-695`).
- Hermes `session.history` reads `ConversationRequest(include_lineage=True, include_row_ids=True)` without a `view` (`HermesLatest/gateway/session_tui_ops.py:126-141`); the default is `TranscriptView.ACTIVE` (`HermesLatest/persistence/conversation/messages.py:159-164, 595-603`). The SQLite reader includes compacted rows only for `DISPLAY` (`persistence/sqlite/conversation/messages.py:634-642`).
- Hermes display history does include archived rows (`HermesLatest/gateway/session_local_recovery.py:378-394`; `session_history.py` local history notes archived rows); default in-place compaction soft-archives older rows (`HermesLatest/apps/docs/content/en/developer-guide/context-compression-and-caching.md:343-357`).
- **Reproduction:** allow a long conversation to cross automatic in-place compaction. Completion refresh removes previously visible archived turns; reload via `session.resume` restores display rows, and the next completion refresh removes them again. This is a view-selection mismatch, not proof archived rows were deleted from storage.

### 4. High on transport faults — uncertain accepted send is removed locally and can be duplicated on retry

- Each Send creates a new UUID (`useHermesMainChat.ts:751`). Any `prompt.submit` rejection removes the optimistic user row (`785-800`); the composer retains the draft and attachments (`MainProjectChat.tsx:977-996`).
- Hermes uses `submission_id` as the admission idempotency identity (`HermesLatest/gateway/session_controls.py:1113-1115`). If the admission commits but the response is lost, the prompt is durably queued while the UI reports failure. Resending uses a new UUID, so Hermes correctly admits a duplicate.
- `status: "unknown"` only shows an error message; no receipt lookup or submission-ID reuse exists. This conflicts with the repository’s own uncertainty rule in `plugin.md:106-113`.
- **Reproduction:** drop the connection after server commit but before the response reaches the client, then press Send again.

### 5. High/medium — any `message.complete` clears the foreground stream and busy state

- The event handler checks only the session ID, not the active `admission_id` or `outcome` (`useHermesMainChat.ts:658-696`). It clears streaming state, sets busy(false), and refreshes history.
- Hermes emits a `message.complete`-typed event for a cancelled queued admission while another turn is still executing, carrying the cancelled admission’s ID (`HermesLatest/gateway/session_authority.py:1236-1253`; default `publish` event at `gateway/session_events.py:162`). The next foreground deltas can become a second bubble. A late completion from another turn can likewise clear the active turn.
- **Reproduction:** run A, queue B, cancel B while A executes (another client/system; LiquidAIty has no queued-admission cancel control). B’s cancelled completion clears A’s stream/busy state.

### 6. Medium — Stop does not hold the native queue

- `stop` sends `session.interrupt` with only session/profile/execution generation (`useHermesMainChat.ts:827-855`).
- Hermes holds queued admissions only when `hold_queue` is explicitly true (`session_controls.py:1209-1233`); Hermes Desktop’s Stop sends it (`HermesLatest/apps/desktop/src/app/session/hooks/use-prompt-actions/stop-turn.ts:162-190`). No client calls `prompt.resume_queue`, `prompt.receipt`, `prompt.cancel`, or `prompt.resolve_unknown`.
- **Reproduction:** run A, queue B, press Stop. A is interrupted but B immediately starts, making Stop look ineffective and the reply look unprompted.

### 7. Medium — image sending/rendering gaps make attachments appear to vanish even when retained

- Image-only Send is disabled (`MainProjectChat.tsx:852`, repeated at `977-978`).
- After accepted send the composer clears image thumbnails (`993-999`); the optimistic message contains only text (`useHermesMainChat.ts:757-781`); no chat bubble renders image content and Markdown has no image-token case (`MainProjectChat.tsx:390-457`). Hermes history projects image turns as literal `@image:` text references (`HermesLatest/tui_gateway/session_history.py:207-270`), which LiquidAIty displays literally.
- Images are staged through connection-local `image.attach_bytes`, and `prompt.submit` omits explicit `attachments` (`useHermesMainChat.ts:757-793`). Hermes clears staged images on detach/release (`HermesLatest/gateway/session_images.py:21-40`; `session_controls.py:1342-1347`). A reconnect between staging and submit can leave only later images.
- **Reproduction:** attach an image and send during a long turn: the thumbnail disappears at Send and it is not shown during work or after reload. Conditional risk: reconnect between attach RPCs and submit.

### 8. Medium/presentation gap — tool progress is deliberately absent from Main chat

- The hook subscribes to messages, approval/clarify, replay gaps and voice, but not `tool.start`, `tool.complete`, `status.update`, or reasoning events (`useHermesMainChat.ts:609-724`).
- Hermes display history emits labelled tool rows (`session_history.py:395-408`), but LiquidAIty filters roles except user/assistant/system (`client/src/features/hermes/hermesChatPresentation.ts:187-190`). Tool work therefore shows as silence/busy only. This is not proof of a stalled task.

### 9. Product boundary — Project identity is not part of Hermes Bot Chat identity

- `openBotChat` resolves by `profile` and title `Bot Chat` only (`useHermesMainChat.ts:186-210`); `projectId` only resets local React state.
- `plugin.md:121-142` explicitly says Hermes has no Project-scoped Bot Chat contract and concurrent Project history is unsupported. `hermesHost.bindHermesWorkspace` verifies the Project for the browser client (`client/src/features/hermes/hermesHost.ts:96-115`) but does not add a Hermes Project key.
- Two Projects sharing one Hermes profile/installation therefore share this history; separate installations are the current boundary. Do not add a frontend-side conversation store to work around this.

## Functioning as designed (do not “fix”)

- Canonical `prompt.submit` creates a queued admission whenever busy (`session_controls.py:1103-1134`); `queued: true` does not mean steer the active response.
- Consecutive text-only queued prompts from the same author are merged by Hermes into one turn and reply; `submission_ids` preserves each send (`HermesLatest/gateway/session_queue_batch.py:136-165`). Combined bubbles are native behavior.
- `@mention` only augments `api_text`; LiquidAIty does not directly send or stream another profile.
- Images are turn-scoped context in Hermes; raw bytes are not re-sent every turn (`HermesLatest/apps/docs/content/en/user-guide/sessions.mdx:70-86`). This differs from the frontend failing to display them.

## Residual source risk not reproduced

`streamBaseAssistantsRef` keys assistants as `${rowId ?? ''}:${text}` at `message.start` (`useHermesMainChat.ts:617-620`); the same response changes from `:text` to `<rowId>:text` after history persistence. During a `preserveStream` refresh, `useHermesMainChat.ts:328-338` can treat the persisted assistant as the current stream and merge/replace it with the next turn’s pending text. This needs a next `message.start` to race the prior completion/history refresh; source path exists, not live-reproduced.

## Recommended repair sequence (requires later approval)

1. **Make the canonical snapshot the single resume contract.** Replace the legacy intersection with the canonical type; consume `display_messages`, `pending`, `queue_held`, and true Hermes identity fields. Remove/correctly implement the legacy `inflight` branch. Render pending admissions as queued bubbles from their stable admission/input identity; do not invent a local queue store.
2. **Identity-based history reconciliation.** Never drop an optimistic prompt because a newer history row exists. Retain unmatched local submissions/pending admissions until an authoritative admission/row success, cancellation, or explicit resolution matches them. Do not use “last assistant text” as identity.
3. **Use display history, not the active model transcript, for visible chat.** Use the existing display/lineage representation on refresh or merge `session.resume` display rows so compacted archives remain visible. Keep server `row_id` and submission identity for dedupe.
4. **Bind events to the foreground admission/turn.** Track active admission and turn/segment. A queued cancellation or stale `message.complete` must not clear another turn’s stream/busy. For missing stream prefixes use canonical snapshot/final text rather than appending offsets into an empty bubble.
5. **Preserve uncertain admissions and submission IDs.** Keep the optimistic prompt as unconfirmed, reuse the same `submission_id` on retry, and call `prompt.receipt` before deciding. Expose native queued-row cancel, `resolve_unknown`, and `resume_queue` only where the server says they apply.
6. **Make human Stop a queue hold.** Send `hold_queue: true` for user Stop, show held queue, release via `prompt.resume_queue`; no second queue.
7. **Use canonical explicit attachments.** Pass explicit attachment records in `prompt.submit.attachments`, stop relying on connection-local staging, allow image-only send, and render Hermes-projected attachment parts through authenticated existing media views rather than literal `@image:`.
8. **Add contract-fidelity tests before relying on repairs:** canonical snapshot with `pending` and no `inflight`; queue refresh retaining B; compacted display history refresh; lost submit response/retry idempotency; queued cancellation during a live turn; Stop with queued rows; explicit attachments across reconnect; image-only send; duplicate/replayed deltas after reconnect. Keep multi-Project isolation explicitly unsupported until Hermes offers a Project-scoped session contract.
