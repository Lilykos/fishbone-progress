<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.svg">
    <img src="docs/wordmark.svg" alt="fishbone Progress" width="380">
  </picture>
</p>

<p align="center"><strong>See which coding agents need you, right in Orca.</strong></p>

<p align="center"><a href="#install">Install</a> · <a href="https://lilykos.github.io/fishbone-progress/">Website</a> · <a href="https://lilykos.github.io/fishbone-progress/guide.html">Guide</a> · <a href="https://lilykos.github.io/fishbone-progress/guide.html#mcp">MCP tools</a></p>

Four agents are redesigning checkout. One needs to know what to show when a delivery date is missing. Another hasn’t posted an update in 47 minutes. **fishbone Progress** shows you both in one live dashboard, so you can step in without reading four chats.

<p align="center">
  <a href="https://lilykos.github.io/fishbone-progress/#demo">
    <img src="docs/media/cover.webp" width="760" alt="The checkout dashboard in Orca shows three of nine tasks done and one quiet task."><br>
    <strong>▶ Watch the 36-second demo</strong>
  </a>
</p>

## How it works

Each local worktree has its own dashboard. Agents use the [skill](skills/fishbone-progress/SKILL.md) to report what they’re working on through **12 MCP tools** or the **CLI**. The panel updates as they record changes.

- **Follow the work.** See who owns each task, what changed and which task it’s waiting for. Open a task to jump to its agent or GitHub issue.
- **Spot delays.** A working task goes **Quiet** after more than 30 minutes without an update. **Stuck** shows blockers agents reported.
- **Answer questions.** Get a notification, compare options and send a decision back to the asking agent from the panel.
- **Review the result.** Preview screenshots, videos and reports beside the task. Mark them reviewed or request changes.
- **Estimate what’s left.** The progress bar weighs tasks by size. After three completed tasks, the panel estimates remaining effort from the pace so far.

<details>
<summary>Explore the dashboard, questions and task history</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-dark.webp">
    <img src="docs/screenshots/panel-light.webp" width="500" alt="The fishbone Progress panel for the run Checkout redesign: 3 of 9 tasks done, Done about 36%, Worked 9h 2m, Left about 4h 21m, and the Tasks list with tasks in Review, Build and Verify, one quiet, one waiting and one not started.">
  </picture>
</p>

| A question | A task's story |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/question-dark.webp"><img src="docs/screenshots/question-light.webp" alt="Question Q1, Delivery dates, with options A (recommended), B and C, a field for your own answer and Record answer."></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ticket-dialog-dark.webp"><img src="docs/screenshots/ticket-dialog-light.webp" alt="Task 05, Shipping options and dates: in Build, claimed by the Shipping options agent, 3 points, Issue #45, and its activity."></picture> |

</details>

## Install

Requires a local macOS workspace, Orca 1.4.276+ and Node.js 22.18+ on the 22.x line or 23.6+.

```sh
orca plugin install https://github.com/Lilykos/fishbone-progress
```

1. Approve the permissions and open **Progress: Open panel** in Orca’s command palette.
2. Click **Install command** and **Install skill**. Orca needs both Node.js and `~/.local/bin/fishbone-progress` on its `PATH`.
3. To use MCP, enable fishbone Progress under **Settings → MCP servers → From plugins** for your agents and workspaces. The CLI works on its own.

Start a fresh agent session and try this prompt.

> Use fishbone Progress to track a review of this repo. Start a run, make a task for each area you check, and attach a short report. Ask me in the panel if you need a decision.

[Setup and troubleshooting](https://lilykos.github.io/fishbone-progress/guide.html) · [Agent workflow](docs/workflow.md) · [CLI examples](https://lilykos.github.io/fishbone-progress/guide.html#command)

## Your data and its access

Runs stay in `~/.local/state/fishbone-progress/` outside the repo unless you choose **Save to repo**. The plugin sends no telemetry. The MCP server runs locally and its results become part of the agent session.

Orca grants the plugin permission to run code as your user. **Record answer** can type your reply into the asking agent’s terminal. [See what each permission allows](https://lilykos.github.io/fishbone-progress/guide.html#access).

<details>
<summary>Update or uninstall</summary>

Update with `orca plugin update lilykos.fishbone-progress`. An update that adds the MCP server needs approval again.

## Uninstall

1. Open **Settings → Setup** in the panel and choose **Remove**, or run `fishbone-progress uninstall`. This removes the command and skill the plugin installed, including a skill managed through skillshare. Files put there by other tools stay in place.
2. Run `orca plugin uninstall lilykos.fishbone-progress`. To erase your local run history too, delete `~/.local/state/fishbone-progress/`.

</details>

## Credits

Based on [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) by [Steve Castaneda](https://github.com/stevecastaneda). The [MIT license](LICENSE) retains his copyright notice. The wordmark uses Antonio (OFL).

[Contributing](CONTRIBUTING.md) · [Upstream changes](UPSTREAM.md) · [Third-party licenses](THIRD-PARTY-LICENSES.md)

<details>
<summary>Changelog</summary>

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

</details>
