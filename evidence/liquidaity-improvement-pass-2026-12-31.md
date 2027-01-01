# LiquidAIty verified improvement pass — 2026-12-31

Repository: `C:/Projects/LiquidAIty/main` at `f77b24a7a57a5656547014b06c9eb9c8a97eaf7a`.

## Boundary and preservation

- No Git staging, commits, resets, or restores were performed. No service was restarted by this pass. No live/paper orders, broker settings, budgets, automation settings, saved Cards, or active presentation were changed.
- Initial dirty paths (all preserved untouched): `client/src/features/trading/ForecastWorkbench.tsx`, `PortfolioExposureMap.tsx`, `QuantOptimization.spec.tsx`, `QuantOptimization.tsx`, `QuantResultsSheet.tsx`, `client/src/pages/agentbuilder.tsx`, `tradingui.css`, `tradingui.tsx`, and untracked `client/src/pages/tradingui.layout.spec.tsx`.
- State changed concurrently during this pass (including `trading_backtest.py`, `trading_tool_operations.py`, `indicator_bot_rules.py`, `engraphis.sqlite`, and WorldView report files). Concurrent edits were retained. The compact-backtest work was partly concurrent; this pass completed and verified the paging, write-summary, and strategy fixes on top of it.
- Live state at final check: backend `4000`, Python rails `8003`, and MCP `8765` reachable/ok; MCP ready, 124 tools, `sourceCurrent: true`. No live Card/model execution was run. Loaded runtime claims are deliberately not inferred from source tests.
- CodeForest/DeepGraph read-only MCP inspection and the existing Codebase Memory CLI were used for discovery. No CBM configuration or indexing action was taken. CodeForest selection tools (`get_selection`/review arms) are not offered in this DSH session, so no visual selection/approval state was simulated.

## Completed and verified improvements

### 1. SignalAnalyst `web.extract_backend` — configuration defect fixed

- **Deficiency verified.** `signal-analyst` had the `web` toolset but no `web` config. In an isolated Hermes process, `_get_extract_backend()` resolved to `openai-native` (search-only), and `_resolve_extract_provider()` returned: `OpenAI Native Web Search (Codex Responses) is a search-only backend and cannot extract URL content. Set web.extract_backend to firecrawl, tavily, keenable, exa, or parallel.`
- **Root cause.** `signal-analyst` has `web` + `vision`; its provider auto-detection selected a search-only backend for the unified extraction call. `knowgraph` was already explicitly pinned; Research (`agent-ahwxjm`) auto-resolved to Firecrawl and Predictor (`agent-ptook1`) to Exa, both extract-capable.
- **Fix.** Set `web.extract_backend: firecrawl` in `HermesLatest/.hermes/profiles/signal-analyst/config.yaml:188-189` through Hermes `ConfigStore.active().set_key` (atomic config write, no credential changes, no service restart).
- **Supported extraction providers (Hermes current registry).** Firecrawl, Tavily, Keenable, Exa, Parallel, Perplexity (and managed Nous routes for Firecrawl/Perplexity). `searxng`, `brave-free`, `ddgs`, and OpenAI Native are search-only/not extraction providers.
- **Live provider check.** Firecrawl reported `is_available=True` via keyless cloud because `web.extract_backend: firecrawl` explicitly selects it. A direct provider extract of Apple’s SEC 10-K (`https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm`) returned one page, no error, title `aapl-20240928`, 50,000 chars, canonical source URL `https://sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm` (redirect preserved).
- **Agent accessibility / deployment.** The configuration is read by the existing Hermes web tools and requires no new tool or grant. A fresh process resolves extraction to `firecrawl`; a loaded agent turn was not run. No paid key exists; keyless Firecrawl is an external dependency/best-effort service. No restart was required for this config edit, but the running gateway’s next-turn read was not live-exercised.

### 2. Large backtest result retrieval — identity, compact summary and paging

