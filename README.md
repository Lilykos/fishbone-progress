<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.svg">
    <img src="docs/wordmark.svg" alt="fishbone Progress" width="380">
  </picture>
</p>

<p align="center"><strong>A live progress dashboard for each Orca worktree.</strong></p>

<p align="center"><a href="https://lilykos.github.io/fishbone-progress/"><strong>Website</strong></a> · <a href="https://lilykos.github.io/fishbone-progress/guide.html"><strong>Guide</strong></a></p>

<p align="center">
  <a href="https://lilykos.github.io/fishbone-progress/#demo">
    <img src="docs/media/cover.webp" width="800" alt="Watch fishbone Progress in Orca as four agents work through nine checkout tasks."><br>
    <strong>▶ Watch the 36-second demo</strong>
  </a>
</p>

<details>
<summary>View the full dashboard screenshot</summary>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-dark.webp">
    <img src="docs/screenshots/panel-light.webp" width="500" alt="The fishbone Progress panel for the run Checkout redesign: 3 of 9 tasks done, Done about 36%, Worked 9h 2m, Left about 4h 21m, and the Tasks list with tasks in Review, Build and Verify, one quiet, one waiting and one not started.">
  </picture>
</p>
</details>

See what your agents are doing, what's stuck and what needs your input in Orca's sidebar.

