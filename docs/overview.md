# CodeForest Overview

The graph shows the code that implements this workspace. Gold nodes are Markdown chapters. Green nodes represent code. Click a file to inspect it, hover to follow an arrow, and double-click to frame its neighbors.

## How does the graph work?

Start with [Relationship Exploration](entities/relationship-exploration.md). Open [GraphCanvas](../graph-ui/src/codeforest/GraphCanvas.tsx), then choose Structure to see its indexed functions. Drag to orbit, Shift-drag to pan and scroll to zoom. The compass has Top, Side, Fit and two zoom controls.

## How are features discovered?

Open [CodeGraph](entities/codegraph.md) and [the header scanner](../graph-ui/server/codegraph.mjs). Every pair of comments describes a feature and that file’s contribution. Two pairs still describe one file.

## What could a change affect?

Select [the traversal implementation](../graph-ui/src/codeforest/relationships.ts). In Graph → Range choose Possible impact. Move the upper grip to reveal more consumers. [The tests](../graph-ui/src/codeforest/relationships.test.ts) cover overlapping paths. Read [Verification Impact](entities/verification-impact.md) for the difference between observed failures and potential impact.

## How does an agent use it?

Ask the coding agent to find a definition in native CodeGraph, check the relevant files, and explain them in chat. Compare its checks with Git under Diff. Ask it to run relevant tests, then select the associated file to inspect evidence. [Agent Integration](entities/agent-integration.md) explains the calls.

## How do I open my own project?

Use the hex and open Settings. Choose a Git folder, verify the resolved path and open the repository. Untagged projects start with their eligible files. Add CodeGraph pairs incrementally with the agent as you change files. Return using CodeForest example.
