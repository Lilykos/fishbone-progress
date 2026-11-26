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
- **Worker:** `orca-progress ticket claim <id> --dashboard "<the dashboard's path>"` first (it also starts the ticket); record each stage Build → Verify → Review; `activity add --ticket` at milestones; re-estimate with `ticket update --estimate` when you learn more; `deliverable add` for reports (one recorded from your own worktree is copied into the dashboard's attachments, so it previews there; `deliverable import <id> --source <the path it recorded> [--run <title or number>]` copies the file of one recorded before that). Record from your own worktree with `--dashboard`, never `cd`.
- **Reviewer:** claim the ticket when review starts, and record findings as activity or a deliverable.

## 1. Set up

Run `show` and continue an open run for this job. A Finished run is closed, so `start` a new one. A plain `start` refuses while a run is unfinished: continue that run, or pass `--replace` only when the user asks to abandon that run. Then add every ticket in order:

- Title each `"Ticket 01: <title>"`. The dashboard shortens titles to that prefix.
- Give each an `--estimate`, plus `--waits-for` when it can't start before another and `--source` when a spec file or issue describes it.
- For a job without tickets, add its steps and pass `--item-label Step` to `start`.

Done when `show` lists every ticket with an estimate.

## 2. Work

Claim the ticket you work before anything else: `orca-progress ticket claim <id> --dashboard "<this worktree>"` when the log belongs to another worktree. It sets a ticket that hasn't started to working, records your agent and worktree, and a blocked ticket stays blocked. If you only coordinate, don't claim: the ticket keeps its worker's owner through your updates.

Move each ticket through `--status working --stage Build`, then the stages `Verify` and `Review`, then `--status done`. A ticket another session adds is part of the plan: work it in order. Along the way record what the user would want to see: `deliverable add` for anything reviewable, `activity add` for milestones, `ticker set` for what you are doing right now. Tag each with `--ticket` unless it covers the whole run.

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

- An HTML deliverable opens in the Progress panel's preview, a sandboxed frame. Write the page for it:
  - Keep it self-contained, with its CSS in the page and images embedded as data URIs. The frame's own policy allows inline styles and scripts and data: images, fonts and media, and blocks everything from the web.
  - Keep the page's state in variables: localStorage, sessionStorage, cookies and IndexedDB throw. Show messages in the page: `alert`, `confirm`, `prompt` and `window.open` do nothing (`confirm` false, `prompt` null), and a form never submits.
  - To copy text, select a hidden textarea and call `document.execCommand("copy")`; `navigator.clipboard` throws. Check that each script parses first: one syntax error stops that whole script, and the page can open blank.

### Reviews

A deliverable is "Ready to review" until the owner says otherwise in the panel: "Reviewed", or "Changes requested" with a short comment. Only the owner records either. Read the state and every changes request with `show` or `recap`, then address each one with a new or corrected deliverable. A review is not your job and not a ticket's completion: keep working and close the ticket yourself.

## 3. Ask

When a decision belongs to the user, ask it with `question ask`, lettered `--option`s and your `--recommend`. Read `orca-progress question ask --help` before your first question; it defines a big question, marked with `--big "<the test it meets>"`.

The user picks the question mode in Orca's Settings, and `question ask` prints what that mode means for this question. Do what it prints. Record the reply with `question answer <id> <choice> --words "<their words>" --dashboard "<this worktree>"`, and do what that prints too.

The user can also answer in the panel: `show` marks it as recorded in the panel until you confirm it with `question answer`; do that, and never overwrite their answer. When the question is about how something looks, attach the file with `--file`. Answer questions in chat and add detail with `question update <id> --background --dashboard "<this worktree>"`; if it changes your mind, pass the new `--recommend` too.

## 4. Finish

The job is over when every ticket is done or skipped and every question is answered. While questions wait on the user, leave the run open and tell the user in chat which ones. Then `finish` with a one-line outcome (with `--dashboard "<this worktree>"` when the log is another worktree's), and settle whatever it lists if it refuses.

Done when `show` says Finished with the right outcome.

To hand the work to another agent, copy `orca-progress recap`, or `orca-progress recap --run "<title>"` for an earlier run.
