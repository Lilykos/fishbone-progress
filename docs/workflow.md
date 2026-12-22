# Working with fishbone Progress

This is the one statement of the workflow. The agent skill
(`skills/fishbone-progress/SKILL.md`), the panel's starter prompt, the
[dispatch template](dispatch-template.md) and `fishbone-progress --help` quote it;
change it here first.

Use the Progress MCP tools when available or the CLI examples below. Both write to the same dashboard. Record each update once. For a dispatched task, pass the coordinator’s worktree path as the MCP `dashboard` field or the CLI `--dashboard` flag. For `progress_ticket_claim`, pass your own `ORCA_AGENT_SESSION_ID` as `orcaSessionId` when available. If MCP lacks identity, use your session ID from the Orca dispatch or claim from your shell. Never guess from a list of agents.

## What the panel shows from you

Each task row shows its title, its state (the stage, Blocked or a wait), the chat that claimed it (or, with no live chat, the worktree it was worked in), its `--source` (a GitHub issue or PR gets an Issue button), and its time: how long it has been working and how long ago it was updated, or what it took once done. The ticket's size in points sits in its dialog. Titles carry no numbering: the panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen". A task's dialog lists its activity under each stage, and its deliverables with the owner's verdict. A deliverable without `--ticket` shows nowhere in the live panel, and a note without one only under whichever tasks were working then: always pass `--ticket`.

A row's chat, or its worktree when no chat is live, opens that workspace in Orca while Orca still lists it. The workspace is found through the live agent, the claim's workspace or the claim's recorded path; otherwise the name is plain text.

Record on your ticket (`ticket update` or `activity add --ticket`) at least every 10 minutes. After 15 minutes with nothing recorded the panel can show the run as possibly stale, and a working ticket with no update for over 30 minutes shows as Quiet (`show` says "No progress update for …"). A ticket's time is every minute it is working, whether or not it recorded anything. Deliverables and `ticker set` don't count as updates.

## Coordinator

- `fishbone-progress show` first: continue an open run, or `start "<title>"` a new one.
- One ticket per unit of work: `fishbone-progress ticket add "<title>" --points <1|2|3|5|8> --source <issue URL> --dashboard "<the dashboard's path>"`, plus `--waits-for <id>` when it can't start before another. Size every ticket with `--points` 1, 2, 3, 5 or 8: 1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start. Points are relative size, not hours. The dashboard shows the percent done by points and the time worked on each ticket.
- Dispatch each worker with the ticket id and the dashboard to record on (your own worktree path), and tell it to claim first.
- Never claim a ticket yourself, and leave workers' status and stage alone: their claims and updates set them.
- When a review sends work back, dispatch the worker again with the findings: it claims with `fishbone-progress ticket claim <id> --stage Fixes --dashboard "<the dashboard's path>"`, which reopens its ticket. A reviewer's note alone never reaches a worker that has finished.
- `finish "<outcome>"` once every ticket is done or skipped, every question is answered and no blocker is still flagged (`stuck clear`). Fix a wrong run title with `run update --title "<text>"`.

## Worker

- `fishbone-progress ticket claim <id> --dashboard "<the dashboard's path>"` first. It records your agent and worktree and starts the ticket; work recorded before it shows as 0m. A claim names your Orca session, or in a terminal it records the terminal it runs in; only a claim refused for lacking both needs `FISHBONE_PROGRESS_AGENT_ID` set to your `orcaSessionId` from `orca agent list --json`, on the claim itself.
- Record from your own worktree, always with the same `--dashboard` (or `FISHBONE_PROGRESS_DASHBOARD`). Never `cd` into the coordinator's checkout: then your claim records the wrong workspace.
- `fishbone-progress ticket update <id> --stage Build --dashboard "<the dashboard's path>"`, then `fishbone-progress ticket update <id> --stage Verify --dashboard "<the dashboard's path>"`, then `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"`. Don't set Review yourself: a reviewer's claim sets it while a review is open.
- `fishbone-progress activity add "<what changed>" --ticket <id> --dashboard "<the dashboard's path>"` at milestones; `fishbone-progress deliverable add "<title>" <path> --ticket <id> --dashboard "<the dashboard's path>"` for anything reviewable; `fishbone-progress ticket update <id> --points <n> --dashboard "<the dashboard's path>"` when you learn more (nothing re-sizes a ticket for you; the rubric is the one above).
- When a review sends work back, `fishbone-progress ticket claim <id> --stage Fixes --dashboard "<the dashboard's path>"`: it reopens a done ticket. Finish with `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"` again.
- Ask the user instead of guessing: `fishbone-progress question ask "<title>" "<question>" --option "A=<label> | <consequence>" --recommend <letter> --ticket <id> --dashboard "<the dashboard's path>"` (read `fishbone-progress question ask --help` first). `fishbone-progress ticket update <id> --status blocked --dashboard "<the dashboard's path>"` and `fishbone-progress stuck set "<reason>" --ticket <id> --dashboard "<the dashboard's path>"` are only for things outside the run, like a service that's down or missing access.

## Reviewer

- `fishbone-progress ticket claim <id> --stage Review --dashboard "<the dashboard's path>"` when review starts, so the panel names the reviewer and shows the review.
- Record findings as `fishbone-progress activity add "<what changed>" --ticket <id> --dashboard "<the dashboard's path>"` or `fishbone-progress deliverable add "<title>" <path> --ticket <id> --dashboard "<the dashboard's path>"`, never by rewriting the worker's history.
- A review that passes: `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"`. One that sends work back says so in an activity; the worker's Fixes claim takes the ticket back.

## The owner's verdict on a deliverable

Each deliverable is Ready to review until the owner marks it Reviewed or Changes requested in the panel; only the owner does. `show` and `recap` print every change requested: answer each with a corrected deliverable on the same ticket.

## Dashboard targeting

`--dashboard <path>` (or `FISHBONE_PROGRESS_DASHBOARD`) changes the log a command
writes to, never where the command runs. A claim therefore still records the
worker's real workspace, and the coordinator's dashboard shows the work.

The path must already exist as a folder that is a git worktree or already has a
fishbone Progress log; a typo is refused with the log path it would have used, so it can
never create a dashboard nobody sees. Paseo's own state
(`~/.local/state/paseo-progress`) is refused.

A Claude Code subagent in its own `.claude/worktrees/<name>` checkout needs no
flag: Orca's launch hook sets `PROGRESS_AGENT_CWD`, and its commands record on
the launching agent's dashboard.

## Report compatibility

HTML reports render as sanitized static pages in a sandbox: inline CSS and data images are supported; scripts, links, refreshes and network access are disabled. A file outside the dashboard worktree is copied into its attachments when recorded; external folders are refused. PDFs and other files open in an Orca tab by the deliverable's reference, so one copied into the attachments opens from its own copy.

For an older deliverable, `deliverable import <id> --source <the path it recorded>` copies the file you identified. Use `--run <title, number, latest or #id>` for an earlier run; `#id` identifies the run even when titles repeat. Finished runs retain their recorded paths and read their own copies. A file recorded before any run has no run: start one and add it again.