**1.1.1** · [12 MCP tools](https://lilykos.github.io/fishbone-progress/guide.html#mcp) let agents claim tasks, ask questions and share work for review. Try asking “What’s blocking this worktree?” The agent can read the live dashboard with `progress_show`.

## Install

macOS only. Needs Orca 1.4.276 or later, and Node.js 22.18 or later (or 23.6 or later) for the command.

1. Install the plugin with `orca plugin install https://github.com/Lilykos/fishbone-progress` and approve the access Orca lists. An update that adds the MCP server needs approval again.
2. Open **Progress: Open panel** and press **Install command** and **Install skill**. Both the CLI and the MCP server use the command. Make sure Orca can find Node.js and `~/.local/bin/fishbone-progress` on its `PATH`.
3. For MCP, enable fishbone Progress in **Settings → MCP servers → From plugins** for your agents and workspaces. Start a fresh session.
4. Ask your agent to start a run or use `fishbone-progress start "Checkout redesign"`.

## Uninstall

The plugin writes two things outside itself, and both have a removal path that deletes only the files it wrote:

1. Open **Settings** (the gear) → **Setup**, and press **Remove**. It deletes the `fishbone-progress` command from `~/.local/bin` and the skill links in your agent folders (or, with skillshare, the copy in skillshare's source, synced away). A file another tool put there stays, and the panel says so. `fishbone-progress uninstall` does the same from a terminal.
2. Remove the plugin itself: `orca plugin uninstall lilykos.fishbone-progress`.

Progress history is yours and stays: it is in `~/.local/state/fishbone-progress/`, outside the repo. Delete that folder to remove it too.

## How it works

- The skill teaches agents when to record progress. The MCP tools run the same commands as the CLI. Agents can use the CLI directly when MCP is unavailable. `fishbone-progress --help` lists every command, and [docs/workflow.md](docs/workflow.md) states the workflow.
- A coordinator adds one task per unit of work, sized in story points. Workers claim a task and move it through Build and Verify. A reviewer claims it for Review while a review is open and marks it done if it passes.
- The panel shows the focused workspace: how much is done, time worked and left, and each task with its stage and agent.
- Agents ask questions with lettered options and a recommendation. **Record answer** types your pick into the asking agent's terminal.
- Stuck and quiet tasks stand out, and deliverables preview in the panel for you to review.
- Orca's status bar and a desktop notification tell you when something needs you.

| A question | A task's story |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/question-dark.webp"><img src="docs/screenshots/question-light.webp" alt="Question Q1, Delivery dates, with options A (recommended), B and C, a field for your own answer and Record answer."></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ticket-dialog-dark.webp"><img src="docs/screenshots/ticket-dialog-light.webp" alt="Task 05, Shipping options and dates: in Build, claimed by the Shipping options agent, 3 points, Issue #45, and its activity."></picture> |

## Your data and its access

Progress stays on your computer, under `~/.local/state/fishbone-progress/`, outside the repo. The plugin sends no telemetry. The MCP server uses local standard input and output. Tool results become part of the agent session.

Orca lists what the plugin asks for before you approve it:

| Access | What fishbone Progress uses it for |
| --- | --- |
| Read workspaces | Finding the workspace the panel shows, and the one a task's recorded worktree path names |
| Agent status, Past agent sessions | Naming each task's agent and seeing if it still runs |
| Storage, Settings | Its own settings, and which questions it already notified |
| Notifications | A desktop notification for each new question |
| Open and focus | Opening a workspace, terminal or file when you press for it |
| Type into terminals | Record answer, only when you press it |
| Run its own code | Reading progress files and writing under `~/.local/state/fishbone-progress/` |
| MCP server | Running `fishbone-progress mcp` to let selected agents read and update dashboards |
| Agent launch hook | Adding `PROGRESS_AGENT_CWD`, so agents record on the right dashboard |

Some of Orca's approval texts are wider than this use. The [guide](https://lilykos.github.io/fishbone-progress/guide.html#access) says how.

## Credits

Inspired by [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) by [Steve Castaneda](https://github.com/stevecastaneda) (MIT). fishbone Progress began from its code and keeps his copyright notice in [LICENSE](LICENSE). [UPSTREAM.md](UPSTREAM.md) records every change. The wordmark is set in Antonio (OFL); bundled third-party code and fonts are in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md). To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.

## Changelog

### 1.1.1

- [Fixed] **Claiming tasks over MCP.** When Codex leaves the session ID out of the MCP server’s environment, agents can pass their own Orca session ID with the claim. Progress checks that the session belongs to the worker’s worktree. Start a fresh agent session after updating.

### 1.1.0

- [New] **12 MCP tools for agents.** Agents can update tasks, ask questions and attach work for review. Approve the update, keep the command installed and enable fishbone Progress in Settings → MCP servers → From plugins.
- [Improved] **Easier to click.** Small buttons in the panel and full-screen preview now have larger click targets.

### 1.0.7

- [New] **Remove the command and the skill.** Settings → Setup has one **Remove** that takes back what **Install** wrote: the `fishbone-progress` command in `~/.local/bin` and the skill links in your agent folders, or skillshare's copy of the skill. It deletes only files this plugin wrote; another tool's file by the same name stays, and the panel names it. `fishbone-progress uninstall` does the same from a terminal. The Orca plugin directory's review asked for this removal path (#291).

### 1.0.6

- [Improved] **The sidebar icon.** It reads at Orca's sidebar size: a clear checkmark over a fish's ribs and spine, with heavier parts and room between them, in place of the fin-shaped tail and the thin ribs that blurred together.

### 1.0.5

- [Fixed] **A task's agent while Orca is busy.** When many agents start at once, Orca can take a few seconds to say who an agent is. A claim then recorded no agent, and its task row showed no agent icon. A claim now waits longer for Orca's answer. If it still gets none, the agent's next update fills the agent in, without changing the task's status, stage or time.

### 1.0.4

- [Fixed] **The command and skill in an installed copy.** In a copy installed from Git or the catalog, the `fishbone-progress` command, the skill and the panel's skill and release notes now find the plugin. Orca names the version it runs in a `current` file, which 1.0.3 read as a folder. The command reads it each time it runs, so it keeps working after updates. If you installed 1.0.3, press Install and Install skill once in the panel after updating.

### 1.0.3

- [Fixed] **Links to a task's workspace.** A task row links to the workspace it is worked in more reliably. A claim now retries the lookup of its agent for a few seconds, so an agent that has only just started is recorded, and the panel finds the workspace from the claim's recorded path, so the link stays when the agent cannot be found for a moment.

### 1.0.2

- [Fixed] **Working indicator.** Bars, orbit and pie can be chosen now: Orca refused them because the plugin's settings list was missing them. The agent-specific "Agent's own" option is removed, and a value saved earlier that is no longer offered shows as Spinner.

### 1.0.1

- [Improved] **The website in Orca.** The plugin's description gives the address of the website and guide.

### 1.0.0

- [New] **First release.** A live progress dashboard for every Orca worktree, inspired by Paseo Progress 1.14.7.
- [New] **Tasks.** Story points, stages, agents, quiet and blocked states, and each task's story.
- [New] **Questions.** Lettered options with a recommendation, and Record answer.
- [New] **Around the panel.** Deliverables to review, earlier runs, the status bar and notifications.
