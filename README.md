<img src="icon.png" alt="" width="64" height="64">

# Progress for Orca

**A port of [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) by [Steve Castaneda](https://github.com/stevecastaneda) to [Orca](https://github.com/stablyai/orca).** The dashboard, the command and the agent skill are upstream's own code and words, MIT licensed, running in Orca through a small adapter. [UPSTREAM.md](UPSTREAM.md) names the exact upstream commit and every change made to it.

Progress gives each worktree a live dashboard for long agent jobs. Agents record their tickets or steps, along with what's stuck, questions for you and finished work, with the `orca-progress` command. Each change adds one line to the worktree's progress file. That file lives outside the repo, so git never sees it. The **Progress** panel draws the dashboard from that file and updates by itself.

## Screenshots

<img src="docs/screenshots/panel-running.png" alt="The Progress panel for the run Polish before 1.0 on the main workspace: 13 of 14 tasks done, DONE about 93%, Worked 5h 30m against Estimated 9h 40m, a collapsed row of 13 done tasks that took 5h 30m, and Task 11 with its Working pill and its issue, #21." width="420">

The Progress panel in Orca's dark theme, with a live run: the header with its done percentage, Worked and Estimated, the collapsed Done row with its Took total, and one working ticket with its state pill.

The dashboard shows, from the top down:

- **The header:** the Progress mark at the left, the run's title, and under it the workspace's name in a faded line. Then a headline pill, such as "4 of 7 tickets done", with the questions and stuck tickets beside it when there are any.
- **Dates:** **Started** (with a flag icon) sits directly above either **Finished**, with the run's outcome, or, while the run is going, the now line and **Updated**. The dates start in the same column.
- **Time:** the header reads **DONE ~N%**: the percent of the points done, meaning the points of finished tickets against the points of all the tickets (the tilde stays until everything is done, when it reads 100%). On the right, **Worked** (the time the started tickets have taken so far, running ones counting up) sits beside **LEFT ~Xh Ym** once the run has three finished tickets to forecast from: the remaining points times the median minutes per point of those finished tickets. Before that, Worked stands alone. Once the run is finished, **TOOK** stands alone. The forecast is work time, not wall-clock: tickets can run in parallel, so the run can finish sooner than it says. Because tickets can run in parallel, Worked can be more than the clock time since the run started.
- **The bar:** one segment per ticket, as wide as its points. A waiting or not-started segment is empty, a done one is filled, a working one has a moving light, a quiet one has amber stripes and a blocked one has red stripes. Hover a segment to see its task, its points, its stage while it works (otherwise its state, such as Done or Blocked), and when it started (and how long it took, once done).
- **Possibly stale:** a warning after 15 minutes with no update while the run is not finished. It does not appear while Orca shows an agent on a working ticket as running.
- **Stuck:** tickets that are blocked (with the reason and when) and any stuck item an agent records by hand.
- **Tickets:** one row each, with a collapsed row above the open ones that counts the done tickets and the time they took. A row has two lines and a time line:
  - the state: a stage pill such as Build or Verify, a Working pill when no stage is set, Blocked with its reason, "Waits for" another ticket, or Added;
  - the owner's chat, which opens its workspace when pressed, and the issue;
  - the facts: **Running** and **Updated** for a working ticket, **Quiet** in the warning colour once a working ticket has recorded nothing for over 30 minutes, and **Took** and **Done** for a finished ticket.

  Press a ticket for its story: its header, its latest note, its facts (when it started, its size in points, and what it took once done), its activity grouped by stage, and its questions and deliverables. Long notes fold behind More.
- **Questions:** each with a permanent reference (Q1, Q2, ...), lettered options, and the option the agent recommends. You pick what the agent does while you decide in Orca's Settings (Settings → Plugins → Progress). **Stop**: it stops all work until you answer. **Work around**, the default: it holds what your answer affects and keeps working on the rest. **Keep building**: it builds its recommendation and changes course if you pick another, except for big questions, which wait. Each option has **Copy**, which copies `Q2 (title): B` for you to paste to the agent. **Record answer** saves what you picked, then types it into the terminal of the agent that asked, when the log names that agent and it is running. When it can't be delivered the panel says why, and where the answer can still be used elsewhere it offers the saved answer to copy.
- **Reviews:** a deliverable is **Ready to review** until you say otherwise. Mark it **Reviewed**, or ask for **Changes requested** with a short comment the agent reads. These states live under the **Deliverables** tab of the ticket's dialog. Recording a review only records it: no agent is messaged or started, and no ticket moves.
- **Earlier runs:** **Browse runs** in the gear menu (top right of the panel) lists every run this worktree recorded, with its date, outcome and unfinished work. One opens read-only with its own tickets, questions and deliverables; the current run stays the dashboard's main view. A deliverable whose file was moved or deleted says so instead of failing, and one whose file is still there opens in the same preview the live run uses.

### How time is counted

A ticket's time is every minute it spent in the working status, taken from its recorded status changes. A reopened ticket counts each working period, a blocked period counts for nothing, and a worker that goes quiet while still working keeps counting, unless nothing at all was recorded anywhere in the run for more than an hour: that pause is left out of the time. Put plainly: a single worker silent for over an hour in an otherwise silent run loses that time. A row's **Running** is how long the current working period has lasted, and its **Took** (once done) is the ticket's total working time. The header's **Worked** and **Took** add up those totals over the run's tickets, and the percent done is measured in points, not time. A finished task counts at least one minute.

A working ticket is **Quiet** once it has gone over 30 minutes without a recorded update; that is uncertainty about the reporting, not a claim that the work has stopped. The 15-minute warning and the Quiet mark both depend on updates, so agents are asked to record on their ticket at least every 10 minutes.

## In Orca

- **The Progress panel** in the right sidebar shows the workspace you have focused, and follows you when you switch. **Open Progress** in the command palette opens it. The cog at its top right opens the plugin's settings.
- **The pill strip** at the top of the panel: when questions wait or something is stuck, a pill says so (`3 questions`, `3Q · 1 stuck`), and pressing it shows the questions with their Record answer and Copy buttons.
- **The status bar** shows the focused workspace's run while it's open, like `Progress · 2 questions · 1 stuck`. Pressing it opens the panel.
- **Notifications:** a desktop notification when an agent asks a new question in any workspace on this computer. Turn it off in Settings → Plugins → Progress. Orca has refused these timer-driven calls from a development copy, so check notifications with an installed copy. The status bar is kept current from the panel while it is open.
- **Deliverables:** images, videos, Markdown and text preview in the panel. HTML reports open as static pages: inline styles and data images work, but scripts, links and network access do not. PDFs open in an Orca tab; other files open in their local app. Files from outside the dashboard worktree are copied into its attachments when recorded. See [report compatibility](docs/workflow.md#report-compatibility) for older reports and PDFs.

## Install

Progress is **macOS only**. In Orca, install it from GitHub:

```sh
orca plugin install https://github.com/Lilykos/orca-progress
```

Orca lists what Progress asks for before you approve it. It needs Node.js 22.18 or later in the 22 line, or 23.6 or later, for the `orca-progress` command. Then open the Progress panel. It has two setup buttons, and each one shows where it will write before you press it:

- **Install command** writes `~/.local/bin/orca-progress`, which runs the command from the copy of the plugin Orca runs, so it keeps working after updates.
- **Install skill** links the plugin's `orca-progress` skill into `~/.agents/skills`, `~/.claude/skills` and `~/.codex/skills`. New agent sessions pick it up.
- **With [skillshare](https://github.com/runkids/skillshare)** on your computer, Install skill adds the skill to skillshare's source instead (`skillshare install` from the plugin's folder, then `skillshare sync`), so every agent skillshare manages gets it. When the plugin updates, Progress refreshes it and syncs again. An `orca-progress` skill in skillshare that Progress didn't install is left alone.

Neither one replaces a file you made.

### What Progress asks Orca for

Orca shows each permission in its own words before you approve Progress. Orca has no narrower version of any of these permissions, so each approval text is wider than what Progress does with it. The table says what Progress uses each one for, and what the approval text covers beyond that.

| Permission | What Progress uses it for | What the approval text covers beyond that |
| --- | --- | --- |
| **Read workspaces** | Lists workspaces to find the one the panel shows, its folder, branch and status. Refreshes when the focused workspace or its terminals change. | Project lists and the terminal lists of each workspace. Progress doesn't use either. |
| **Agent status** | Reads the agents in a workspace when it draws a run: the agent on each ticket, and whether it is still running, which holds back the "possibly stale" warning. It asks when it needs to; it does not subscribe to change notifications, though the approval text says "get notified". | Nothing: the approval text says notified, and Progress only reads. |
| **Past agent sessions** | Reads the titles of the newest 200 past agent sessions, to name a recorded session whose agent has stopped. | Each session's agent, workspace, branch, times, and message and token counts. Progress reads only the session id and title. |
| **Storage** | Remembers which questions it already told you about, so each one notifies once. | Nothing: it is the plugin's own storage. |
| **Settings** | Reads and saves its three settings: the question mode, notifications and the working indicator. | Nothing: it is the plugin's own settings. |
| **Notifications** | A desktop notification when an agent asks a new question. | Nothing: the notification carries the plugin's name. |
| **Open and focus** (`workspace:write`) | When you press for one: shows another workspace, focuses an agent's terminal, or opens a file, Markdown link or PDF in an Orca editor tab. | Renaming workspaces, hiding projects from the sidebar, and running Orca's built-in commands. Progress does none of these. |
| **Type into terminals** | **Record answer** saves your answer and types it into the terminal of the agent that asked, only when you press it. | Opening and closing terminals, and typing or running any other command in any terminal. Progress does none of these. |
| **Run its own code** | The worker runs as your account. It reads each worktree's progress file, writes under `~/.local/state/orca-progress/` (copies of deliverables from outside the worktree included), and runs Orca's `orca` command for **Open Progress** (and, when an agent claims a ticket, to look up which agent it is). The Install buttons write only the files they name, and **Save to repo…** writes runs only to the folder you pick. | The worker has your account's access to this computer, which is wider than those paths. |
| **Agent launches** (hook) | When Orca starts an agent in a workspace, Progress adds one environment variable, `PROGRESS_AGENT_CWD`, naming that workspace, so an agent working in its own checkout still records on the right dashboard. It changes nothing else and never blocks a launch. | Nothing: it is a hook on agent launches, which Orca lists with the plugin. |

Progress also updates its status bar item and opens web links in your browser. Orca needs no permission for either.

### Recording progress

Agents record with the `orca-progress` command, and the agent skill teaches them how. `orca-progress --help` lists the commands, and [docs/workflow.md](docs/workflow.md) describes the workflow.

## Where progress is kept

Each worktree's progress lives outside the repo, in its own folder under `~/.local/state/orca-progress/`. Git never sees these files. The panel's empty state shows the exact path.

Every run you start is kept in that file, and the next `start` begins a new one. To keep runs in the repo too, choose **Save to repo…** from the gear menu (top right of the panel) and pick a folder. Each run is then saved there as its own `.jsonl` file, named for when it started and its title, like `20261001-064512-export-feature.jsonl`. The choice is kept in the repo's local git config (`orca-progress.saveRuns`).

## Limits

- Agents record progress only through the `orca-progress` command: Orca plugins can't give agents tools yet.
- The progress shows in the panel, the status bar and notifications, not in an agent's chat, because Orca agents run in terminals.
- Remote workspaces (SSH or a paired Orca server) don't show progress yet: the progress file lives on the other machine.

## Development

```sh
npm install
npm run verify    # typecheck, build, committed bundles, tests, whitespace checks and the Orca manifest
orca plugin dev load .
```

`npm run verify` is the one local check. It fails when `dist/` or `panel/app.js` no longer matches a fresh build: run `npm run build` and commit them with the source. It skips the Orca manifest checks when the `orca` command is not on your `PATH`. The headless browser focus checks use Chrome or Chromium when it is installed and skip with a message otherwise.

## Credits

Progress was designed and written by [Steve Castaneda](https://github.com/stevecastaneda) for [Paseo](https://paseo.sh). This port keeps his code and copy as far as Orca allows; mistakes in the port are its own. MIT licensed, see [LICENSE](LICENSE). Bundled third-party code is listed in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md), and the agent marks in [THIRD-PARTY-ICONS.md](THIRD-PARTY-ICONS.md).

## Changelog

### 1.0.0

- [New] **Progress for Orca.** Paseo Progress 1.14.7 ported to Orca: the panel, the `orca-progress` command and the `orca-progress` skill, with each worktree's progress kept under `~/.local/state/orca-progress/`.
- [New] **Run header and time.** The Progress mark, the run's title and workspace, Started, Finished or Updated, a bar with one segment per ticket, and Worked, Took and the forecast LEFT. A ticket's time is every minute it is working.
- [New] **Tickets.** Stage pills, Blocked and Quiet states, and a story for each ticket with its activity, questions and deliverables.
- [New] **Questions.** Lettered options with a recommendation, a choice of what the agent does while you decide, and Record answer, which types the answer into the asking agent's terminal when it is running.
- [New] **Reviews and earlier runs.** Deliverables can be marked Reviewed or sent back with Changes requested. Browse runs lists earlier runs of the worktree, and Save to repo keeps runs in the repo.
- [New] **Status bar and notifications.** The focused workspace's questions and stuck tickets show in Orca's status bar, and a new question anywhere raises a desktop notification.
- [New] **Deliverables.** Images, videos, Markdown and text preview in the panel, and PDFs open in Orca's own viewer, in a tab.

Upstream's own changelog: [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress#changelog).
