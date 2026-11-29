---
name: orca-progress
description: Keep the Orca Progress dashboard live with the orca-progress command. Use when working through a spec or a set of tickets, on any job over 5 steps or 30 minutes, or when the user asks for a progress dashboard.
---

# Orca progress

The user watches a live dashboard in Orca for this worktree. Keep it live: record each change the moment it happens, so the dashboard is a side effect of the work. Write every line for a product manager, in plain words.

`orca-progress --help` is the reference for every command and flag.

## Working with Progress

The workflow is stated once here and in `docs/workflow.md`; the starter prompt, the dispatch template and `--help` quote it.

- **Coordinator:** one ticket per unit of work, with an honest `--estimate` and `--source <issue URL>`; dispatch workers with the ticket id and the dashboard path; never claim; update status and stage only at handoffs.
- **Worker:** `orca-progress ticket claim <id> --dashboard "<the dashboard's path>"` first (it also starts the ticket); record Build and Verify stages, and Review when the ticket is being reviewed; `activity add --ticket` at milestones; re-estimate with `ticket update --estimate` when you learn more; `deliverable add` for reports (one recorded from your own worktree is copied into the dashboard's attachments, so it previews there; `deliverable import <id> --source <the path it recorded> [--run <title or number>]` copies the file of one recorded before that). Record from your own worktree with `--dashboard`, never `cd`.
- **Reviewer:** `ticket claim <id> --stage Review` when review starts, and record findings as activity or a deliverable. A review that sends work back puts it back on a ticket: the worker runs `ticket claim <id> --stage Fixes`, which reopens a done ticket.

## 1. Set up

Run `show` and continue an open run for this job. A Finished run is closed, so `start` a new one. A plain `start` refuses while a run is unfinished: continue that run, or pass `--replace` only when the user asks to abandon that run. Then add every ticket in order:

- Title each task without a number, like `"Login screen"`. The panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen".
- Give each an `--estimate`, plus `--waits-for` when it can't start before another and `--source` when a spec file or issue describes it.
- For a job without tickets, add its steps the same way: the word is always Task, so `--item-label` no longer changes it.

Done when `show` lists every ticket with an estimate.

## 2. Work

Claim the ticket you work before anything else: `orca-progress ticket claim <id> --dashboard "<this worktree>"` when the log belongs to another worktree. It sets a ticket that hasn't started to working, records your agent and worktree, and a blocked ticket stays blocked. Active time is counted from when a ticket starts working, which a claim does, so work recorded before it shows as 0m. If you only coordinate, don't claim: the ticket keeps its worker's owner through your updates.

- A terminal agent's `ticket claim` works as is: with no `ORCA_AGENT_SESSION_ID` it records the terminal it runs in, as `question ask` does. Only a claim refused for lacking both needs a fallback: take your own `orcaSessionId` from `orca agent list --json` and put it in `ORCA_PROGRESS_AGENT_ID` on the claim itself, since an export in one shell does not survive the next command.

Move each ticket through `--status working --stage Build`, then `--stage Verify`, then `--status done`; add `--stage Review` only while a review is open on the ticket; without a review open it finishes after Verify. A ticket another session adds is part of the plan: work it in order. Along the way record what the user would want to see: `deliverable add` for anything reviewable, `activity add` for milestones, `ticker set` for what you are doing right now. Tag each with `--ticket` unless it covers the whole run.

- Keep estimates honest: the dashboard measures active time against them. When you learn more, re-estimate with `orca-progress ticket update <id> --estimate <minutes> --dashboard "<this worktree>"`; `show` offers the median active time of this worktree's finished tickets as a suggestion, and nothing applies one for you. A ticket past its estimate with no update shows "No Progress update for …": uncertainty, not a blocker, so keep recording.
- `--status blocked` and `stuck set` are for things outside the run, like a service that's down or missing access.
- An Orca worker you dispatch to another worktree records on this worktree's dashboard with `--dashboard <this worktree>`; the coordinator's prompt says so, and the worker's claim records its own workspace.
- In a subagent's prompt, with the ticket id filled in:

  ```text
  Record progress on the Orca dashboard as you work, from your own worktree:
  orca-progress ticket claim T03 --dashboard "<this worktree>"
  orca-progress ticket update T03 --stage <stage> --dashboard "<this worktree>"
  orca-progress activity add "<what changed>" --ticket T03 --dashboard "<this worktree>"
  ```

- An HTML deliverable opens in the Progress panel's preview as a static page, drawn offline: its markup, its inline CSS and its `data:` images. Scripts, refresh redirects, event handlers and link targets are removed, so the report cannot reach the web and an interactive page will not run there. Write it self-contained: CSS in the page, images embedded as `data:` URIs, and no `http(s)` styles, fonts, media or scripts; draw a chart as static SVG or a `data:` image, not with a script. For a clickable or scripted version, open the page in your own browser: the preview offers its path to copy.

### Reviews

A deliverable is "Ready to review" until the owner says otherwise in the panel: "Reviewed", or "Changes requested" with a short comment. Only the owner records either. Read the state and every changes request with `show` or `recap`, then address each one with a new or corrected deliverable. A review is not your job and not a ticket's completion: keep working and close the ticket yourself.

## 3. Ask

When a decision belongs to the user, ask it with `question ask`, lettered `--option`s and your `--recommend`. Read `orca-progress question ask --help` before your first question; it defines a big question, marked with `--big "<the test it meets>"`.

The user picks the question mode in Orca's Settings, and `question ask` prints what that mode means for this question. Do what it prints. Record the reply with `question answer <id> <choice> --words "<their words>" --dashboard "<this worktree>"`, and do what that prints too.

The user can also answer in the panel: `show` marks it as recorded in the panel until you confirm it with `question answer <id> <choice> --dashboard "<this worktree>"`; do that, and never overwrite their answer. An answer can also reach you as mail from the coordinator. Run `show` first: if it says the answer was recorded in the panel, confirm it with `question answer`; if it is already answered without that, leave it alone, unless the mail corrects an answer you recorded yourself. When the question is about how something looks, attach the file with `--file`. Answer questions in chat and add detail with `question update <id> --background --dashboard "<this worktree>"`; if it changes your mind, pass the new `--recommend` too.

## 4. Finish

The job is over when every ticket is done or skipped, every question is answered and no blocker is still flagged (`stuck clear`). While questions wait on the user, leave the run open and tell the user in chat which ones. Then `finish` with a one-line outcome (with `--dashboard "<this worktree>"` when the log is another worktree's), and settle whatever it lists if it refuses.

Done when `show` says Finished with the right outcome.

To hand the work to another agent, copy `orca-progress recap`, or `orca-progress recap --run "<title>"` for an earlier run.
