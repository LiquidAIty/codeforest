# Source Editing

Read and edit a selected file in place inside the glass Inspector.

## How it works

Select a file node to land on its Node dashboard, then choose Source to read the file. Pull Edit left or click it to turn the Inspector into editable Monaco inside the same card. Expand Inspector gives the code its own canvas within CodeForest; it never opens a viewport modal or covers the surrounding application. Use Ctrl+F to find, Ctrl+H to replace and Ctrl+S to save. Unsaved drafts remain in this view while switching files. A changed disk revision prevents an accidental overwrite.

Directly selecting a code node opens a calm Node tab with Entity membership, relationships, imports/exports and related tests. Its Source tab shows the read-only Monaco editor (or rendered Markdown); the explicit Edit action turns that view into editable code. When no node is selected, the Inspector shows the project Goal/CLI/Review/Settings tabs. The editor's save still returns the saved file to the existing graph-store sync path, and the surrounding task history is never cleared by changing selection.

When the worktree watcher reports an external change, a clean Monaco buffer refreshes from disk while preserving cursor and scroll. A dirty buffer is never overwritten and shows a conflict notice. While the active native Goal owns a file in its opening scope, that file is read-only for the human; pausing, stopping, completing or releasing the scope returns the turn. This uses the existing Goal/selection authority, not a new lock service.

The opening CodeForest association records the repository, branch, HEAD, files, tests and Entities once. Later branch movement or selection changes do not rewrite that baseline.

Choose Save and Return to Graph. CodeForest checks the file revision before saving and keeps the draft open if writing fails. After a successful write it updates CodeForest's own `graph.sqlite` with the file hash, Entity relationships and sync state. File content is never copied into SQLite. If the file write succeeds but graph persistence fails, the editor says so explicitly and the next repository reconciliation retries it.

## Source

- [codeforest-api.mjs](../../graph-ui/server/codeforest-api.mjs) Routes editor reads, worktree-bound saves, language requests and safe Markdown image loads.
- [editor-assets.mjs](../../graph-ui/server/editor-assets.mjs) Bundles the installed Monaco editor and requested language workers in memory for both local clients.
- [editor.mjs](../../graph-ui/server/editor.mjs) Reads complete eligible text, detects conflicts and preserves the original encoding and line endings on explicit saves.
- [python-intelligence.py](../../graph-ui/server/python-intelligence.py) Uses isolated Jedi analysis and Python syntax diagnostics without importing or executing the user's source.
- [CodeForestApp.tsx](../../graph-ui/src/codeforest/CodeForestApp.tsx) Keeps the worktree’s unsaved drafts across Inspector tabs and routes structural definitions into the editor.
- [RepositoryEditor.tsx](../../graph-ui/src/codeforest/RepositoryEditor.tsx) Keeps per-file drafts and Monaco undo history in memory until an explicit save or discard.
- [editorSupport.ts](../../graph-ui/src/codeforest/editorSupport.ts) Loads Monaco locally and registers worktree-scoped completions, definitions and diagnostics.
- [graph-store.mjs](../../graph-ui/server/graph-store.mjs) Persists graph Entities, relationships, file hashes and sync status in a separate CodeForest-owned graph database; the web-agent requests database is untouched.

## Relationships

[Change Review](change-review.md) shows Git evidence. [Entity Wiki](entity-wiki.md) uses the same editor for a single chapter.

## Important interfaces

readEditor returns text, encoding and a revision. saveEditor compares it again before replacing a file. Monaco supplies language actions and local import information. Python completion uses Jedi when installed.

## Verification

Use disposable text to test a save. Change the file externally and expect the next save to stop. Binary, excluded and large files are outside this editor.

- [repository-editor.test.mjs](../../graph-ui/tests/scaffold/repository-editor.test.mjs) Exercises conflict rejection and byte preservation on disposable Git worktrees.
