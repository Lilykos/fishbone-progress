---
name: fishbone-progress
description: Keep the fishbone Progress dashboard in Orca live with MCP tools or the fishbone-progress command. Use when working through a spec or a set of tickets, on any job over 5 steps or 30 minutes, when you were given a ticket id and a dashboard path, or when the user asks for a progress dashboard.
---

# fishbone Progress

The user watches a live dashboard in Orca for this worktree. Keep it live: record each change the moment it happens, so the dashboard is a side effect of the work. Write every line for a product manager, in plain words. `fishbone-progress --help` is the reference for every command and flag.
Prefer the available fishbone Progress MCP tools when connected. Look for `progress_show`, `progress_start`, `progress_ticket_add`, `progress_ticket_claim`, `progress_ticket_update`, `progress_question_ask`, `progress_question_answer`, `progress_deliverable_add`, `progress_activity_add`, `progress_ticker`, `progress_finish`, and `fishbone_progress` (for other dashboard commands such as recap). Use the CLI below when MCP is unavailable. Do not write the same update through both interfaces. Pass the dispatched path as `dashboard`. For `progress_ticket_claim`, pass your own `ORCA_AGENT_SESSION_ID` or the session ID Orca gave you in your dispatch as `orcaSessionId`. If unavailable, claim from your shell.

## Working with fishbone Progress

- **Dispatched with a ticket id and a dashboard path?** Skip the setup and finish sections (§1, §4): claim first and record from your own worktree (§2). The coordinator owns pairing tickets to you.
- **Coordinator:** one ticket per unit of work, sized with `--points` (1, 2, 3, 5 or 8: 1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start), and `--source <issue URL>`; dispatch workers with the ticket id and the dashboard path; never claim, and leave workers' status and stage to them; when a review sends work back, dispatch the worker again with the findings.
- **Worker:** `fishbone-progress ticket claim <id> --dashboard "<the dashboard's path>"` first (it starts the ticket); then `fishbone-progress ticket update <id> --stage Build --dashboard "<the dashboard's path>"`, `fishbone-progress ticket update <id> --stage Verify --dashboard "<the dashboard's path>"`, then `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"`. Don't set Review yourself: a reviewer's claim sets it while a review is open. When a review sends work back, `fishbone-progress ticket claim <id> --stage Fixes --dashboard "<the dashboard's path>"` reopens the ticket; finish with `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"` again. Record from your own worktree with `--dashboard`, never `cd`.
- **Reviewer:** `fishbone-progress ticket claim <id> --stage Review --dashboard "<the dashboard's path>"` when review starts, then record findings as `fishbone-progress activity add "<what changed>" --ticket <id> --dashboard "<the dashboard's path>"` or `fishbone-progress deliverable add "<title>" <path> --ticket <id> --dashboard "<the dashboard's path>"` on the ticket, never by rewriting the worker's history; a review that sends work back says so in an activity, and the worker's Fixes claim reopens the ticket. Mark it done if the review passes: `fishbone-progress ticket update <id> --status done --dashboard "<the dashboard's path>"`.
- **Everyone:** always pass `--ticket` on activity and deliverables (the panel shows them only in their task's dialog), and record on your ticket at least every 10 minutes: after 15 minutes with nothing recorded the panel can show the run as possibly stale; a working ticket with no update for over 30 minutes shows as Quiet. Deliverables and `ticker set` don't count as updates. `--dashboard "<the dashboard's path>"` or `FISHBONE_PROGRESS_DASHBOARD` names the coordinator's log from any worktree; a Claude Code subagent in its own `.claude/worktrees/<name>` checkout needs no flag (`PROGRESS_AGENT_CWD` records it on the launching agent's dashboard). A claim names your Orca session or records the terminal it runs in; only one refused for lacking both needs `FISHBONE_PROGRESS_AGENT_ID` set to your `orcaSessionId` from `orca agent list --json`, on the claim itself.

## 1. Set up

Run `fishbone-progress show` and continue an open run for this job. A Finished run is closed, so `fishbone-progress start "<title>"` a new one. A plain `start` refuses while a run is unfinished: continue that run, or pass `--replace` only when the user asks to abandon that run. Then add every ticket in order:

- Title each task without a number: the panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen".
- Give each a `--points` size by the rubric in Working with fishbone Progress, plus `--waits-for` when it can't start before another and `--source` when a spec file or issue describes it.

Done when `show` lists every ticket with its points.

## 2. Work