- **Deficiency verified against a real retained backtest.** `66885ff3-da7d-4425-8cec-b16d1e20d5ab` serialized to 166,392 chars. `backtestId` was at index 165,925 and `metrics` at 49,804. Hermes persists MCP results over 50,000 chars and keeps only the first 1,500 chars inline; both the ID and metrics were absent from the preview. Quant had no `file`/`code_execution` toolset, so the suggested `read_file` recovery did not exist for it. `quant_result` also rejected/ignored `offset` for a `backtestId` read.
- **Root cause.** `_public_backtest` appended identity after unbounded `decisions`/`equity`/`orders`/`fills` arrays; the existing read schema advertised `offset` but the backtest-ID branch returned the full payload without paging.
- **Changes.**
  - `apps/python-models/app/python_models/trading_backtest.py`: `compact_backtest` (identity, metrics, trade/PnL/cost summary, `detailSections` counts), `backtest_section` (bounded `equity|orders|fills|decisions` page with `offset`, `limit`, `total`, `nextOffset`), and `trading_get_backtest(compact, offset, section)`.
  - `apps/python-models/app/python_models/trading_tool_operations.py`: `quant_result` defaults `compact=true`, forwards `offset` and new `section`; the `trading.backtest` write wrapper returns the compact summary so a fresh run cannot spill away its own ID; schema adds `compact` and `section`; descriptions updated.
- **Verification.** New `test_trading_backtest_sections.py` plus concurrent `test_trading_backtest_compact.py`: **17 passed**. Read-only real-data check: compact summary = **1,620 chars**, has `backtestId` and `metrics`, counts `{equity:249, orders:40, fills:20, decisions:249}`; a 5-decision page = 3,886 chars with ID and `nextOffset=5`; `quant_result` returned a 3-item decisions page (3,016 chars). `compact=false` still returns the full 166,392-char record for backward compatibility.
- **Agent accessibility / deployment.** Uses the already granted `trading.get_backtest` operation (Quant, Trader, Builder, KnowGraph, Designer, Learner in the live saved grants). No new grant or re-run is needed. Source/schema is updated; the already-running process must be reloaded/redeployed to expose the new schema. Final health reported MCP ready/current, but no loaded Card call was made in this pass.

### 3. Builder Presentation editing — delete, reorder, restyle

- **Deficiency verified.** `creative_canvas.edit` had create/transform/wire actions but no delete or reorder, even though the Home UI implements both. Its transform allow-list omitted text style fields (`font`, `fontSize`, `color`, `bold`, `italic`, `align`) although the layout validator and UI support them and create_text accepts them.
- **Changes.**
  - `apps/backend/src/routes/creativeCanvas.routes.ts`: added pure `reorderCreativeCanvasFrame` (zero-based final index) and `deleteCreativeCanvasItem` (wire/object; frame cascades nested frames, attached objects and touching wires).
  - `apps/backend/src/routes/mcpInternal.routes.ts`: dispatch adds `reorder_frame`, `delete`; transform patch accepts the six style fields; revision check and final `validCreativeLayout` remain enforced.
  - `apps/python-models/app/creative_canvas_operations.py`: action/type schemas and contract description extended; no UI or canvas direction/layout changes.
- **Verification.** `creativeCanvas.routes.spec.ts` 7 passed (including subtree cascade, wire cleanup and invalid positions); `test_creative_canvas_operations.py` 3 passed; backend TypeScript typecheck passed. No live Project canvas or Main presentation was read-modified or written; no UI preview claim.
- **Agent accessibility / deployment.** Builder already has `creative_canvas.edit` in its saved grants and profile. After backend/Python/MCP reload the same operation exposes the new actions; no new operation or grant. UI controls are preserved.
- **Remaining presentation gaps.** Human preview exists, but no agent-facing rendered preview; no direct Hermes `image_gen` result-to-canvas bridge or asset listing; Project-knowledge association is limited to existing `place_book` and text references. These are not small schema fixes and were not rushed.

### 4. Trading state enrichment and strategy contract repairs

