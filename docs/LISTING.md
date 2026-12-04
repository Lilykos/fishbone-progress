# Orca community catalog listing

What to know, and what to submit, for fishbone Progress in Orca's community catalog. The catalog's rules are at <https://onorca.dev/plugins/add/>, the [listing policy](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-listing-policy.md) and the [catalog reference](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-catalog.md). Read with the release checklist below.

Nothing here is submitted through a form. fishbone Progress is listed by publishing, and the sections below say what each value comes from.

## How listing works

There is no form and no queue. The directory lists a public GitHub repository that has the `orca-plugin` topic and a `vX.Y.Z` tag. It lists the newest tag, pinned to that tag's exact commit and a hash of its files. Pushes that add no new tag change nothing, and a listed version never changes: a moved tag is refused.

- **Topic and tag.** The repository needs the `orca-plugin` topic and a `vX.Y.Z` tag. The manifest's `version` should match the tag.
- **Checks.** The catalog checks the manifest with Orca's validator and runs its safety checks by machine. Community plugins are checked, not reviewed.
- **Holds.** A release can be held under the `under-review` category, with details such as `code`, `size`, `update`, `content` or `name`. The catalog's `status.json` in [stablyai/orca-community-plugins](https://github.com/stablyai/orca-community-plugins) records each hold with its detail. The rule that a `size` hold clears with a smaller new tag, and that a `code` hold does not clear on a re-tag, is the owner's reading and is not in the catalog docs read for this file; confirm it against the status file before relying on it.
- **Never move a published tag.** A tag, once listed, is kept. Publish a new version instead.
- **The first fishbone Progress tag is v1.0.0.** The repository has no tags now. The identity is `lilykos.fishbone-progress`.

## Entry

| Field | Value |
| --- | --- |
| Name | fishbone Progress |
| Catalog id | `lilykos.fishbone-progress` (`<repository owner, lowercased>.<manifest id>`, from the `id` in `orca-plugin.json`) |
| Repository | <https://github.com/Lilykos/fishbone-progress> |
| Version | See `version` in [orca-plugin.json](../orca-plugin.json). The planned first listed tag is `v1.0.0`. |
| License | MIT ([LICENSE](../LICENSE)) |
| Execution | `trusted-worker` (shown as "Full access") |
| Requires | Orca `>=1.4.274` (`engines.orca` in `orca-plugin.json`) |
| Platform | macOS only |
| Categories | The catalog derives them from what the manifest contributes. This manifest contributes: one panel (`fishbone-progress`), one command (`fishbone-progress.open`), one status bar item, one event (`workspace.changed`), one hook (`agent.launch.before`) and three settings. The category slugs the card shows are the catalog's choice; this file does not set them. |
| Topics | `orca-plugin` (required), `orca`, `ai-agents`, `progress-dashboard`, `claude-code`. The repository has all five. |

### Catalog description

One sentence for the catalog card (160 characters or fewer):

> Live progress per worktree for long agent jobs: tickets with stages, questions for you, and finished work to review. macOS.

### Longer description

Agents run for hours and go quiet. fishbone Progress gives each worktree a live dashboard, fed by the `fishbone-progress` command that agents call as they work.

