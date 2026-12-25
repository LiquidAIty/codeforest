# Entity Wiki

Read the architecture in independent Markdown chapters.

## How it works

Select a gold Entity to see its relationships, then choose Open Markdown to read its page. Book follows the index first, then other chapters in stable order. Follow a source link or select Edit to change only this chapter.

Choose Page to read one entry or Book to browse chapters. Pull Edit to open the workspace editor. Implementation, tests and related documents have separate lists. Retry a failed chapter directly. An empty search result during a failed read does not establish absence.

## Source

- [editor.mjs](../../graph-ui/server/editor.mjs) Creates one validated repository Markdown page and resolves safe local images.
- [knowledge.mjs](../../graph-ui/server/knowledge.mjs) Matches each feature to a canonical Markdown heading and resolves repository-relative references.
- [CodeForestApp.tsx](../../graph-ui/src/codeforest/CodeForestApp.tsx) Opens the matching chapter when a document or Entity is selected and follows its source links.
- [DocsView.tsx](../../graph-ui/src/codeforest/DocsView.tsx) Displays the Markdown catalog and resolved Entity links for callers of the original document browser.
- [RepositoryEditor.tsx](../../graph-ui/src/codeforest/RepositoryEditor.tsx) Edits a single Markdown chapter and optionally shows its live rendered text.
- [Wiki.tsx](../../graph-ui/src/codeforest/Wiki.tsx) Orders repository chapters, renders safe Markdown and opens each chapter as its own editable file.

## Relationships

[CodeGraph](codegraph.md) connects a chapter to its files. [Source Editing](source-editing.md) maintains its Markdown draft.

## Important interfaces

A page under docs/entities has a first heading equal to its feature name. createPage checks its name and location. Wiki resolves relative links from the current document.

## Verification

Follow a relative link from one chapter to another and back into source. Duplicate headings or missing references require review.

- [repository-editor.test.mjs](../../graph-ui/tests/scaffold/repository-editor.test.mjs) Verifies page creation, title validation, and read protection for repository documents.