- **`trading.get_state` read-only enrichment.** Added the already-computed `observedAt`, `paperAccounts`, and `engine: lumibot_readiness()` to the tool result (`trading_tool_operations.py`). The engine object is status/scheduler readiness only and does not instantiate a broker or strategy. Existing paged positions/working orders/active executions and readiness grants are unchanged. Regression covers the projection; no broker call was made.
- **Saved settings-copy strategy backtest defect.** `trading.define_bot(baseBot=..., settings=...)` stores a settings variant with no `template`; `_run_and_retain` unconditionally indexed `saved['template']`, so the saved bot crashed before simulation. New `_saved_strategy_inputs` resolves the variant to its base engine plus validated `BotSettings`; rule-based saved strategies retain `custom_indicator` and their `StrategyRules`. Verified on the real saved strategy `custom_supertrend_copy_verification` (no template; engine `supertrend_long`; `trendLength=15`, `trendMultiplier=2.5`) and unit tests. No simulation was run.
- **Deck scoping between list and execution.** `trading.list_bots` now receives `deckId` in its dispatcher context and passes it to `optimizer_roster`, which uses the deck-scoped saved strategy rows. `trading.backtest` remains deck-scoped; this stops same-name strategies from another deck being advertised under the execution view. Unit test covers context and delegation.
- **Concurrent contract repair observed.** While this pass ran, another shared-worktree edit extended saved rule parameter contracts for generic lookback fields (`indicator_bot_rules.py`) and updated its test; `test_trading_strategy_definitions.py` now passes 8/8. It is preserved and not claimed as authored here.
- **Other strategy findings, not merged.** Composed-strategy optimization, broader parameter-contract gaps, and portfolio optimization research remain distinct; no second optimizer or execution path was added. No stop/bracket/options execution behavior was added or activated during this assignment.

### 5. Other verified classifications

| Finding | Classification | Evidence / action |
|---|---|---|
| Raw OHLCV, bars timestamps/timeframes, market snapshot freshness | Already implemented and exposed | `get_historical_bars`, `get_market_snapshot`; raw bars include timestamps, provider/feed/fetchedAt/truncated flags. |
| Working orders, positions, fills, unrealized P&L, execution detail | Already implemented and exposed (with cleanup) | `trading.get_state`, `trading.read_execution`, `trading.read_evidence`, `trading.ticker_status`; `get_state` reduced projection now carries observedAt/paperAccounts/engine. |
| Chart indicators, `chartContext`, chart-line calculations | Implemented but not exposed to agents | UI-only `read_forecast_history(..., context=True)` / `chart_lines`; needs a bounded existing-owner read tool and grant. |
| Visible on-screen chart range | Not implemented server-side | Client-local viewport in `KronosForecastPanel.tsx`; do not fabricate from arbitrary window. |
| Backtest input snapshot/OHLCV/indicator replay | Implemented but not exposed on the sub-tool path | Stored outer `snapshot.inputSnapshot` not returned by `_public_backtest`; separate bounded read is needed. |
| Account-wide terminal order history and rejected-order discovery | Substantial read capability missing | Broker observation fetches only OPEN orders; exact `read_execution` can return not_found when entry rejected. |
| `get_paper_account_readiness` | Already implemented; status only | All live Cards have it. |
| Bot contracts, closed trades, assignment state | Already exposed on relevant Cards | Trader lacks `read_closed_trade` while Learner has it; grant changes are a later decision. |
| Composed strategies/portfolio optimizer/entire optimization-family unification | Substantial development | Keep distinct from individual bots, Confidence Count, Basic Perfect, optimizer and forecast qualification. |
| Presentation rendered preview / asset listing / direct image insertion / formal knowledge links | Implemented but unexposed or substantial | Human preview exists; no agent preview; no direct provider-to-canvas bridge or asset list. |

## Market data — current coverage and affordable provider research

No subscriptions, paid calls, data writes, or invented historical option prices were created.

