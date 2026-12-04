<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.svg">
    <img src="docs/wordmark.svg" alt="Fishbone Progress" width="520">
  </picture>
</p>

<h1 align="center">Fishbone Progress</h1>

<p align="center"><strong>A live progress dashboard per worktree for Orca: what each agent is doing, what is stuck, and what it needs from you.</strong></p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2f6f62"></a>
  <img alt="Platform: macOS" src="https://img.shields.io/badge/platform-macOS-2f6f62">
  <img alt="Orca 1.4.274 or later" src="https://img.shields.io/badge/Orca-%E2%89%A5%201.4.274-2f6f62">
</p>

<p align="center"><a href="https://lilykos.github.io/orca-tidemark/"><strong>Website</strong></a> · <a href="https://lilykos.github.io/orca-tidemark/guide.html"><strong>Guide</strong></a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-dark.webp">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/panel-light.webp">
    <img src="docs/screenshots/panel-light.webp" width="500" alt="The Fishbone Progress panel, its logo at the top left, for a run called Checkout redesign: 3 of 9 tasks done, 1 stuck. Done about 36%, Worked 8h 4m, Left about 4h 21m, and a bar with one segment per task. A question waits for you, Task 07 is stuck on a merchant ID, and the Tasks card lists a task in Review, two in Build (one of them Quiet for 47 minutes), the blocked one and two not started, each with its stage, agent and issue.">
  </picture>
</p>

Long agent jobs go quiet. Fishbone Progress gives each worktree a dashboard that agents keep current with the `fishbone-progress` command: their tickets, what's stuck, questions for you and finished work. Each change adds one line to the worktree's progress file, which lives outside the repo, so git never sees it. The **Fishbone Progress** panel draws the dashboard from that file and updates by itself.

## What it does

- **One dashboard per worktree.** Each ticket is sized in story points (1, 2, 3, 5, 8), and the bar has one segment per ticket, as wide as its points. Hover a segment for its task, size, stage and start.
- **Stages you can read at a glance.** A row shows its stage (Build, Verify, Review, Fixes), the agent that claimed it and its issue. A blocked ticket says why; a working ticket that has recorded nothing for 30 minutes is marked Quiet.
- **Honest time.** A ticket's time is every minute it is working. The header adds those up as Worked, and forecasts LEFT only once three tickets are done, from this run's own pace.
- **Questions for you.** An agent asks with lettered options and a recommendation. **Record answer** saves your pick and types it into the terminal of the agent that asked, when that agent is running.
- **Deliverables and reviews.** Images, videos, Markdown and HTML reports preview in the panel and PDFs open in an Orca tab. You mark each one Reviewed or ask for changes.
- **The status bar and notifications.** Orca's status bar shows the focused run's questions and stuck tickets, and a new question anywhere raises a desktop notification.

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/question-dark.webp">
        <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/question-light.webp">
        <img src="docs/screenshots/question-light.webp" alt="Question Q1, Delivery dates: when a carrier gives no delivery date, what should the shipping step show? Three lettered options, A a range like 3 to 5 working days (recommended), B no date at all and C the earliest possible date, each with its consequence and a Copy button, then a field for your own answer and Record answer.">
      </picture>
      <p><sub>A question with lettered options and the agent's recommendation.</sub></p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ticket-dialog-dark.webp">
        <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/ticket-dialog-light.webp">
        <img src="docs/screenshots/ticket-dialog-light.webp" alt="Task 05, Shipping options and dates, sized 3 points: in Build, claimed by the Shipping options agent, running 1h 34m and updated 3 minutes ago, with an Issue #45 button and its activity grouped under Build.">
      </picture>
      <p><sub>A ticket's story: its stage, agent, size, issue and activity.</sub></p>
    </td>
  </tr>
</table>

## Install

Fishbone Progress is **macOS only** and needs Orca 1.4.274 or later. In Orca, install it from GitHub:

```sh
orca plugin install https://github.com/Lilykos/orca-tidemark
```

