# Upstream

Orca Progress is a port of **Paseo Progress** by Steve Castaneda, MIT licensed.

| | |
|---|---|
| Repository | https://github.com/stevecastaneda/paseo-plugins |
| Path | `progress/` (plus `test-support/client-harness.mjs` and `.d.mts`) |
| Commit | `5929e52b33d1db98ddf4cd88686696308320ee17` (2026-11-13) |
| Version | 1.14.7 (`@stevecastaneda/paseo-progress`) |
| Vendored verbatim in | `c221fdba0592241f0278f4d5a45581c350ca5402` |

Everything Orca-specific is a later commit, so this shows every change made to upstream's files:

```sh
git diff c221fdb -- client server shared skills index.client.tsx index.server.ts
```

## Changed upstream files

| File | Change | Why |
|---|---|---|
| `client/*.test.ts` | `../../test-support/` → `../test-support/` | Upstream sits one folder deeper in its monorepo |
| `server/cli.ts`, `shared/show.ts` | Command `paseo-progress` → `orca-progress`; "Paseo's Settings" → "Orca's Settings"; agent id from `ORCA_PROGRESS_AGENT_ID` or `ORCA_AGENT_SESSION_ID`, workspace from `ORCA_PROGRESS_AGENT_CWD` | Orca names; Orca gives every agent session an id |
| `server/store.ts` | State root `~/.local/state/orca-progress/`; git config key `orca-progress.saveRuns` | Paseo and Orca keep separate logs and settings |
| `server/launcher.ts` | The launcher names the plugin folder it was installed from (Orca's `current` copy for installs) instead of asking `paseo plugin ls` | Orca's CLI doesn't report plugin folders |
| `client/messages.ts`, `client/locales/*.ts` (`questionForYouIn`) | The desktop notification's title, in both languages | The status bar and notifications follow Display → Language (#16) |
| `server/skill.ts`, `shared/rpc.ts`, `client/launcher.tsx`, `client/messages.ts`, `client/locales/*.ts` | With skillshare on the computer, skill status, Install and the start-time repair go through `server/skillshare.ts`; the status carries `manager: "skillshare"` and the banner has its own wording (#1). New test in `client/lifecycle.test.ts` | People who use skillshare get the skill in every agent it manages |
| `server/skill.ts` | The plugin folder is its own (`current` for installs) instead of asking Paseo; skill renamed `orca-progress`; a link counts as "outdated" (and is repointed) only when it leads into a copy of this plugin: a folder whose `orca-plugin.json` has id `progress`, or an earlier version beside Orca's `current` copy (#9). The skill tests' fake copies get that manifest | As above; the shared name let upstream's relinking repoint Paseo's own `paseo-progress` skill links |
| `skills/paseo-progress/` → `skills/orca-progress/SKILL.md` | Renamed. Kept word for word except: name, description and title; the Progress-tools block (ToolSearch, MCP tool names, tool/flag mapping) replaced by one line on the command; the subagent prompt uses the command only; a line for Orca workers in other worktrees; "Paseo" → "Orca" | Orca agents have only the command; the shared name let upstream's relinking repoint Paseo's own skill links |
| `server/paths.ts`, `shared/events.ts`, `shared/question-modes.ts`, `server/open.ts` | Comments only | Orca names |
| `shared/attachments.ts` | A PDF counts as a page (`isPage`) and never previews (`canPreview`); `showsPdfs` is false, so no PDF file panel or tab button. A PDF's row opens it in Orca's own viewer | Orca's plugin frames block the `blob:` frame upstream draws a PDF in |
| `server/dashboard.ts` | Picking a history folder saves the current run there at once (new test in `server/progress.test.ts`) | Otherwise Save to repo looked like it did nothing until the agent's next update |
| `client/deliverables.test.ts`, `client/lifecycle.test.ts`, `server/progress.test.ts` | The PDF tests assert Orca's behavior above (one row link on every platform, no PDF file panel, no preview) | Follows the change above |
| `server/cli.ts` (`deliverable add` help) | HTML deliverables open in the Progress panel's sandboxed preview in Orca | Where they open now |
| `server/cli.ts` (`start`), `skills/orca-progress/SKILL.md` | An ordinary `start` refuses while a run is unfinished, prints what is still open and how to inspect, continue or replace it; `start --replace` is the explicit opt-in, and both runs' events stay in the file (#51). The skill says to continue an open run and only replace when the user asks. `server/tool.ts`'s `progress_start` has no `replace` option because Orca doesn't register agent tools, so that path always refuses an ordinary start over an open run | A second agent must not hide work in progress from the dashboard |
| `server/tool.test.ts` | Command-name renames; the SDK test asserts tools are `unsupported` in Orca | `server/tool.ts` itself is unchanged: its own `"defineAgentTool" in sdk` check keeps the tools off |
| `client/launcher.tsx`, `client/panel.tsx` | `paseo-progress` → `orca-progress` in the empty state's example and the skill banner's folder names | Orca names |
| `client/locales/en.ts`, `client/locales/zh-CN.ts` | Setup and language copy: `paseo-progress` → `orca-progress`, Paseo → Orca (the Paseo-tools strings, which Orca never shows, are unchanged) | Orca names |
| `client/questions.tsx` | One line: a **Send** button (`client/send-answer.tsx`) beside each option's Copy button | Orca can type the reply into the agent's terminal |
| `README.md`, `OVERVIEW.md` | Rewritten for Orca, keeping upstream's description of the dashboard; the changelog starts at the port's 1.0.0 | What's New reads the changelog |
| `package.json` | Name `orca-progress`, version 1.0.0, Orca scripts and dev dependencies | The port's own package |
| `server/whats-new.test.ts` | Its two release-history tests read upstream's README, kept verbatim as `test-support/upstream-README.md` | The port's README has its own changelog |
| `client/lifecycle.test.ts` | New test for the skill banner's folder names | Follows the change above |
| `server/progress.test.ts` | The same renames; the env, launcher and skill tests rewritten for Orca's lookups; new tests for the session-id fallback, `ORCA_PROGRESS_AGENT_CWD`, `current`, and leaving Paseo's skill links alone | Follows the changes above |
| `server/open.ts` | Binary media pieces are 512 KiB and inline images stop at 720 KiB; sub-megabyte preview errors use KiB wording | Orca caps panel RPC replies at 1 MiB |
| `client/attachments.tsx`, `client/preview.tsx`, `client/dialog-stack.tsx`, `client/messages.ts`, `client/locales/*.ts` | Oversized image errors offer an explicit, click-only **Open in Orca** action through the worker's validated `adapter.open-file` route | Large images remain reviewable without overrunning the panel transport |
| `server/progress.test.ts`, `client/preview.test.ts`, `client/pieces.test.ts`, `client/dialog-stack.test.ts`, `adapter/e2e.test.ts` | Verify media size and encoded envelope bounds, file-change errors, default-app fallback preservation, click-to-worker routing, and the fake panel's reply budget | Protects the actual JSON reply shape and loading behavior |
| `client/panel.tsx` | The ticket list has a search field and Working/Waiting/Blocked/All filters with counts, an empty result that names the search and offers Clear, and a fold row that describes the filtered list. `TicketList` takes the per-workspace view instead of an `onOpen` callback and is exported for its test; the open ticket now comes from that view, so it survives polling and a return to the workspace, and starts over with a new run because ids such as `Ticket 01` are reused | Ticket search and filters (#56) without losing the current selection |
| `client/messages.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` | Six strings appended for the ticket search, the All filter, Clear, Clear's accessibility label, the empty-filter message and the filter group's label | Same (#56) |
| `client/ticket-filters.test.ts` | New tests for the search, the filter categories and counts, folding under a filter, the per-workspace view across a poll, a remount and a new run, the toggle buttons and their group, the empty state and the panel's ticket list | Same (#56) |
| `server/store.ts`, `server/dashboard.ts`, `shared/rpc.ts`, `client/history.tsx`, `client/messages.ts`, `client/locales/*.ts`, `client/panel.tsx` | Each attempted save of the run records whether it wrote the file, when, and a stable problem name (`folderUnusable` for a link/file step, `writeFailed` for the file itself) beside the working files; `progress.get` carries it as plain JSON (`lastSave`) and the Save to repo row shows it with an alert and a **Retry** that re-saves the same folder (#58). A failed save is recorded, never thrown, so an agent's command still succeeds. The row says the choice covers every worktree of the repo, and the picker offers `progress-history/` as one-press suggestion while folder rows still only navigate | The panel claimed only the setting, not the save; save failures were silent |
| `server/history.test.ts`, `client/history.test.ts` | Save result succeeds/blocks/writes-fails, retry recovery, no repo write before the user picks, stop keeping written files, repo-wide setting across a linked worktree; row destination/scope/last-save/failure/Retry, picker suggestion vs browsing | Protects the approved behavior above |
| `shared/dashboard.ts` | A ticket records `lastUpdateAt` from its add, from any `ticket.update` (even one that sets the same status and stage again) and from `activity.add --ticket`; a working ticket past its estimate with no such update becomes a `reporting` gap instead of an `overdue` stuck item, and `stuck` keeps only blocked tickets and flagged blockers; a later ticket change or activity entry clears an older `ticker`, so “Now: …” cannot outlive the work it describes; `livenessOf` keeps a stale run stalled even while an agent runs | Active work, user waits, blockers and stale reporting are told apart, and a same-value resume counts as a sign of life (#48) |
| `shared/show.ts` | Prints a “No recent Progress update” section (last update and the ticket's estimate) instead of describing it as stuck | Same (#48) |
| `client/panel.tsx` | A ticket row shows the activity of the agent recorded on it (`Agent working`, `Waiting for your permission`, `Agent idle`, `Agent unavailable`, from Orca's agent snapshot) apart from its last Progress update, and reads “No Progress update for …” once that is older than the estimate; the row's status icon spins only for that ticket's own working agent, falling back to the workspace when no agent is recorded. `TicketRow` is exported for its test | An unrelated running agent no longer implies the ticket's owner is working; inactivity is uncertainty, not a blocker (#48) |
| `client/spinner.tsx` | `AgentActivityIcon` and `agentActivityLabel` draw and name the four agent activities | Same (#48) |
| `client/messages.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` | Six strings for agent activity and the quiet-reporting line; the two overdue strings are gone with the overdue stuck kind | Same (#48) |
| `client/pill-popover.tsx` | One line: the overdue aside is gone with the overdue stuck kind | Same (#48) |
| `client/ticket-filters.test.ts` | The panel ticket-list fixture carries an empty `reporting` list | Follows the dashboard shape above (#48) |
| `server/progress.test.ts` | Boundary, cache, liveness and `show` tests follow the reporting gap instead of the overdue stuck item, and cover a same-value update as a heartbeat | Same (#48) |
| `shared/reporting.test.ts`, `client/agent-activity.test.ts` | New tests for heartbeats, quiet gaps and their exact boundary, finished runs, blockers, ticker supersession, stale-first liveness, the text output, and the panel row's agent activity | Protects the approved behavior above (#48) |
| `shared/dashboard.ts` (`livenessOf`) | Run-level liveness is owner-aware: “possibly stalled” only when the run is stale **and** no working ticket's recorded agent is running; a silent run whose ticket agent still runs reads as working, and another agent in the workspace is never consulted. The panel passes that from `adapter/client-core.ts`'s `anyOwnerRunning`, not the workspace snapshot. While a working ticket's first agent poll is still pending the run holds `paused`, so an unanswered poll is not read as a stall either. Runs whose working tickets carry no recorded agent id (a hand-run CLI with no agent session) therefore no longer read “running” from the workspace's agent: stale reads stalled, by the owner's rule | The owner decided the stall warning must follow the tickets' own agents, not any agent in the workspace (#48 fix rounds 1 and 2) |
| `client/panel.tsx` | The first agent poll is no longer read as “Agent unavailable”: until Orca answers, the row shows no agent line and the neutral spinner (`useAgentQuery().pending`); run liveness comes from the working tickets' agent snapshots via `useAgentQueries`, and any still-pending owner poll keeps the run's state neutral | A pending answer is neither a missing session nor a stall (#48 fix rounds 1 and 2) |
| `client/spinner.tsx` | `HollowDot`: the idle agent state is a hollow muted ring instead of the working dot | The idle glyph was visually the same as a working one (#48 fix round 1, review minor 8) |
| `skills/orca-progress/SKILL.md` | A self-contained “Signs of life” paragraph: touching a ticket (`ticket update`, even with the same values, or `activity add --ticket`) restarts its freshness clock, a coordinator touches running tickets after a pause, and `ticker set` goes after the activity it summarizes. Every example is complete and runnable as written: `ticket update T03 --status working --stage Build` (the CLI rejects a bare id) and `activity add "Resumed after the pause" --ticket T03`. The “past its estimate turns stuck” bullet now says “No Progress update for …” and that the estimate should not be inflated to silence it | Agents (and coordinators) need to know what counts as a heartbeat, and the old line contradicted the approved behavior (#48 fix round 1, review minors 5 and 7b) |

## Upstream files left out

| File | Why |
|---|---|
| `paseo-plugin.json` | Paseo's manifest; `orca-plugin.json` replaces it |
| `images/` | Screenshots of Paseo's UI |
| `scripts/windows-check.mjs` | Checks how the launcher finds Paseo's `.cmd` on Windows; the Orca launcher names its folder instead |
| `server/tool.test.ts`: "the skill loads every tool in one search" | Tests the skill's ToolSearch block for Paseo's agent tools, which Orca can't provide (the Orca skill drops that block) |

## Added for Orca

| File | What |
|---|---|
| `orca-plugin.json` | Orca manifest: worker, the Progress panel, the Open Progress command, the Progress status bar item, the `workspace.changed` event and `agent.launch.before` hook, settings (`questions.mode`, `display.language`, `notifications.questions`), capabilities |
| `adapter/` | A local package named `@getpaseo/plugin`: Orca stand-ins for the SDK members upstream imports. Written for Orca, not copied from Paseo's SDK |
| `src/worker.ts` | Orca worker entry: runs upstream `index.server.ts` through `adapter/server.ts` |
| `adapter/client.tsx`, `adapter/client-core.ts` | Client hooks and types over an Orca panel's `orca`: RPCs, settings, the focused workspace, workspace and agent snapshots (answered by the worker's `adapter.workspace` / `adapter.agent`), theme colors as `--orca-*` variables |
| `adapter/ui.tsx`, `adapter/icons.ts` | The UI kit upstream imports (Icon, Modal, Markdown, ScrollView, toasts, copyText, settings rows, Loading, DocumentFrame) in react-native-web with Orca colors. Markdown is rendered with `marked` and sanitized with DOMPurify; link presses preserve web URLs, open local files without query/fragment suffixes, handle same-document heading links within their own rendered document, and explain unsupported line jumps. The icon registry includes every icon returned by `shared/attachments.ts` |
| `test-support/tsx-hooks.mjs`, `register-tsx.mjs`, `dom.ts` | Lets `node --test` load `.tsx` and react-native-web under jsdom for the adapter's UI tests |
| `adapter/host.tsx` | Implements Paseo's PluginClientContext in the Orca panel: draws upstream's panel for the focused workspace, its composer pills as a strip above it, and its settings screen as a modal. `client.paseo`'s directory lists are re-delivered as polled snapshots; chat-row contributions are accepted and draw nothing |
| `panel/index.html`, `panel/main.tsx`, `panel/app.js` | The Orca HTML panel and its committed bundle (React, react-native-web) |
| `src/open-panel.ts` | "Open Progress" in Orca's palette: asks Orca's CLI to show the panel (workers can't open panels) |
| `adapter/e2e.test.ts` | Headless end to end: the command writes a run, the bundled worker serves it, upstream's client draws it |
| `test-support/orca-transport.ts` | Fake-panel JSON round trip that enforces Orca's 1 MiB `{ output: value }` reply budget |
| `src/attention.ts` | Paseo's composer pills outside the panel: a status bar item for the focused workspace and a desktop notification per new question, in upstream's words |
| `client/send-answer.tsx`, `client/orca-workspace.ts` | **Send** types an option's reply into the terminal of the agent that asked (the log's `by` on `question.ask`, matched to a live Orca session) and presses Enter. The panel only names the question and option; the worker checks the option and builds upstream's reply from the log, with control characters dropped |
| Worker `adapter.open-file`, `adapter.read-page` | A local Markdown link opens in an Orca editor tab; an HTML page opens in the panel's preview, a frame sandboxed to `allow-scripts` (scripts run; no storage, dialogs, popups, forms or network), as Paseo's preview does. Both only for files inside the focused workspace, links resolved |
| `src/worker.ts` hook | `agent.launch.before` sets `ORCA_PROGRESS_AGENT_CWD` to the workspace an agent starts in, as Paseo sets `PASEO_AGENT_CWD` itself |
| `server/skillshare.ts`, `server/skillshare.test.ts`, `client/lifecycle.test.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` | The skill through skillshare's CLI: status from `skillshare status`/`list` plus read-only `diff --json -g` for actionable `orca-progress` sync drift. Repair syncs current source content without reinstalling; source updates still install then sync (never `--force`), and failures remain retryable. The repair notice covers both source updates and target sync. Only skillshare's CLI is read, never its files |
| `client/ticket-filter.ts`, `client/ticket-filters.tsx` | The ticket list's search and status filters: title/id matching, the waiting/blocked reading shared/dashboard.ts already uses, per-filter counts, the filtered fold, and the search/filter/open ticket kept per workspace and per run (`run.startedAt`), so a new run never reopens a reused id or starts filtered; the filters are a labelled `role="group"` of `aria-pressed` buttons, not tabs. Drawn by the filter bar and the empty-result row | Client-side only (#56): no RPC, event or `shared/dashboard.ts` change |
| `scripts/build.mjs` | Builds `dist/` (committed, since Orca installs from Git without a build) |
