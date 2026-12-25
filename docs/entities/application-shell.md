# Application Shell

Keep the graph visible while reading and editing.

## How it works

The hex controls the Inspector. Expand the glass panel to read, then restore it without changing your previous width. Film settings apply immediately to the panel and optionally the graph.

The hexagon opens the project Inspector. Its tabs are Goal, CLI, Review and Settings. The first tab is always Goal; selecting files and tests fills its Goal draft, with no separate Plan phase. Review combines Changes and Tests as two internal options. The graph is not a tab; it stays the main canvas.

Selecting an ordinary graph node opens a file-only Inspector without the project tab strip. A file has two tabs: **Node** opens first and shows membership, relationships, imports/exports and related tests; **Source** shows the read-only Monaco view (or the rendered Markdown). **Edit** turns the Inspector into the editable source, and returning restores the Node view. The hexagon returns to the project Inspector. Use Left and Right or Home and End to switch project tabs. Click empty graph space to dismiss the Inspector. A small amber mark on Hex# opens the pending local review without changing the camera or file selection.

Goal execution reuses the saved Goal scope as one baseline for Review and its handoff prompt. Review can compare actual Git changes against that scope, flags changed files outside it, and stores manual file flags per repository and Goal. Fit frames the complete loaded graph; Focus frames the selection.

## Source

- [GraphPaperBackground.tsx](../../graph-ui/src/codeforest/GraphPaperBackground.tsx) Draws the graph paper using the selected background and paper intensity.
- [LiquidFilmSettings.tsx](../../graph-ui/src/codeforest/LiquidFilmSettings.tsx) Applies the selected film to the Inspector and optionally to the graph surface.
- [RightGlassDrawer.tsx](../../graph-ui/src/codeforest/RightGlassDrawer.tsx) Positions the movable Inspector above the graph and leaves the canvas navigation accessible.
- [SettingsView.tsx](../../graph-ui/src/codeforest/SettingsView.tsx) Previews the Git root of a folder and exposes live appearance and index controls.
- [WallGrip.tsx](../../graph-ui/src/codeforest/WallGrip.tsx) Restores a collapsed workspace by click, drag or keyboard in the native Harness integration.
- [WorkspaceLayout.tsx](../../graph-ui/src/codeforest/WorkspaceLayout.tsx) Places the file graph and floating Inspector in the same workspace.
- [codeforestPreferences.ts](../../graph-ui/src/codeforest/codeforestPreferences.ts) Stores and validates display settings used by the shared file graph.
- [graphVisualTokens.ts](../../graph-ui/src/codeforest/graphVisualTokens.ts) Supplies the adapted glass panel and grip tokens used by the repository Inspector.
- [graphWorkspaceContract.ts](../../graph-ui/src/codeforest/graphWorkspaceContract.ts) Defines graph paper spacing and viewport limits for shared graph presentation helpers.
- [liquidFilm.ts](../../graph-ui/src/codeforest/liquidFilm.ts) Derives the glass and background colors, reflection and blur from the chosen film.
- [theme.ts](../../graph-ui/src/codeforest/theme.ts) Defines colors and glass tokens for repository files, Entity nodes and Inspector controls.

## Relationships

[Relationship Exploration](relationship-exploration.md) keeps the graph interactive. [Entity Wiki](entity-wiki.md) provides the continuous reading surface.

## Important interfaces

WorkspaceLayout owns panel placement. RightGlassDrawer preserves user geometry. LiquidFilmSettings updates glass variables independently of graph positions.

## Verification

Orbit with the Inspector open, then change the film. The camera should stay put during a style change.
