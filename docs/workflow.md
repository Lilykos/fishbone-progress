# Working with Progress

This is the one statement of the workflow. The agent skill
(`skills/orca-progress/SKILL.md`), the panel's starter prompt, the
[dispatch template](dispatch-template.md) and `orca-progress --help` quote it;
change it here first.

## Coordinator

- One ticket per unit of work: `orca-progress ticket add "<title>" --estimate <minutes> --source <issue URL>`. Titles carry no numbering: the panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen".
- Estimates are honest guesses; the dashboard measures active time against them.
- Dispatch each worker with the ticket id and the dashboard to record on (the coordinator's own worktree path), and tell it to claim first.
- Never claim a ticket yourself: claims belong to the agent doing the work.
- Update status and stage only at handoffs (review starts, fixes start, done).
- A review that sends work back puts it back on a ticket: tell the worker to claim its ticket again, which reopens a done ticket as working at stage Fixes. Never send fixes with no ticket working on them: the panel then shows no agent at work.
- Read the dashboard with `orca-progress show`; fix a stale run line with `orca-progress run update --subtitle "<text>"`.

## Worker

- `orca-progress ticket claim <id>` first. It records your agent, workspace and worktree, and starts a ticket that has not started. Active time is counted from when a ticket starts working, which a claim does, so work you record before
  claiming shows as 0m.
- Record from your own worktree; name the coordinator's dashboard with `--dashboard "<path>"` or `ORCA_PROGRESS_DASHBOARD`. Never `cd` into the coordinator's checkout: then your claim records the wrong workspace.
- A terminal agent's `ticket claim` works as is: with no `ORCA_AGENT_SESSION_ID` it records the terminal it runs in, as `question ask` does. Only a claim refused for lacking both needs a fallback: take your own `orcaSessionId` from `orca agent list --json` and put it in `ORCA_PROGRESS_AGENT_ID` on the claim itself, since an export in one shell does not survive the next command.
- Stages: `ticket update <id> --status working --stage Build`, then `--stage Verify`, then `--status done`. Add `--stage Review` only while a review is open on the ticket; without a review open it finishes after Verify.
- `activity add "<what changed>" --ticket <id>` at milestones; `deliverable add "<title>" <path> --ticket <id>` for anything reviewable.
- When a review sends work back, `ticket claim <id>` again: it reopens a done ticket as working at stage Fixes (`--stage <name>` for another).
- Re-estimate with `ticket update <id> --estimate <minutes>` when you learn more. Nothing rewrites an estimate for you.
- `finish "<outcome>"` closes the run once every ticket is done or skipped, every question is answered and no blocker is still
  flagged (`stuck clear`).

## Reviewer

- Claim the ticket when review starts, so the dashboard names the reviewer.
- Record findings as `activity add --ticket <id>` or as a `deliverable add`, not by rewriting the worker's ticket history.
- The owner records the verdict in the panel; a review is not the reviewer's job to mark.
- A review that sends work back says so on the ticket; the worker then claims it again, which reopens it at Fixes.

## Dashboard targeting

`--dashboard <path>` (or `ORCA_PROGRESS_DASHBOARD`) changes the log a command
writes to, never where the command runs. A claim therefore still records the
worker's real workspace, and the coordinator's dashboard shows the work.

The path must already exist as a folder that is a git worktree or already has a
Progress log; a typo is refused with the log path it would have used, so it can
never create a dashboard nobody sees. Paseo's own state
(`~/.local/state/paseo-progress`) is refused.

## Report compatibility

HTML reports render as sanitized static pages in a sandbox: inline CSS and data images are supported; scripts, links, refreshes and network access are disabled. A file outside the dashboard worktree is copied into its attachments when recorded; external folders are refused. PDFs and other files open in an Orca tab by the deliverable's reference, so one copied into the attachments opens from its own copy.

For an older deliverable, `deliverable import <id> --source <the path it recorded>` copies the file you identified. Use `--run <title, number, latest or #id>` for an earlier run; `#id` identifies the run even when titles repeat. Finished runs retain their recorded paths and read their own copies. A file recorded before any run has no run: start one and add it again.