Orca lists what Fishbone Progress asks for before you approve it. It needs Node.js 22.18 or later in the 22 line, or 23.6 or later, for the `fishbone-progress` command. Then open the Fishbone Progress panel. It has two setup buttons, and each one shows where it will write before you press it:

- **Install command** writes `~/.local/bin/fishbone-progress`, which runs the command from the copy of the plugin Orca runs, so it keeps working after updates. Launchers an earlier version wrote beside it under the command's retired names, `tidemark` and `orca-progress`, are removed.
- **Install skill** links the plugin's `fishbone-progress` skill into `~/.agents/skills`, `~/.claude/skills` and `~/.codex/skills`. New agent sessions pick it up.
- **With [skillshare](https://github.com/runkids/skillshare)** on your computer, Install skill adds the skill to skillshare's source instead (`skillshare install` from the plugin's folder, then `skillshare sync`), so every agent skillshare manages gets it. When the plugin updates, Fishbone Progress refreshes it and syncs again. A `fishbone-progress` skill in skillshare that Fishbone Progress didn't install is left alone.

Neither one replaces a file you made.

To work on Fishbone Progress itself, load a clone as a development copy instead:

```sh
git clone https://github.com/Lilykos/orca-tidemark && cd orca-tidemark
npm install && orca plugin dev load .
```

### Upgrading from Tidemark or Progress for Orca

From Tidemark (1.0.0): the plugin id stays `tidemark`, so your settings and runs carry over. The command and the skill are now `fishbone-progress`, and the old names `tidemark` and `orca-progress` no longer run: press **Update command** and **Install skill** on the Setup card (steps 3 and 4), then start new agent sessions.

From Progress for Orca: before it was Tidemark, Fishbone Progress was called Progress for Orca, with the plugin id `progress`, the command `orca-progress` and the skill `orca-progress`. To move an existing setup across:

1. In Orca, install Fishbone Progress (`orca plugin install https://github.com/Lilykos/orca-tidemark`) and approve its access, then uninstall the old Progress plugin. Orca treats them as two plugins because the id changed, so set the question mode, notifications and working indicator again in Settings → Plugins → Fishbone Progress.
2. Open the Fishbone Progress panel. The first time it or the command runs, it moves `~/.local/state/orca-progress/` to `~/.local/state/tidemark/` in one step and leaves a link at the old path, so every run stays and anything still writing to the old path keeps working. If both folders already exist, it leaves both and uses the new one; the plugin log and a note in the old folder say so. If the old path is a link you made to a folder elsewhere, that folder stays in use and nothing moves. Stop running agents before you first open Fishbone Progress if you can: a write made by an old copy in the instant of the move can land in the old folder, so run `ls ~/.local/state/orca-progress/` and copy any run you find into `~/.local/state/tidemark/`.
3. The Setup card shows what is stale. Press **Update command**: it writes `~/.local/bin/fishbone-progress` and removes the `~/.local/bin/tidemark` and `~/.local/bin/orca-progress` launchers an earlier version wrote. Press **Install skill**: it links the `fishbone-progress` skill and removes the `tidemark` and `orca-progress` skill links an earlier version made. With skillshare, Install skill uninstalls this plugin's old `tidemark` or `orca-progress` entry there (skillshare keeps it in its trash for 7 days) and syncs.
4. Start new agent sessions so they read the `fishbone-progress` skill. Sessions already running still call the old names, which no longer run: restart them, or tell them the command is now `fishbone-progress`.

## How it works

1. The coordinating agent runs `fishbone-progress start "<title>"` and adds one ticket per unit of work, sized in points.
2. It dispatches each worker with the ticket id and the dashboard's path, and never claims a ticket itself.
3. The worker runs `fishbone-progress ticket claim <id>` first, then records Build, Verify and done, with `--ticket` on everything.
4. A reviewer claims with `--stage Review` and marks the ticket done if it passes; work sent back is claimed again with `--stage Fixes`.
5. You answer questions and review deliverables in the panel, and the coordinator runs `finish "<outcome>"` when every ticket is done.

[docs/workflow.md](docs/workflow.md) is the full statement of the workflow, and the agent skill teaches it.

## The dashboard

The dashboard shows, from the top down:

- **The header:** the Fishbone Progress logo at the left, the run's title, and under it the workspace's name in a faded line. Then a headline pill, such as "4 of 7 tickets done", with the questions and stuck tickets beside it when there are any.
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
- **Questions:** each with a permanent reference (Q1, Q2, ...), lettered options, and the option the agent recommends. You pick what the agent does while you decide in Orca's Settings (Settings → Plugins → Fishbone Progress). **Stop**: it stops all work until you answer. **Work around**, the default: it holds what your answer affects and keeps working on the rest. **Keep building**: it builds its recommendation and changes course if you pick another, except for big questions, which wait. Each option has **Copy**, which copies `Q2 (title): B` for you to paste to the agent. **Record answer** saves what you picked, then types it into the terminal of the agent that asked, when the log names that agent and it is running. When it can't be delivered the panel says why, and where the answer can still be used elsewhere it offers the saved answer to copy.
- **Reviews:** a deliverable is **Ready to review** until you say otherwise. Mark it **Reviewed**, or ask for **Changes requested** with a short comment the agent reads. These states live under the **Deliverables** tab of the ticket's dialog. Recording a review only records it: no agent is messaged or started, and no ticket moves.
- **Earlier runs:** **Browse runs** in the gear menu (top right of the panel) lists every run this worktree recorded, with its date, outcome and unfinished work. One opens read-only with its own tickets, questions and deliverables; the current run stays the dashboard's main view. A deliverable whose file was moved or deleted says so instead of failing, and one whose file is still there opens in the same preview the live run uses.

### How time is counted

A ticket's time is every minute it spent in the working status, taken from its recorded status changes. A reopened ticket counts each working period, a blocked period counts for nothing, and a worker that goes quiet while still working keeps counting, unless nothing at all was recorded anywhere in the run for more than an hour: that pause is left out of the time. Put plainly: a single worker silent for over an hour in an otherwise silent run loses that time. A row's **Running** is how long the current working period has lasted, and its **Took** (once done) is the ticket's total working time. The header's **Worked** and **Took** add up those totals over the run's tickets, and the percent done is measured in points, not time. A finished task counts at least one minute.

A working ticket is **Quiet** once it has gone over 30 minutes without a recorded update; that is uncertainty about the reporting, not a claim that the work has stopped. The 15-minute warning and the Quiet mark both depend on updates, so agents are asked to record on their ticket at least every 10 minutes.

## In Orca

- **The Fishbone Progress panel** in the right sidebar shows the workspace you have focused, and follows you when you switch. **Progress: Open panel** in the command palette opens it. The cog at its top right opens the plugin's settings.
- **The pill strip** at the top of the panel: when questions wait or something is stuck, a pill says so (`3 questions`, `3Q · 1 stuck`), and pressing it shows the questions with their Record answer and Copy buttons.
- **The status bar** shows the focused workspace's questions and stuck tickets when something needs you, like `Progress · 2 questions · 1 stuck`, and hides when nothing does. Pressing it opens the panel.
- **Notifications:** a desktop notification when an agent asks a new question in any workspace on this computer. Turn it off in Settings → Plugins → Fishbone Progress. Orca has refused these timer-driven calls from a development copy, so check notifications with an installed copy. The status bar is kept current from the panel while it is open.
- **Deliverables:** images, videos, Markdown and text preview in the panel. HTML reports open as static pages: inline styles and data images work, but scripts, links and network access do not. PDFs open in an Orca tab; other files open in their local app. Files from outside the dashboard worktree are copied into its attachments when recorded. See [report compatibility](docs/workflow.md#report-compatibility) for older reports and PDFs.

## What Fishbone Progress asks Orca for

Orca shows each permission in its own words before you approve Fishbone Progress. Orca has no narrower version of any of these permissions, so each approval text is wider than what the plugin does with it. The table says what it uses each one for, and what the approval text covers beyond that.

| Permission | What Fishbone Progress uses it for | What the approval text covers beyond that |
| --- | --- | --- |
| **Read workspaces** | Lists workspaces to find the one the panel shows, its folder, branch and status. Refreshes when the focused workspace or its terminals change. | Project lists and the terminal lists of each workspace. Fishbone Progress doesn't use either. |
| **Agent status** | Reads the agents in a workspace when it draws a run: the agent on each ticket, and whether it is still running, which holds back the "possibly stale" warning. It asks when it needs to; it does not subscribe to change notifications, though the approval text says "get notified". | Nothing: the approval text says notified, and Fishbone Progress only reads. |
| **Past agent sessions** | Reads the titles of the newest 200 past sessions in the workspace of a ticket's owner, to name a recorded session whose agent has stopped, or a live chat that Orca lists without a title. Fishbone Progress asks only for that workspace. A workspace Orca no longer lists has no title to read. | Every workspace's past sessions, with each session's agent, branch, times, and message and token counts. Fishbone Progress reads only the session id and title. |
| **Storage** | Remembers which questions it already told you about, so each one notifies once. | Nothing: it is the plugin's own storage. |
| **Settings** | Reads and saves its three settings: the question mode, notifications and the working indicator. | Nothing: it is the plugin's own settings. |
| **Notifications** | A desktop notification when an agent asks a new question. | Nothing: the notification carries the plugin's name. |
| **Open and focus** (`workspace:write`) | When you press for one: shows another workspace, focuses an agent's terminal, or opens a file, Markdown link or PDF in an Orca editor tab. | Renaming workspaces, hiding projects from the sidebar, and running Orca's built-in commands. Fishbone Progress does none of these. |
| **Type into terminals** | **Record answer** saves your answer and types it into the terminal of the agent that asked, only when you press it. | Opening and closing terminals, and typing or running any other command in any terminal. Fishbone Progress does none of these. |
| **Run its own code** | The worker runs as your account. It reads each worktree's progress file, writes under `~/.local/state/tidemark/` (copies of deliverables from outside the worktree included), and runs Orca's `orca` command for **Progress: Open panel** (and, when an agent claims a ticket, to look up which agent it is). The Install buttons write only the files they name, and **Save to repo…** writes runs only to the folder you pick. | The worker has your account's access to this computer, which is wider than those paths. |
| **Agent launches** (hook) | When Orca starts an agent in a workspace, Fishbone Progress adds one environment variable, `PROGRESS_AGENT_CWD`, naming that workspace, so an agent working in its own checkout still records on the right dashboard. It changes nothing else and never blocks a launch. | Nothing: it is a hook on agent launches, which Orca lists with the plugin. |

Fishbone Progress also updates its status bar item and opens web links in your browser. Orca needs no permission for either.

## Recording progress

Agents record with the `fishbone-progress` command, and the agent skill teaches them how. `fishbone-progress --help` lists the commands, and [docs/workflow.md](docs/workflow.md) describes the workflow. Its earlier names, `tidemark` and `orca-progress`, are retired and no longer run.

## Where progress is kept

Each worktree's progress lives outside the repo, in its own folder under `~/.local/state/tidemark/` (`~/.local/state/orca-progress/` before the rename, which now links there). Git never sees these files. The panel's empty state shows the exact path.

Every run you start is kept in that file, and the next `start` begins a new one. To keep runs in the repo too, choose **Save to repo…** from the gear menu (top right of the panel) and pick a folder. Each run is then saved there as its own `.jsonl` file, named for when it started and its title, like `20261001-064512-export-feature.jsonl`. The choice is kept in the repo's local git config (`orca-progress.saveRuns`, a key kept from before the rename so existing choices stay).

## Limits

- Agents record progress only through the `fishbone-progress` command: Orca plugins can't give agents tools yet.
- The progress shows in the panel, the status bar and notifications, not in an agent's chat, because Orca agents run in terminals.
- Remote workspaces (SSH or a paired Orca server) don't show progress yet: the progress file lives on the other machine.
- An agent whose workspace has been deleted, and a ticket claimed before workspaces were recorded, show without a chat name.

## Development

```sh
npm install
npm run verify    # typecheck, build, committed bundles, tests, whitespace checks and the Orca manifest
orca plugin dev load .
```

`npm run verify` is the one local check. It fails when `dist/` or `panel/app.js` no longer matches a fresh build: run `npm run build` and commit them with the source. It skips the Orca manifest checks when the `orca` command is not on your `PATH`. The headless browser focus checks use Chrome or Chromium when it is installed and skip with a message otherwise.

## Credits

**Inspired by [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) by [Steve Castaneda](https://github.com/stevecastaneda)**, for [Paseo](https://paseo.sh). Fishbone Progress began from its MIT-licensed code, has since changed a great deal, and keeps his copyright notice in [LICENSE](LICENSE). [UPSTREAM.md](UPSTREAM.md) records the exact lineage: the upstream commit it began from and every change made since. Bundled third-party code is listed in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md), and the agent marks in [THIRD-PARTY-ICONS.md](THIRD-PARTY-ICONS.md).

## Changelog

### 1.1.0

- [New] **Fishbone Progress.** Tidemark joins the Fishbone family of Orca plugins under a new name: the panel, the plugin page and messages say Fishbone Progress, the command palette says Progress: Open panel, and the status bar reads Progress · 1 question. The `fishbone-progress` command, the skill and your saved runs are unchanged.
- [Improved] **New logo and sidebar icon.** The Fishbone Progress logo heads the panel, and the sidebar and plugin icons are its glyph.
- [Improved] **Easier to read.** Warnings, failures and other small text in a status colour now use a darker or lighter shade that keeps 4.5:1 contrast, and the status colours come from the family's shared palette. Failures read "Couldn't …" with Try again.
- [Improved] **Room at the bottom.** The panel keeps the last row clear of Orca's floating button.
- [Improved] **Every state has the header.** Loading, an error, a worktree with no run and no workspace at all open with the logo, the name and the gear. Loading shows the dashboard's shape after a second, and an error says what to do and offers Try again.
- [Improved] **Quieter callouts.** Stuck work and a possibly stale run are tinted callouts instead of coloured outlines.
- [Improved] **Fits Orca's narrowest sidebar.** At 220px a row's times wrap instead of being cut, the issue number stays in view and the search field fits its card.
- [Improved] **Quiet status bar.** The status bar item shows only when something needs you.
- [Improved] **The command and the skill are `fishbone-progress`.** The earlier names `tidemark` and `orca-progress`, and the `TIDEMARK_*` and `ORCA_PROGRESS_*` environment variables, no longer work; use `FISHBONE_PROGRESS_DASHBOARD` and `FISHBONE_PROGRESS_AGENT_ID`. Update command and Install skill remove the old launchers and skill links an earlier version made. Start new agent sessions afterwards.

### 1.0.0

- [New] **Tidemark.** Inspired by Paseo Progress 1.14.7, rebuilt for Orca: the panel, the `tidemark` command and the `tidemark` skill, with each worktree's progress kept under `~/.local/state/tidemark/`. It was called Progress for Orca: `orca-progress` stays the command's permanent second name, and an earlier copy's state folder, launcher and skill links are moved or repaired from the panel.
- [New] **Run header and time.** The Tidemark mark, the run's title and workspace, Started, Finished or Updated, a bar with one segment per ticket, and Worked, Took and the forecast LEFT. A ticket's time is every minute it is working.
- [New] **Tickets.** Stage pills, Blocked and Quiet states, and a story for each ticket with its activity, questions and deliverables.
- [New] **Questions.** Lettered options with a recommendation, a choice of what the agent does while you decide, and Record answer, which types the answer into the asking agent's terminal when it is running.
- [New] **Reviews and earlier runs.** Deliverables can be marked Reviewed or sent back with Changes requested. Browse runs lists earlier runs of the worktree, and Save to repo keeps runs in the repo.
- [New] **Status bar and notifications.** The focused workspace's questions and stuck tickets show in Orca's status bar, and a new question anywhere raises a desktop notification.
- [New] **Deliverables.** Images, videos, Markdown and text preview in the panel, and PDFs open in Orca's own viewer, in a tab.

Upstream's own changelog: [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress#changelog).
