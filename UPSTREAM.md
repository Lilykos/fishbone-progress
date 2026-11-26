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
| `client/questions.tsx` | A question's option rows are selectable (a `radio` choosing the answer, `aria-checked`, Copy kept) and the answer area below them is Orca's `AnswerFlow` (`client/send-answer.tsx`): one primary **Record answer**, and an own-words field. The old one-line **Send** button beside each option is gone | Orca records the answer durably before typing it, with one primary action (#47) |
| `shared/events.ts` | `question.answer` gains an optional `source` (`panel` or `agent`); `question.update` gains an optional `delivery` (`state` `accepted` or `failed`, with a `reason`); `MAX_ANSWER_CHARS = 500`. No new event types, so a 1.0.0 reader still loads a newer file instead of reporting a bad line | The log is a saved format: answers now record who recorded them and how typing them into the terminal went, additively (#47) |
| `shared/dashboard.ts` | `Question.answer` gains `source`, `delivery` and `acknowledgedAt`; a repeated answer keeps the first recording, an agent's confirmation of a panel answer sets `acknowledgedAt`, and a conflicting answer is kept out and reported as a file issue | Saved, delivered and acknowledged stay distinct, and no answer is silently overwritten (#47) |
| `shared/show.ts` | An answered question recorded in the panel and not yet confirmed ends with `(recorded in the panel; confirm it with: question answer Q1 A)`; a free-text choice is quoted and shell-escaped there (`pasteable`), so the suggested command can be pasted as it is | The agent has to know which answers still need its acknowledgment, and be able to run the hint (#47) |
| `server/cli.ts` (`question answer`) | The record/acknowledge/no-op/conflict decision moved into an exported `planAnswer` shared with the worker's record route; the panel's answer is acknowledged or refused, never overwritten; a repeat appends nothing; free text is capped at `MAX_ANSWER_CHARS`. `CliOptions.answerFrom` is the worker's internal "panel" marker | One decision, two callers: the panel and the agent cannot disagree (#47) |
| `server/progress-file.ts` | `appendProgress`'s `write` may return no event, in which case nothing is appended and no saved copy is written | A repeated answer records nothing (#47) |
| `client/messages.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` | Answering messages: Record answer, own words, saved, delivering, delivered, waiting for the agent, acknowledged, retry, conflict/replace, and why there is no terminal | Both languages, for the states in #47 |
| `README.md`, `OVERVIEW.md` | Rewritten for Orca, keeping upstream's description of the dashboard; the changelog starts at the port's 1.0.0 | What's New reads the changelog |
| `package.json` | Name `orca-progress`, version 1.0.0, Orca scripts and dev dependencies | The port's own package |
| `server/whats-new.test.ts` | Its two release-history tests read upstream's README, kept verbatim as `test-support/upstream-README.md` | The port's README has its own changelog |
| `client/lifecycle.test.ts` | New test for the skill banner's folder names | Follows the change above |
| `server/progress.test.ts` | The same renames; the env, launcher and skill tests rewritten for Orca's lookups; new tests for the session-id fallback, `ORCA_PROGRESS_AGENT_CWD`, `current`, and leaving Paseo's skill links alone | Follows the changes above |
| `server/open.ts` | Binary media pieces are 512 KiB and inline images stop at 720 KiB; sub-megabyte preview errors use KiB wording | Orca caps panel RPC replies at 1 MiB |
| `client/attachments.tsx`, `client/preview.tsx`, `client/dialog-stack.tsx`, `client/messages.ts`, `client/locales/*.ts` | Oversized image errors offer an explicit, click-only **Open in Orca** action through the worker's validated `adapter.open-file` route | Large images remain reviewable without overrunning the panel transport |
| `server/progress.test.ts`, `client/preview.test.ts`, `client/pieces.test.ts`, `client/dialog-stack.test.ts`, `adapter/e2e.test.ts` | Verify media size and encoded envelope bounds, file-change errors, default-app fallback preservation, click-to-worker routing, and the fake panel's reply budget | Protects the actual JSON reply shape and loading behavior |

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
| `client/send-answer.tsx`, `client/orca-workspace.ts` | `AnswerFlow`: the panel's answer area. One primary **Record answer** saves the choice (an option or the user's own words) through the worker, then asks the worker to type it into the terminal of the agent that asked (the log's `by` on `question.ask`, matched to a live Orca session). Saved, delivering, delivered (Orca accepted the text) and acknowledged (the agent ran `question answer`) are shown apart, a failed delivery keeps its reason and can be retried, and a closed asking agent is explained instead of being replaced by another terminal. The panel only names the question and the choice; the worker validates it and builds upstream's reply from the log, with control characters dropped | Orca can record and answer durably, and never claims the agent acted from input acceptance (#47) |
| Worker `adapter.record-answer`, `adapter.deliver-answer`, `adapter.answer-target` | Recording validates the question is open in the resolved workspace and the option exists, appends under the progress-file lock (a repeat is a no-op, a different answer a conflict; a second, deliberate panel click replaces the panel's own answer), then delivery types the log's reply into the asking agent's terminal once and records `accepted`/`failed`. Delivery is limited to answers the panel recorded and runs one at a time per workspace and question, so the panel and the status-bar popover cannot both type; the delivery is recorded only against the very answer that was typed. `adapter.answer-target` says why there is no terminal (`not_open`, `no_session`, `asker_gone`) and never targets another agent's | The worker trusts nothing the panel sends, and answers survive a restart (#47) |
| Worker `adapter.open-file`, `adapter.read-page` | A local Markdown link opens in an Orca editor tab; an HTML page opens in the panel's preview, a frame sandboxed to `allow-scripts` (scripts run; no storage, dialogs, popups, forms or network), as Paseo's preview does. Both only for files inside the focused workspace, links resolved |
| `src/worker.ts` hook | `agent.launch.before` sets `ORCA_PROGRESS_AGENT_CWD` to the workspace an agent starts in, as Paseo sets `PASEO_AGENT_CWD` itself |
| `server/skillshare.ts`, `server/skillshare.test.ts`, `client/lifecycle.test.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` | The skill through skillshare's CLI: status from `skillshare status`/`list` plus read-only `diff --json -g` for actionable `orca-progress` sync drift. Repair syncs current source content without reinstalling; source updates still install then sync (never `--force`), and failures remain retryable. The repair notice covers both source updates and target sync. Only skillshare's CLI is read, never its files |
| `scripts/build.mjs` | Builds `dist/` (committed, since Orca installs from Git without a build) |
