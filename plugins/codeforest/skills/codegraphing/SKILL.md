---
name: codegraphing
description: Maintain CodeGraph feature groups and file-specific Entity and Relationship headers for new or edited source. Use for a single file, Git changes, or an optional repository-wide tagging audit with CodeForest.
---

# CodeGraph

An Entity is a stable feature a person can look up. Its adjacent Relationship states exactly what this file contributes. The repository owns those declarations and its Wiki. CodeGraph supplies structural evidence. Native file navigation, Git and supported tests also work on untagged repositories.

## Maintain the architectural layer

1. Inspect existing Entities, categories and Wiki pages before naming a new group. Reuse a real feature name; do not create a group from a folder, framework, language or coincidence.
2. When organizing an existing repository, keep one Markdown page per meaningful Entity. Its first heading must match the Entity name exactly. Link only files and tests with evidence of that feature responsibility.
3. In first-party source, keep the leading adjacent `Entity:` and `Relationship:` pair truthful. Describe the feature contribution, not a file's location or structural callers.
4. Treat these pairs as authored membership. Use CBM for separate structural evidence such as functions, classes, imports, calls, tests and dependency paths. A call edge alone does not add Entity membership.
5. When code changes, update only the affected pair, Markdown page and real test relationships. Leave generated files, dependencies, secrets, untagged upstream code and unrelated history alone. Validate changed knowledge and review the actual Git diff.

## Find the relevant files

Identify the Git worktree root. Use native Codebase Memory as the repository permits. Read source, callers, tests and existing documentation before interpreting ownership. Pass the absolute worktree as `repo` to the CodeForest MCP tools.

- For routine work, call `validate_knowledge` with `scope: "changed"` before and after implementation. Review every new, edited or renamed first-party source file in the authorized change. Report unrelated existing changes separately.
- To inspect checked paths, use `scope: "selected"` with the active `view` or an explicit `files` list. For one file pass its repository-relative `file`. Inspect its existing pairs, structural neighbors, test imports and referenced documents. Use `get_file_context`, `search_cbm`, `read_source` and `get_entity` for deeper evidence.
- For a broader audit use `scope: "uncategorized"` or `scope: "all"`. Optional `prefix`, `offset` and `limit` narrow or page the results. A scan is read-only. Obtain explicit scope before a broad rewrite. If the service is unavailable, inspect Git, current headers, project documentation and direct imports.

## Author the meaning

Reuse existing names returned by `list_entities` when the source genuinely serves that capability. Neighboring files and imported tests offer clues. Avoid deriving membership from filenames, shared folders, language, line counts or incidental dependencies. A generic utility may lack evidence for a feature. Leave it uncategorized and explain the uncertainty.

Place each pair in the leading comments, after mandatory license, shebang or encoding directives and before executable code. Use the file's comment syntax. For example, a file that owns both responsibilities could begin with

```ts
// Entity: Relationship Exploration
// Relationship: Calculates incoming and outgoing file distances for the range controls.
// Entity: Verification Impact
// Relationship: Traces consumers of implementations directly associated with a failed test.
```

Use `#` in Python. Keep pairs adjacent. Give each feature one concrete present-tense sentence per file. Preserve accurate existing pairs. Add a second pair only for a distinct responsibility. Remove stale declarations when their implementation leaves the file. Check corresponding tests. Leave generated bundles, dependencies, secrets, ignored paths and unmodified upstream code alone. Respect repository rules on which sources can carry comments.

## Connect the Wiki and verify

For a new feature in a tagged repository, maintain a single `docs/entities/<slug>.md` page whose first heading is the exact Entity name. Explain the feature's purpose and link real code and tests with relative paths. Review overlap when a file changes owners. Keep plans, temporary work and agent messages out of the Wiki.

Recheck changed headers, file contexts, Wiki links and Git differences. Separate missing or malformed pairs from the agent's semantic review. Check relevant files and test paths through `focus_files`, then verify `get_selection`. Never treat a check as permission to edit. Report actual runner evidence separately from potential impact.
