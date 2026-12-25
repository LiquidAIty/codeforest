# Change Review

Compare proposed files with the working tree at a chosen Git revision.

## How it works

Open Diff and choose Start, HEAD, a recent commit or a branch tip. Start keeps the commit from the proposal, including changes committed later. Earlier edits are identified by path. Git cannot establish who made them.

Plan groups the proposed files by Entity. Changes includes untracked, staged, modified, renamed and deleted files. Compare shows their union. Files without a category appear under Uncategorized. Click a filename for the line diff. Click a count to frame that group and use Impact to follow its consumers.

Dashed purple marks unchanged targets. Cyan marks matched changes and amber marks changes outside the proposal. An outer red or green ring shows associated verification. The Verification count uses test files. Tests shows individual cases. CodeGraph header review is below this comparison.

Changes shows every eligible Git path. Compare combines planned and changed paths. Earlier edits are grouped separately and do not count as newly unexpected work. Generated paths and metadata have their own groups. Select Test files to inspect reported file outcomes. Git alone cannot identify the person responsible for an edit.

## Source

- [review.ts](../../graph-ui/src/codeforest/review.ts) Matches planned paths, including renames, to a Git baseline.
- [codeforest-api.mjs](../../graph-ui/server/codeforest-api.mjs) Serves comparisons and before and after text.
- [codegraph.mjs](../../graph-ui/server/codegraph.mjs) Reports missing and malformed pairs and returns neighboring evidence for changed, checked or repository-wide source files.
- [git-tools.mjs](../../graph-ui/server/git-tools.mjs) Reads Git status and differences while withholding ignored and private paths.
- [ChangesView.tsx](../../graph-ui/src/codeforest/ChangesView.tsx) Displays actual worktree differences and recent Git history without changing the index.
- [CodeForestApp.tsx](../../graph-ui/src/codeforest/CodeForestApp.tsx) Compares the proposal against Git changes and flags changed source headers for review.
- [Inspector.tsx](../../graph-ui/src/codeforest/Inspector.tsx) Loads the selected file's working diff when its Git stamp changes.
- [useSignals.ts](../../graph-ui/src/codeforest/useSignals.ts) Observes Git changes and signals newly changed paths to the open graph.

## Relationships

[CodeGraph](codegraph.md) supplies the feature names. [Source Editing](source-editing.md) writes only when the user explicitly saves.

## Important interfaces

gitStatus reads index and working tree status. gitDiff reads one eligible path. scanCodeGraph supplies nearby evidence for an agent to evaluate.

## Verification

Compare a changed checked file with an unrelated edit. Earlier changes may have another author. A checkbox never stages or discards a file.

- [entity-discovery.test.mjs](../../graph-ui/tests/scaffold/entity-discovery.test.mjs) Checks staged, untracked and deleted paths against the graph's ignore policy.

- [comparison.test.mjs](../../graph-ui/tests/scaffold/comparison.test.mjs) Exercises a real Git history and the one-shot review.
- [review.test.ts](../../graph-ui/src/codeforest/review.test.ts) Keeps tests and edits independent.