- **Tickets with stages and honest time.** Each ticket shows its stage (Build, Verify, Review, Fixes), its agent and its issue. Tickets are sized in story points (1, 2, 3, 5, 8), and a ticket's time is every minute it is working. A forecast of what is left waits for three finished tickets.
- **Questions with Record answer.** An agent's question lists lettered options with a recommendation. Record answer saves your choice and types it into the terminal of the agent that asked, when that agent is running in a terminal fishbone Progress can identify. Otherwise it gives you the answer to copy.
- **Deliverables and reviews.** Images, videos, Markdown and text preview in the panel, and PDFs open in an Orca tab. You can mark a deliverable Reviewed or Changes requested. Those marks are recorded for agents to read; they do not message or start anyone.
- **Earlier runs and Save to repo.** Browse runs lists the earlier runs of a worktree. Save to repo writes runs into a folder you pick in a git repository, and nothing is committed for you.
- **Status bar and notifications.** The focused workspace's questions and stuck tickets show in Orca's status bar. A desktop notification announces a new question in any workspace on this computer, and you can turn it off in settings.
- **No telemetry.** Progress stays in a folder on your computer, under `~/.local/state/fishbone-progress/`. fishbone Progress has no network code. The privacy section of the [guide](../docs/guide.html#privacy) says what was checked.

Limits, stated in the [guide](../docs/guide.html#limits) and the [README](../README.md#limits): macOS only; no remote workspaces (SSH and paired Orca servers show no progress yet); Record answer can fall back to copying; the forecast is work time, not wall-clock time; and Quiet means no update for over 30 minutes, not that the work has stopped.

## Capabilities declared

`orca-plugin.json` asks for eight capabilities. Orca shows each approval text before you approve, and it has no narrower version of any of them, so each text is wider than what fishbone Progress does. The table is checked against the code, and the guide's [access section](../docs/guide.html#access) says the same in more detail.

| Capability | What fishbone Progress uses it for | What the approval text covers beyond that |
| --- | --- | --- |
| `workspace:read` | Lists workspaces to find the one the panel shows, its folder, branch and status, and to look across local workspaces for the status bar and notifications. Refreshes on a focus change (`src/worker.ts`, `adapter/server.ts`). | Project lists and each workspace's terminal list. fishbone Progress uses neither. |
| `storage:own` | Remembers which questions already notified you, so each notifies once (`src/attention.ts`). | Nothing: it is the plugin's own storage. |
| `settings:own` | Reads and saves its three settings: the question mode, notifications and the working indicator (`adapter/server.ts`, `adapter/client-core.ts`). | Nothing: they are the plugin's own settings. |
| `agent:read` | Reads the agents in a workspace when it draws a run: the agent on each ticket, whether it is still running, and where Record answer can type (`adapter/server.ts`). | The approval text says fishbone Progress can be notified of agent changes. It reads only when it needs to and does not subscribe. |
| `history:read` | Reads the titles of the newest 200 past sessions in the workspace of a ticket's owner, to name a session whose agent has stopped or a live chat that Orca lists without a title. It asks only for that workspace and keeps only each session's id and title (`adapter/server.ts`, since #262). | Every workspace's past sessions, with each session's agent, branch, times, and message and token counts. The approval text still describes every workspace; only the request was narrowed. |
| `workspace:write` | Only when you press for one: shows another workspace, focuses an agent's terminal, or opens a file, Markdown link or PDF in an Orca editor tab (`adapter/server.ts`). | Renaming workspaces, hiding projects from the sidebar, and running Orca's built-in commands. fishbone Progress does none of these. |
| `notifications:show` | A desktop notification when an agent asks a new question (`src/attention.ts`). | Nothing: the notification carries the plugin's name. |
| `terminal:send` | Record answer types the recorded answer into the terminal of the asking agent, only when you press it (`adapter/server.ts`). | Opening and closing terminals, and typing or running any other command in any terminal. fishbone Progress does none of these. |

Two things are outside the capability list:

- **The `orca` command.** The worker runs Orca's own `orca` command: `orca plugin open` for **Progress: Open panel** (`src/open-panel.ts`), and `orca agent show` when an agent claims a ticket, to look up which agent it is (`server/cli.ts`). Capabilities do not gate these; the `trusted-worker` execution mode does.
- **Hooks, status bar and links.** fishbone Progress adds one environment variable, `PROGRESS_AGENT_CWD`, on agent launch (`src/worker.ts`) (the `agent.launch.before` hook). It updates its own status bar item and opens web links in your browser. Orca needs no permission for any of these.

## Images

The cover and screenshots as `orca-plugin.json` declares them. Sizes are the pixel dimensions of each file. Captions and alt text are the manifest's own strings.

| # | File | Size | Caption | Alt text |
| --- | --- | --- | --- | --- |
| Cover | `docs/catalog/cover.webp` | 1600×1000 | (cover: no caption) | The fishbone Progress logo and wordmark, the line A live progress dashboard for every worktree, and the fishbone Progress panel rising out of a sea-green wave. |
| 1 | `docs/catalog/1-dashboard.webp` | 1600×1000 | The panel mid-run: how much is done, time worked and left, and one bar segment per ticket. | The fishbone Progress panel mid-run: 3 of 9 tasks done, 1 stuck, Done ~36%, Worked 8h 4m, Left ~4h 21m, the bar, a question, a Stuck card and the Tasks list. |
| 2 | `docs/catalog/2-questions.webp` | 1600×1000 | An agent's question, with lettered options, a recommendation and Record answer. | A question in the panel and its dialog: options A (recommended), B and C with their consequences, a field for your own answer and Record answer. |
| 3 | `docs/catalog/3-points.webp` | 1600×1000 | Each ticket is sized in story points, and its time is every minute it is working. | The bar's tooltip over Task 04 (5 points, Review), ticket rows with their stage, agent, issue and running time, and Task 05's size, 3 points. |
| 4 | `docs/catalog/4-story.webp` | 1600×1000 | A ticket's story: its agent, size, issue and activity grouped by stage. | Task 05's row and its dialog: Build, claimed by the Shipping options agent, running 1h 34m, 3 points, Issue #45, and its activity under Build. |
| 5 | `docs/catalog/5-deliverables.webp` | 1600×1000 | Deliverables previewed in the panel and marked Reviewed or Changes requested. | Task 03's deliverables, one marked Reviewed and one Changes requested with a comment, beside the in-panel preview of a Markdown report. |
| 6 | `docs/catalog/6-themes-runs.webp` | 1600×1000 | The panel follows Orca's light or dark theme, and Browse runs opens earlier runs. | The Runs dialog listing this worktree's three runs, beside the fishbone Progress panel in a light and a dark theme. |

The catalog's image rules: a cover at 16:10 and at least 800×500, and up to six screenshots at least 1280×800. The set above is 1600×1000 throughout. The README uses separate, smaller images; they are not catalog images.

## Release checklist

Run in this order. Each step is a check or a command, and none of them is a release by itself.

**Release status: NOT YET DONE.** The owner is doing a final test round first. Do not tag, push a tag or create a GitHub release until the owner says so.

1. **Verify on the exact tree.** `npm run verify` exits 0 on the tree to be released, with nothing uncommitted. The coordinator runs it, one at a time.
2. **Validate the manifest.** `orca plugin validate . --json` and `orca plugin check . --json` both report valid.
3. **Bump the version in two places together.** Set `version` in `orca-plugin.json` and `package.json` to the new number (for the first listed release, `1.0.0`, which both already say). Add the release's entry to the README changelog, then commit.
4. **Commit.** One commit, with the bumped files and the regenerated `dist/` and `panel/app.js` if the build changed them. Nothing is published yet.
5. **Tag and push the tag.** `git tag -a v1.0.0 -m "fishbone Progress 1.0.0"` then `git push origin v1.0.0`. The tag points at the commit from step 4.
6. **Create the GitHub release** for the tag, with the notes below.
7. **Check the release entry.** `orca plugin release-entry . --json` prints the catalog entry for the committed HEAD. Its `commit` must equal the tag's commit (`git rev-parse v1.0.0^{commit}`). If they differ, the tag is wrong: do not move it; publish a new version.
8. **Topic.** `gh repo edit Lilykos/fishbone-progress --add-topic orca-plugin`. The topic is already set; the command is for a repository that lost it.
9. **Check the listing.** Open <https://orca.dev/plugins/Lilykos/fishbone-progress> and find `lilykos/fishbone-progress` in `status.json` in stablyai/orca-community-plugins.
10. **Wait before concluding.** Allow 24 to 72 hours before you decide anything about a hold. A hold is shown in `status.json` under the repository's `update` entry, with its reason.
11. **Never retag.** A published tag is kept; a fix is a new version with a new tag.

### Draft release notes for v1.0.0

> **fishbone Progress 1.0.0** is the first release: a live progress dashboard for every Orca worktree, inspired by Paseo Progress 1.14.7. Agents record their work with the `fishbone-progress` command, and the panel shows it as it happens.
>
> - The panel: a run header with the run's title, workspace and time, a bar with one segment per ticket, and Worked, Took and the forecast left.
> - Tickets sized in story points, with stage pills, Blocked and Quiet states and a story for each ticket.
> - Questions with lettered options and a recommendation; Record answer types the answer into the asking agent's terminal.
> - Deliverables previewed in the panel, marked Reviewed or sent back with Changes requested; earlier runs to browse, and Save to repo.
> - The status bar and a desktop notification when something needs you.
> - Install command and Install skill on the Setup card, each writing only where it says.
>
> See the README's changelog and the [guide](https://lilykos.github.io/fishbone-progress/guide.html) for details.

## Linking

[CONTRIBUTING.md](../CONTRIBUTING.md) links to this file. The README's credits and development sections are unchanged.