| Need | Current application state | Affordable provider path |
|---|---|---|
| Consolidated US equity quotes / NBBO | Alpaca snapshot reader supports IEX/SIP/OTC feeds and returns freshness; default IEX is one venue, not consolidated NBBO. | Alpaca Algo Trader Plus ($99/mo public price) for SIP; historical SIP can be queried delayed on Basic; historical since 2016. |
| Historical option chains | Only current near-the-money indicative chains / saved snapshots; no queryable historical chain service. | Alpaca historical option data since Feb 2024; ThetaData for deeper/pre-2024 OPRA chain history. |
| Historical option contract prices | Adapter explicitly blocks option/future historical prices before the installed LumiBot Alpaca source can call option bars. | Alpaca option bars/trades/quotes (Feb 2024 onward); ThetaData all-exchange OPRA since 2012. |
| Implied volatility / Greeks | Latest indicative snapshot fields plus local Black-Scholes (default `query_greeks=false`); no historical IV/Greek series; scenario tool requires caller-supplied IV/rate/yield. | Alpaca historical option Greeks/IV; ThetaData OPRA IV/Greeks by tier. Keep vendor-computed vs locally calculated provenance separate. |
| Corporate actions | Raw bars; backtests explicitly exclude corporate actions/dividends; only stock discovery applies split adjustment. | Alpaca corporate-action announcements API (dividends, splits, mergers, spinoffs); add bounded reader before applying to returns/backtests. |
| Futures historical/live | No connected path: configured broker is Alpaca paper, LumiBot rejects futures, futuresStatus=deferred; schema enums are not data. | Massive Futures Basic $0 (2 years minute aggregates/reference, no live trades/quotes); Starter $29/mo (delayed snapshots/aggregate WS); Advanced $199/mo real-time, 7+ years, external professional qualification. No continuous-contract product advertised; explicit contract/roll handling needed. |
| Retail costs/spreads/slippage | Paper fills retain broker commission when returned; some paths mark fees/slippage unavailable; backtests use caller fee and fixed zero per-share slippage; option friction requires caller assumptions. | Alpaca fee schedule/regulatory fees and broker-paper observations; version assumptions with effective date. Quoted spread, modeled costs, reported commission and realized slippage are distinct. |

**Licensing / integration caution (public terms as checked 2026-12-31):** Alpaca support says API data cannot be redistributed; ThetaData individual plans are personal/noncommercial, no redistribution; Massive individual terms require business plans for commercial/multi-user use. A multi-user LiquidAIty deployment needs provider business/commercial terms before exposing data. Public prices and entitlements must be reconfirmed before purchase.

