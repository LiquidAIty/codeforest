# Relationship Exploration

Trace connections without losing the location of the file you are reading.

## How it works

Drag to rotate. Shift-drag or right-drag pans. Scroll to zoom. Hover highlights direct connections. The compass centers the graph. The vertical handles bound the visible neighborhood. Choose the measure under Graph → Range.

Find on graph searches files, Entities and available CodeGraph symbols. Sort by Entity, connections or file type. Color by role or language uses the graph palette in the Inspector. Both range sliders share one traversal. Set Symbols per file to zero to hide symbol overlays. Nodes and Relationships filter the same file graph.

## Source

- [edgeExposure.ts](../../graph-ui/src/codeforest/edgeExposure.ts) Attenuates crowded background links in the projected overview.
- [edgeExposure.test.ts](../../graph-ui/src/codeforest/edgeExposure.test.ts) Checks priority paths and close-up parity.

- [codegraph-session.mjs](../../graph-ui/server/codegraph-session.mjs) Shares the installed CodeGraph session and resolves the exact worktree before structural queries.
- [structural.mjs](../../graph-ui/server/structural.mjs) Retrieves native dependency evidence and computes structural weights for selected files.
- [CodeForestApp.tsx](../../graph-ui/src/codeforest/CodeForestApp.tsx) Keeps the active file, camera history and relationship filters together across Inspector tabs.
- [GraphCanvas.tsx](../../graph-ui/src/codeforest/GraphCanvas.tsx) Projects file positions, arrows and native details using the same orbit camera for picking and navigation.
- [GraphNavigation.tsx](../../graph-ui/src/codeforest/GraphNavigation.tsx) Adapts the LiquidAIty knowledge range handles and five-way compass to the active worktree's relationship distances.
- [GraphPanels.tsx](../../graph-ui/src/codeforest/GraphPanels.tsx) Controls file membership and expands native symbols within the chosen files.
- [fileLayout.ts](../../graph-ui/src/codeforest/fileLayout.ts) Settles file positions in three dimensions using structural springs and Entity anchors.
- [relationships.ts](../../graph-ui/src/codeforest/relationships.ts) Calculates shortest file distances and applies stable strength bounds without changing the graph layout.
- [repositoryGraph.ts](../../graph-ui/src/codeforest/repositoryGraph.ts) Combines directional CodeGraph records into weighted file dependencies while keeping symbol ownership.

## Relationships

[Application Shell](application-shell.md) provides the controls. [Verification Impact](verification-impact.md) reuses these paths.

## Important interfaces

pathways builds directed file adjacency. distances takes the shortest path from any anchor. Strength uses log(1 + weighted evidence) relative to the strongest pair. Imports count twice and calls and other supported dependencies count once. Symbols remain attached to their files.

## Verification

Compare callers and dependencies. Expand a symbol and confirm that file distances stay fixed. An unindexed file has incomplete structural evidence.

- [relationships.test.ts](../../graph-ui/src/codeforest/relationships.test.ts) Checks direction, cycles, multiple anchors, optional references and fixed strength normalization.
