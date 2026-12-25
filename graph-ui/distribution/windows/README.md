# CodeForest · Windows preview

This download is an unsigned, portable build of the CodeForest graph and local coding workspace. It does not require a LiquidAIty subscription, a LiquidAIty checkout, a database server or a web account for local repository inspection. Connect only repositories that you trust. Running their tests and enabling an agent can run their code.

## Install

1. On Windows x64, install Git, Node.js 22.13 or later with node:sqlite, and [Codebase Memory](https://github.com/DeusData/codebase-memory-mcp) from their official distributions. The test machine used Node 22.23.2, Git 2.55 and Codebase Memory 0.11.0. Node may report an experimental SQLite warning.
2. Extract the entire ZIP to a writable folder. Keep the app and licenses directories together. No npm install, development checkout or administrative installation is needed.
3. From PowerShell run `.\Start-CodeForest.ps1 -Check`. If Windows blocks the unsigned script, review the package under your organization's normal software approval procedure.
4. Double-click CodeForest.cmd and choose a Git worktree. Alternatively run `.\Start-CodeForest.ps1 -Repository 'D:\src\my-app'`. Add `-NoOpen` to print the local URL without opening a browser. Open the printed URL on the same machine.

The graph uses the installed Codebase Memory provider. Enable its HTTP graph UI on loopback port 9749 according to its documentation for full structural layout. The existing index is reused when present. A missing index is created on the first explicit open. Use Settings to change the selected Git folder. The native code index, file ownership and visibility are independent of any optional coding thread.

## Use

Open the Hex# Inspector. Graph shows the file structure. Select a file for its source or an Entity for its Wiki page. Source editing changes real files when you save. Diff separates the proposed files, Git changes and earlier edits. Verification reports observations from supported local test runners. A test association is not a count of failed test cases. Untagged files are usable. A first-party feature header can look like this.

```ts
// Entity: User preferences
// Relationship: Stores display choices for the signed-in viewer.
```

Use a matching Markdown heading in docs/entities/user-preferences.md. Existing project commands, dependencies and any optional Python installation are yours to manage.

## Optional coding and shared connection

Install the [Codex CLI](https://developers.openai.com/codex/) separately and sign in with your own supported ChatGPT account. A subscription is not a transferable API key. The Codex plugin uses the local workspace MCP; CodeForest does not start, resume or control a Codex App Server conversation. To enroll a trusted worktree for shared-connection features, start once with `.\Start-CodeForest.ps1 -Repository 'D:\src\my-app' -ConnectCoder`.

DeepSeek tasks require the matching DeepSeek Harness session with its CodeForest panel open. Every completed native Goal, whether started locally or remotely, freezes a review handoff (as does a completed DeepSeek task). In any Codex session opened in the same repository, ask it to use CodeForest MCP and pick up the latest completed Goal review; Codex calls the read-only `review_assignment` tool, reviews, and publishes actionable findings with `publish_review_findings`. The authenticated connector returns them in `reviewAssignment.findings` for ChatGPT. Missing baseline, commit, response, scope or test evidence is listed in the handoff rather than guessed. DeepSeek message mode is not offered as read-only execution.

The local workspace and provider bind only to 127.0.0.1 on ports 5288 and 5292. Local coding clients can connect to the workspace MCP URL `http://127.0.0.1:5288/api/codeforest/mcp` and should supply the explicit repository root. This is a local developer tool with source editing and test capabilities. Never forward these ports.

For remote use, an operator must separately configure the shared authenticated LiquidAIty + CodeForest gateway and grant your verified account access to the selected repository. This preview does not include a hosted gateway or a service subscription. Use the existing plugin once, reconnect after a permission change and refresh tools. Check connection_status before sending an instruction. Use Settings → Connections to inspect the live session and frozen handoff. Approved tasks run only on the open DeepSeek Harness session; Codex does not accept remote prompts or Goals and cannot be interrupted by a stale receipt. An accepted status is not a final reply. Retrieve the same request ID with coder_work_status. Never submit an uncertain request a second time.

## Storage and removal

The owner's Git directory contains codeforest/<repository UUID>/requests.sqlite, frozen review handoffs and their findings under reviews/, and test-evidence.jsonl. The database retains the request, local decision, timing, Git baseline, parent and native turn identities, answer and bounded verification records. The native host retains its own history. The user profile's CodeForest/connections folder contains local configuration and credentials. Keep it private. SQLite stores local text, not an encrypted vault. Avoid secrets in prompts, source excerpts, Git patches and replies. See PRIVACY.md.

Revoke remote access at the shared gateway before uninstalling. Locally, use `node app/server/provider.mjs revoke <repository UUID>` for each enrolled repository. Finish active work and close the local workspace. Shared services may still be in use by another application. After the services are no longer in use, sign out of Windows to stop any remaining local processes. Delete just the extracted folder to remove this copy. The uninstaller intentionally leaves Git data, Codex history, Codebase Memory indexes and per-user connection data intact. Do not delete a Git directory to remove application records.

## Troubleshooting

- If 5288 is already occupied, the launcher checks the existing CodeForest service. Close only an installation you recognize and only after completing work. An existing development service can serve a different build.
- A missing Wiki usually means the repository lacks a matching page or header. A cold index can take time. Reopen after the native index reports ready.
- If a connection is unavailable, inspect Settings, account grants and the selected repository. Local-only operation is valid without a shared gateway.
- For missing tests, install the test dependencies for the selected project. For Python intelligence, install Python and Jedi. No model credentials are supplied.
- The platform owner has not authorized a public release of this package. Review THIRD-PARTY.md and licensing requirements before distribution.
