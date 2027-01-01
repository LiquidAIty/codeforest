# CodeGraph

Understand a feature by reading the files that implement it. The gold node is this Markdown page.

## How it works

Each source file has one identity. Consecutive Entity and Relationship comments describe each of its responsibilities. Click a source link below to read the code. Start with the [guided tour](../overview.md) or the [chapter index](index.md).

Entity is CodeForest's category boundary. A file can contribute to more than one Entity, and the first authored Relationship describes that file's responsibility. Membership comes from the kept adjacent pairs, not from filenames or nearby imports.

Entity membership, imports/exports, and CodeGraph context are separate layers. Import edges are directional file links with a positive rest length: they pull connected files without letting them collide. CodeGraph's calls and other measurements remain named context rather than being folded into import arrows.

The file Node view keeps those layers distinct. It shows Entity/Category membership, imports/exports, tests, Git state and CodeGraph relationships as the architecture. A separate CodeGraph section shows only indexed symbol/node and edge facts for that file, with their identifiers and counts. The Goal tab's graph controller owns two small distribution donuts: extensions come from the actual loaded file names and CodeGraph node types from the loaded index. Clicking a bucket toggles the existing graph node filter in every view, and only selected buckets keep their normal color. Toggling a CodeGraph node type also turns on the CodeGraph node overlay when it is Off, so the choice has an immediate visible effect. Entity membership is overlapping rather than a single partition, so the Entity filter stays a checkbox list and is shown open in the graph controller.

Opening a saved graph reads CodeForest's own `graph.sqlite`: inventory, Entities, files, tests, documentation relationships and the graph model are available without enumerating files or asking CBM. `focus_files` resolves existing graph paths directly and accepts an explicit repository file through the same validated saved-file path, which persists it to `graph.sqlite`. CBM is the agent's code-intelligence search tool, not a prerequisite for opening, selecting or navigating the graph. A repository refresh is the explicit path that reads CBM inventory and persists the refreshed graph.

Explicit Entity membership comes from the authored header pairs. A literal Entity name in Markdown is documented context, and a test may gain an Entity association by importing that Entity's source; its own `entities` list remains its authored membership while `inferredEntities` holds the import-derived context. Restoring the removed name mentions and source-to-test associations is regression-tested without collapsing these two kinds of relationship.

On a saved-file change, the existing watcher queues `graph-rail.py` for the changed paths. That Python worker reads the saved bytes and returns file hashes, authored memberships, resolved imports, exports, and test methods. `graph-rail.mjs` passes the current inventory and CodeGraph semantic-index status; `graph-store.mjs` validates persistence and stores the facts in the existing per-worktree `graph.sqlite`. The rail does not create a second graph or database. An unavailable rail is reported as a failed Graph rail event; stale imports and test methods are removed when the saved file no longer contains them.

## Source

- [assessment.mjs](../../graph-ui/server/assessment.mjs) Examines existing annotation metadata and reports gaps without rebuilding CodeGraph.
- [codegraph.mjs](../../graph-ui/server/codegraph.mjs) Validates adjacent header pairs and presents nearby evidence for a coding agent to review.
- [codeforest-api.mjs](../../graph-ui/server/codeforest-api.mjs) Serves repository files, feature descriptions, header scans and structural evidence to the graph.
- [features.mjs](../../graph-ui/server/features.mjs) Assembles the source inventory and per-feature summaries from repository evidence.
- [knowledge.mjs](../../graph-ui/server/knowledge.mjs) Resolves feature membership, file responsibilities, direct test imports and documentation from the selected Git worktree.
- [semantic-index.mjs](../../graph-ui/server/semantic-index.mjs) Maintains in-memory lookups between files, tests, documentation and feature groups.
- [CodeForestApp.tsx](../../graph-ui/src/codeforest/CodeForestApp.tsx) Combines curated and untagged files in one graph and exposes source header review.
- [FilesView.tsx](../../graph-ui/src/codeforest/FilesView.tsx) Provides a separate annotated file browser for callers of the original file-list component.
- [Inspector.tsx](../../graph-ui/src/codeforest/Inspector.tsx) Displays source, Entity Wiki pages and file-specific responsibilities for the selected node.
- [SpecView.tsx](../../graph-ui/src/codeforest/SpecView.tsx) Defines the feature summary contract consumed by the Inspector and its standalone summary component.
- [api.ts](../../graph-ui/src/codeforest/api.ts) Binds graph and source requests to the worktree selected in this view.
- [editorSupport.ts](../../graph-ui/src/codeforest/editorSupport.ts) Offers authored feature names and header templates while marking incomplete comment pairs.
- [graphModel.ts](../../graph-ui/src/codeforest/graphModel.ts) Builds authored membership and preserves structural evidence on directed file links.
- [graph-rail.py](../../graph-ui/server/graph-rail.py) Reads saved source bytes to derive membership, import/export and test-method facts with content hashes.
- [graph-rail.mjs](../../graph-ui/server/graph-rail.mjs) Runs the Python worker for changed paths and returns typed effects to the existing service.
- [graph-store.mjs](../../graph-ui/server/graph-store.mjs) Persists and re-opens the authoritative graph facts and relationships in the existing `graph.sqlite`.
- [FileContext.tsx](../../graph-ui/src/codeforest/FileContext.tsx) Places Entity membership and directional imports, exports and related tests before the selected file's source in the Inspector.
- [repositoryGraph.ts](../../graph-ui/src/codeforest/repositoryGraph.ts) Resolves file identities and links the correct Markdown page to each feature.

## Relationships

Use [Change Review](change-review.md) to inspect changed pairs and [Entity Wiki](entity-wiki.md) to read their explanations.

## Important interfaces

inspectHeader reads the source preamble. repositoryGraph joins authored descriptions, test references and Markdown. A test import can associate an existing test with a feature without changing its header.

## Verification

Open a file with two feature pairs. Verify that the same file opens from both groups. A nearby import alone never assigns a feature.

- [graphModel.test.ts](../../graph-ui/src/codeforest/graphModel.test.ts) Checks file membership, documentation links, tests and structural weights.
- [graph-rail.test.mjs](../../graph-ui/tests/scaffold/graph-rail.test.mjs) Checks that the Python worker derives a real saved file hash, verified import target, export name and test method, and that re-running it after an edit replaces stale import/test relationships in `graph.sqlite`.
- [graph-store.test.mjs](../../graph-ui/tests/scaffold/graph-store.test.mjs) Checks Entity/Relationship persistence, deleted-file replacement, document mentions and recovery from a locked or unavailable database.
- [entity-discovery.test.mjs](../../graph-ui/tests/scaffold/entity-discovery.test.mjs) Checks repository discovery, emitted TypeScript import paths, explicit versus inferred test membership and ignore rules.
- [graph-open-without-cbm.test.mjs](../../graph-ui/tests/scaffold/graph-open-without-cbm.test.mjs) Opens a persisted graph and selects a new explicit file in a fresh process with CBM unavailable.
- [cbm-no-auto-index.test.mjs](../../graph-ui/tests/scaffold/cbm-no-auto-index.test.mjs) Proves an unindexed folder is not indexed by opening or searching; only an explicit refresh runs the index.