**Sources:** [Alpaca market data plans](https://docs.alpaca.markets/us/docs/about-market-data-api), [Alpaca historical stock data](https://docs.alpaca.markets/us/docs/historical-stock-data-1), [Alpaca historical option data](https://docs.alpaca.markets/us/docs/historical-option-data), [Alpaca corporate actions reference](https://docs.alpaca.markets/us/reference/get-v2-corporate_actions-announcements-1), [Alpaca redistribution](https://alpaca.markets/support/redistribute-alpaca-api), [Alpaca fee schedule](https://files.alpaca.markets/disclosures/library/BrokFeeSched.pdf), [Alpaca regulatory fees](https://docs.alpaca.markets/us/docs/regulatory-fees), [ThetaData options](https://www.thetadata.net/options-data), [ThetaData pricing](https://www.thetadata.net/pricing), [ThetaData terms](https://www.thetadata.net/terms-and-conditions), [Massive futures](https://massive.com/futures), [Massive futures pricing](https://massive.com/pricing?product=futures), [Massive individual terms](https://massive.com/legal/individuals-terms-of-service).

**Ordered integration work:** (1) use already-connected Alpaca historical option/SIP entitlements via bounded existing-owner reads with feed, as-of, freshness, pagination and provenance; (2) add corporate-action announcements and separate total-return handling; (3) add explicit contract/multiplier/roll model and a futures provider only after credentials/subscription approval; (4) add versioned cost assumptions rather than hardcoded today’s fees. Preserve the rule: current-quote calculations are never a historical options backtest.

## Conversation and runtime

Read-only; no conversation/runtime edits were made. Full findings, exact locations, reproductions and proposed repair sequence are in the separate report: `liquidaity-conversation-runtime-findings-2026-12-31.md`.

## Verification summary and known unrelated failures

- **Passing:** Creative Canvas route spec 7/7; Canvas Python operation tests 3/3; new/concurrent backtest retrieval tests 17/17; strategy definition tests 8/8; backend TypeScript typecheck; real read-only backtest summary/section checks; isolated Hermes provider resolution and actual Firecrawl extract.
- **Observed pre-existing failures outside this change (not fixed, not caused by this edit set):** `test_optimizer_roster_is_separate_from_card_inventory_and_requires_attachment` expects 101 optimizer ids but current code already includes `frogtrader` (102); `test_kronos_package_load_is_namespaced_without_mutating_import_paths` mutates `sys.path` with `'../'` in isolation. These were present before or independent of the edited paths.
- **Not run / not proven:** full repository test suite, live Card/model turns, live UI acceptance, broker/paper account reads, paid provider calls, full-page web extract through the complete MCP tool wrapper, actual loaded schema after deployment. Source and focused tests are verified; deployment verification remains.

## Three final lists

### 1. Completed and verified improvements

1. `signal-analyst` web extraction config corrected to the supported Firecrawl backend; actual primary-source extraction returned SEC filing content with canonical URL preserved.
2. Backtest results now have a compact identity/metrics summary, section pagination for omitted evidence, and a compact write response; real 166 KB record now retrieves a 1.6 KB summary and 3.9 KB page without rerunning.
3. Builder can delete wire/object/frame (with frame-subtree cascade) and reorder saved frames through the existing granted `creative_canvas.edit`; transform can restyle editable text fields while revision/layout validation stays intact.
4. `trading.get_state` now includes observation time, paper account summaries and the existing scheduler/engine readiness state.
5. Saved settings-copy strategies resolve to their base engine and settings for backtesting instead of crashing on a missing `template`.
6. Saved strategy listing now follows the same deck scope as execution; generic saved rule parameter contracts gained lookback coverage in concurrent shared-worktree work and tests pass.
7. Market-data capabilities and affordable provider/licensing paths are documented without subscribing or introducing data.
8. Read-only conversation/runtime investigation produced concrete source-located findings and a proposed repair sequence, with no runtime changes.

### 2. Outstanding work requiring external data, configuration, deployment or approval

1. Reload/deploy the Python rails, MCP host, and backend (and rebuild/deploy the existing web app if needed) through the normal supervised owner process so the new schemas/actions are present in the running service; do not restart during Main’s active presentation.
2. Add an agent-facing chart-context/indicator operation and backtest-input replay read using existing services and explicit saved grants; visible browser range remains client-local.
3. Implement terminal order history, discovered failed/rejected executions, and a richer safe read-only projection of trading state; do not reuse mutating UI readers directly.
4. Agent-facing presentation preview, direct image-provider insertion, asset listing, and formal Project-knowledge linking.
5. Provider entitlements/credentials/subscription approvals: Alpaca Algo Trader Plus for SIP/OPRA; ThetaData for deep OPRA history; Massive Futures for futures, plus commercial redistribution terms. No paid signup executed.
6. Corporate-action ingestion/application and a versioned retail cost/fee assumption source.
7. Substantial strategy work: composed-strategy registration/optimization semantics/posture, portfolio optimization and remaining parameter contract gaps. Keep individual bots, composed strategies, portfolios, Confidence Count, Basic Perfect, Optimizer and Forecast qualification distinct.
8. Optional Hermes/provider upgrades or config beyond the confirmed web extraction fix; no Hermes internals changed.

### 3. Conversation and runtime findings with recommended next repair sequence

1. **Canonical resume contract mismatch (critical):** frontend still consumes legacy `inflight` and ignores canonical `pending`, `queue_held`, `display_messages` from `session.resume`; reload mid-stream drops queued bubbles and partial text.
2. **Timestamp-based history reconciliation (high):** valid queued local prompts disappear when a newer assistant row arrives; replace with identity/admission-based reconciliation.
3. **Active-transcript refresh (high):** completion refresh replaces display history and drops compacted archived messages; use existing DISPLAY/lineage history.
4. **Uncertain admission duplicate risk (high):** any submit rejection removes optimistic prompt; retry creates a new UUID after an accepted-but-unacknowledged send; keep ID and resolve receipt before retry.
5. **Unbound `message.complete` (high/medium):** queued cancellation or stale completion clears the foreground stream/busy state; bind events to active admission/turn.
6. **Stop does not hold native queue (medium):** `session.interrupt` omits `hold_queue: true`; queued work immediately starts.
7. **Image gap (medium):** image-only send disabled, optimistic bubbles omit images, history `@image:` references render literally, staging is connection-local.
8. **Status/presentation gaps (medium):** tool start/status events are not surfaced; Project identity is not in Hermes Bot Chat identity by documented contract.

**Proposed sequence:** (1) canonical resume/contract fidelity plus display-history refresh; (2) identity-based pending/history reconciliation and admission-bound events; (3) uncertain-send receipt resolution and Stop queue-hold; (4) explicit attachment persistence/rendering and image-only send; (5) truthful tool/progress status presentation; (6) contract-fidelity regression tests for each path before runtime changes. All require later approval; none were applied in this pass.
