# Verification Impact

Follow potential consequences of a change and distinguish them from test failures.

## How it works

A failing test leads to its directly associated implementation. From an implementation, follow incoming dependencies to its consumers. Related tests can be shown beside a consumer without adding a step. Shared membership alone does not extend a failure.

Tests shows the selection independently of the complete file inventory. Expand All test files to search by path. Failed cases appear before runner details. A single failing file can contain multiple failed cases.

## Source

- [cf_pytest_reporter.py](../../graph-ui/server/cf_pytest_reporter.py) Emits pytest outcomes for selected test cases.
- [node-reporter.mjs](../../graph-ui/server/node-reporter.mjs) Streams Node test case results with the test filename and source position.
- [test-reporter.mjs](../../graph-ui/server/test-reporter.mjs) Forwards individual Vitest and Playwright outcomes through the runner event stream.
- [test-runner.mjs](../../graph-ui/server/test-runner.mjs) Dispatches explicit test paths to installed runners and reports completed cases and incomplete executions.
- [GraphCanvas.tsx](../../graph-ui/src/codeforest/GraphCanvas.tsx) Draws distinct rings for observed verification and possible downstream impact.
- [ImpactPanel.tsx](../../graph-ui/src/codeforest/ImpactPanel.tsx) Explains dependency paths, depth counts, affected Entities and associated test files.
- [TestsView.tsx](../../graph-ui/src/codeforest/TestsView.tsx) Keeps regression test selection separate from implementation checks and presents observed results.
- [relationships.ts](../../graph-ui/src/codeforest/relationships.ts) Traverses reverse dependencies from implementations and direct failure associations while keeping contextual tests outside hop counts.
- [useSignals.ts](../../graph-ui/src/codeforest/useSignals.ts) Consumes runner events, updates per-file results and invalidates affected evidence after Git changes.
- [verification.ts](../../graph-ui/src/codeforest/verification.ts) Projects actual test evidence through direct associations and marks evidence stale when related files change.

## Relationships

[Relationship Exploration](relationship-exploration.md) computes the shortest paths. [Change Review](change-review.md) invalidates prior evidence after edits.

## Important interfaces

runTests dispatches the checked files to their existing runners. useSignals receives case reports. buildVerificationProjection associates results. pathTo explains the selected consumer.

## Verification

Run a checked test. Click a failing case and extend the range one step. Confirm the actual assertion and path. An amber consumer may also have passing tests.

- [relationships.test.ts](../../graph-ui/src/codeforest/relationships.test.ts) Verifies that overlapping failures reach each consumer once and preserve independent test evidence.