Claim the ticket you work before anything else (above). Time counts from the claim, so work recorded before it shows as 0m. If you only coordinate, don't claim.

Move each ticket through Build, Verify and done (Working, above). A ticket another session adds is part of the plan: work it in order. Along the way record what the user would want to see, always with `--ticket` (forms in Working and the snippet below): a deliverable for anything reviewable, an activity for milestones, and optionally a ticker for what you are doing right now (it shows until the next ticket update or activity).

- Keep the size honest: points are relative size, not hours. The dashboard shows the time worked on each ticket: every minute it is working. When you learn more, re-size with `fishbone-progress ticket update <id> --points <n> --dashboard "<the dashboard's path>"`; nothing re-sizes it for you. A working ticket with no update for over 30 minutes shows as Quiet: uncertainty, not a blocker, so keep recording.
- `fishbone-progress ticket update <id> --status blocked --dashboard "<the dashboard's path>"` and `fishbone-progress stuck set "<reason>" --ticket <id> --dashboard "<the dashboard's path>"` are for things outside the run, like a service that's down or missing access.
- In a subagent's or dispatched worker's prompt, with the ticket id and the dashboard path filled in (a terminal claim records its terminal; only a claim refused for lacking session and terminal needs `FISHBONE_PROGRESS_AGENT_ID` from `orca agent list --json`, on the claim itself):

  ```text
  Record progress on the fishbone Progress dashboard as you work, from your own worktree:
  fishbone-progress ticket claim T03 --dashboard "<the dashboard's path>"
  fishbone-progress ticket update T03 --stage Build --dashboard "<the dashboard's path>"
  fishbone-progress ticket update T03 --stage Verify --dashboard "<the dashboard's path>"
  fishbone-progress activity add "<what changed>" --ticket T03 --dashboard "<the dashboard's path>"
  fishbone-progress deliverable add "<title>" <path> --ticket T03 --dashboard "<the dashboard's path>"
  fishbone-progress ticket update T03 --points <n> --dashboard "<the dashboard's path>"
  fishbone-progress ticket update T03 --status done --dashboard "<the dashboard's path>"
  ```

- An HTML deliverable previews in the panel as a static, offline page: keep its CSS inline and its images as `data:` URIs, with no scripts or `http(s)` resources (`deliverable add --help` has the details). A file outside the dashboard's worktree is copied into its attachments.

### Reviews

A deliverable is "Ready to review" until the owner says otherwise in the panel: "Reviewed", or "Changes requested" with a short comment. Only the owner records either. Read the state and every changes request with `show` or `recap`, then address each one with a new or corrected deliverable on the same ticket. The owner's verdict is separate from the ticket: close your ticket after Verify as usual.

## 3. Ask

When a decision belongs to the user, ask it with `fishbone-progress question ask "<title>" "<question>" --option "A=<label> | <consequence>" --recommend <letter> --ticket <id> --dashboard "<the dashboard's path>"`, lettered `--option`s and your `--recommend`. Read `fishbone-progress question ask --help` before your first question; it defines a big question, marked with `--big "<the test it meets>"`.

The user picks the question mode in Orca's Settings, and `question ask` prints what that mode means for this question. Do what it prints. Record the reply with `fishbone-progress question answer <question id> <choice> --words "<their words>" --dashboard "<the dashboard's path>"`, and do what that prints too.

The user can also answer in the panel: `show` marks it as recorded in the panel until you confirm it with `fishbone-progress question answer <question id> <choice> --dashboard "<the dashboard's path>"`; do that, and never overwrite their answer. An answer can also reach you as mail from the coordinator.

Run `show` first: if it says the answer was recorded in the panel, confirm it with `question answer`; if it is already answered without that, leave it alone, unless the mail corrects an answer you recorded yourself. When the question is about how something looks, attach the file with `--file`. Answer questions in chat and add detail with `question update <id> --background --dashboard "<the dashboard's path>"`; if it changes your mind, pass the new `--recommend` too.

## 4. Finish

The job is over when every ticket is done or skipped, every question is answered and no blocker is still flagged (`stuck clear`). While questions wait on the user, leave the run open and tell the user in chat which ones. Then finish with `fishbone-progress finish "<outcome>" --dashboard "<the dashboard's path>"`, and settle whatever it lists if it refuses.

Done when `show` says Finished with the right outcome.

To hand the work to another agent, copy `fishbone-progress recap`, or `fishbone-progress recap --run "<title>"` for an earlier run.
