<img src="icon.png" alt="" width="64" height="64">

# Progress for Orca

**A port of [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) by [Steve Castaneda](https://github.com/stevecastaneda) to [Orca](https://github.com/stablyai/orca).** The dashboard, the command and the agent skill are upstream's own code and words, MIT licensed, running in Orca through a small adapter. [UPSTREAM.md](UPSTREAM.md) names the exact upstream commit and every change made to it.

Progress gives each worktree a live dashboard for long agent jobs. Agents record their tickets or steps, along with what's stuck, questions for you and finished work, with the `orca-progress` command. Each change adds one line to the worktree's progress file. That file lives outside the repo, so git never sees it. The **Progress** panel draws the dashboard from that file and updates by itself.

The dashboard shows:

- the run's title, a headline ("2 of 4 tickets done, 5 questions waiting for you, 1 stuck"), a one-line "now" ticker, and when it was last updated
- a "possibly stale" warning after 15 minutes with no update while tickets remain, unless Orca shows an agent in the workspace still running, and never once every ticket is done or skipped or the run is finished
- percent of estimated work done, time done of time estimated (like "1h 30m of 2h"; once everything is done, how long it really took), and a bar with one segment per ticket
- **Stuck:** blocked tickets, working tickets with no update for longer than their estimate, and blockers the agent flags
- **Tickets:** estimate, status, and the working ticket's stage. A ticket that waits for another (`--waits-for T03`) shows "Waits for Ticket 03" until that one is done. Press a ticket for its story: its status and stage, time worked against the estimate, the agent on it, its write-up, timeline, activity, questions and deliverables
- **Questions:** each with a permanent reference (Q1, Q2, ...), lettered options, and the option the agent recommends. You pick what the agent does while you decide in Orca's Settings (Settings → Plugins → Progress). **Stop**: it stops all work until you answer. **Work around**, the default: it holds what your answer affects and keeps working on the rest. **Keep building**: it builds its recommendation and changes course if you pick another, except for big questions, which wait. Each option has **Copy**, which copies `Q2 (title): B` for you to paste to the agent, and, when one agent is running in the workspace, **Send**, which types that reply into its terminal
- **Reviews:** a deliverable is **Ready to review** until you say otherwise. Mark it **Reviewed**, or ask for **Changes requested** with a short comment the agent reads; the three states and the comment show on the deliverable in the **Deliverables** tab, which is where reviews live. Recording a review only records it: no agent is messaged or started, and no ticket moves
- **Activity**, **Answered** questions and **Deliverables** (press one to open it), sharing one card with a tab for each
- **Earlier runs:** **Browse runs** at the bottom of the panel lists every run this worktree recorded with its date, outcome and unfinished work. One opens read-only with its own tickets, decisions and deliverables; the current run stays the dashboard's main view. A deliverable whose file was moved or deleted says so instead of failing, and one whose file is still there opens in the same preview the live run uses

## In Orca

- **The Progress panel** in the right sidebar shows the workspace you have focused, and follows you when you switch. **Open Progress** in the command palette opens it. The cog at its top right opens the plugin's settings.
- **The pill strip** at the top of the panel stands in for Paseo's pills above the message box: when questions wait or something is stuck, a pill says so (`3 questions`, `3Q · 1 stuck`), and pressing it shows the questions with their Copy and Send buttons.
- **The status bar** shows the focused workspace's run while it's open, like `Progress · 2 questions · 1 stuck`. Pressing it opens the panel.
- **Notifications:** a desktop notification when an agent asks a new question in any workspace on this computer. Turn it off in Settings → Plugins → Progress. For now, notifications need an installed (non-dev) copy of the plugin: Orca refuses a development copy's worker host calls. The status bar is kept current from the panel while it is open.
- **Deliverables:** images, videos, Markdown and text preview in the panel; an HTML page opens in the panel's preview as a static page — its markup, inline CSS and `data:` images, with scripts, refresh redirects, event handlers and link targets removed in any namespace and a policy that allows nothing from the web, so a report can draw but cannot reach the network (the preview says so, and copies the page's path for anyone who wants its scripts run in their own browser); a PDF opens in an Orca tab; other files open in their app on this computer, from a private copy Progress makes, so the app opens what was checked rather than a worktree path that can change under it. A file recorded from another worktree (a worker's own checkout, a scratchpad) is copied into the dashboard's own folder when it is recorded, so it previews there and survives that worktree, HTML pages included; `deliverable import <id> --source <the path it recorded>` recovers one recorded before that, and `--source` is the path you saw, so a log alone never picks a file to copy; `--run` names an earlier run when every run reuses the same ids (`#<id>` names one by its own id when titles repeat), and the commands it suggests are quoted so a shell runs them as written and always name the run by its own `#<id>` rather than an ordinal another run would shift, and the same is true of the import command a pending `add` prints for later. A repaired report is read from its copy by the run and deliverable it belongs to — one finished run's report is never another run's — and in a finished run it opens in the same static preview, read by that run's own record. Orca's tab takes only a file inside the focused workspace, so a PDF copied from another worktree has none: record it from inside this worktree if it must open in a tab.

## Install

In Orca, install it from GitHub:

```sh
orca plugin install https://github.com/Lilykos/orca-progress
```

Orca lists what Progress asks for before you approve it. It needs Node.js 22.18 or later for the `orca-progress` command. Then open the Progress panel. It has two setup buttons, and each one shows where it will write before you press it:

- **Install command** writes `~/.local/bin/orca-progress`, which runs the command from the copy of the plugin Orca runs, so it keeps working after updates.
- **Install skill** links the plugin's `orca-progress` skill into `~/.agents/skills`, `~/.claude/skills` and `~/.codex/skills`. New agent sessions pick it up. It never touches Paseo's `paseo-progress` skill.
- **With [skillshare](https://github.com/runkids/skillshare)** on your computer, Install skill adds the skill to skillshare's source instead (`skillshare install` from the plugin's folder, then `skillshare sync`), so every agent skillshare manages gets it. When the plugin updates, Progress refreshes it and syncs again. An `orca-progress` skill in skillshare that Progress didn't install is left alone.

Neither one replaces a file you made.

### What Progress asks Orca for

| Access | Why |
| --- | --- |
| Run its own Node.js worker | Reads each worktree's progress file and answers the panel |
| Read workspaces | Which worktree the panel shows, and the folder its progress file belongs to |
| Agent status and session history titles | The agent on a ticket, and whether one is still running |
| Open files, focus terminals | Opens a PDF or a linked file in an Orca tab; pressing a ticket's agent shows its terminal |
| Type into terminals | **Send** types your answer into the asking agent's terminal, only when you press it |
| Notifications | A desktop notification for each new question |
| Its own storage and settings | Which questions it already told you about; your settings |

## Recording progress

The workflow is stated once in [docs/workflow.md](docs/workflow.md), and the `orca-progress` skill, the panel's starter prompt, [the dispatch template](docs/dispatch-template.md) and `orca-progress --help` quote it. In short: the coordinator adds one ticket per unit of work with an honest `--estimate` and `--source`, dispatches with the ticket id and dashboard path, and never claims. A worker runs `ticket claim <id>` first (it also starts the ticket), records the stages `Build`, `Verify` and `Review`, adds `activity` and `deliverable`s, and re-estimates when it learns more. A reviewer claims the ticket when review starts and records findings as activity or a deliverable.

A worker records from its own worktree. It names the coordinator's dashboard with `--dashboard <path>` or `ORCA_PROGRESS_DASHBOARD` instead of cd-ing there, so its claim still records its own workspace. Every update records the Orca agent session that sent it. Orca also tells each agent it starts which workspace it's in, so a Claude Code subagent working in its own checkout records on its agent's dashboard.

## Where progress is kept

Each worktree's progress lives outside the repo, in its own folder under `~/.local/state/orca-progress/`. Git never sees these files. The panel's empty state shows the exact path. Paseo keeps its own under `~/.local/state/paseo-progress/`, so the two never share a file.

Every run you start is kept in that file, and the next `start` begins a new one. To keep runs in the repo too, press **Save to repo…** at the bottom of the panel and pick a folder. Each run is then saved there as its own file, like `history/20261001-064512-export-feature.jsonl`. The choice is kept in the repo's local git config (`orca-progress.saveRuns`).

## How it differs from Paseo Progress

- **No agent tools.** In Paseo, agents can also record progress with Progress tools Paseo hands them. Orca plugins can't give agents tools yet, so agents use the command, which upstream's skill already teaches.
- **No chat rows.** Paseo draws each Progress tool call as a line in the chat. Orca agents run in terminals, so there's no chat to draw in.
- **Pills** sit at the top of the panel and in the status bar, since Orca has no message box to put them above.
- **Added:** Send to the agent's terminal, question notifications, and the status bar item.
- **Remote workspaces** (SSH or a paired Orca server) don't show progress yet: the progress file lives on the other machine.

## Development

```sh
npm install
npm run verify    # typecheck, build, committed bundles, tests, diff check, Orca manifest
orca plugin dev load .
```

`npm run verify` is the single local check, standing in for the CI this repo dropped (#20). It hashes `dist/` and `panel/app.js`, builds, and fails when that build changed them: they were stale, so they were rebuilt and need committing with the source (a correct build that is merely uncommitted passes). It also fails on staged or unstaged whitespace errors and on `orca plugin validate`/`check` failures; it skips manifest validation with a message when the `orca` CLI is not on `PATH`. The steps still run on their own as `npm test`, `npm run typecheck` and `npm run build`, and `npm run verify -- --only=test` runs one of them.

The suite includes headless browser focus checks that jsdom cannot reproduce (real Tab/Shift+Tab, `inert`, Escape and nested dialogs). They use the installed Chrome/Chromium and skip with a message when it is absent. Everything here runs on the machine you are on: Linux manual coverage is tracked by [#18](https://github.com/Lilykos/orca-progress/issues/18), not claimed by these checks. Windows verification is not a project requirement.

`adapter/` is a local package named `@getpaseo/plugin`: Orca stand-ins for the parts of Paseo's plugin SDK upstream imports. `src/` is the Orca worker. Everything under `client/`, `server/` and `shared/` is upstream's code.

## Credits

Progress was designed and written by [Steve Castaneda](https://github.com/stevecastaneda) for [Paseo](https://paseo.sh). This port keeps his code and copy as far as Orca allows; mistakes in the port are its own. MIT licensed, see [LICENSE](LICENSE).

## Changelog

### 1.0.0

- [New] **Progress for Orca.** Paseo Progress 1.14.7, ported to Orca: the panel, the `orca-progress` command and the `orca-progress` skill, with each worktree's progress kept under `~/.local/state/orca-progress/`.
- [New] **Send an answer to the agent.** Beside each option's Copy button, Send types the reply into the agent's terminal when one agent is running in the workspace.
- [New] **Status bar and notifications.** The focused workspace's questions and stuck work show in Orca's status bar, and a new question anywhere raises a desktop notification.
- [New] **PDFs in Orca tabs.** Pressing a PDF deliverable opens it in Orca's own viewer, in a tab.

Upstream's own changelog: [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress#changelog).
