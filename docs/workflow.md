# Working with Progress

This is the one statement of the workflow. The agent skill
(`skills/orca-progress/SKILL.md`), the panel's starter prompt, the
[dispatch template](dispatch-template.md) and `orca-progress --help` quote it;
change it here first.

## Coordinator

- One ticket per unit of work: `orca-progress ticket add "<title>" --estimate <minutes> --source <issue URL>`.
- Estimates are honest guesses; the dashboard measures active time against them.
- Dispatch each worker with the ticket id and the dashboard to record on (the coordinator's own worktree path), and tell it to claim first.
- Never claim a ticket yourself: claims belong to the agent doing the work.
- Update status and stage only at handoffs (review starts, fixes start, done).
- Read the dashboard with `orca-progress show`; fix a stale run line with `orca-progress run update --subtitle "<text>"`.

## Worker

- `orca-progress ticket claim <id>` first. It records your agent, workspace and worktree, and starts a ticket that has not started.
- Record from your own worktree; name the coordinator's dashboard with `--dashboard "<path>"` or `ORCA_PROGRESS_DASHBOARD`. Never `cd` into the coordinator's checkout: then your claim records the wrong workspace.
- Stages: `ticket update <id> --status working --stage Build`, then `--stage Verify`, `--stage Review`, then `--status done`.
- `activity add "<what changed>" --ticket <id>` at milestones; `deliverable add "<title>" <path> --ticket <id>` for anything reviewable.
- A file recorded before any run is started belongs to no run: a pending one gets no import command, only the advice to start a run and add it again, because the first run reuses the same ids.
- A deliverable whose file is outside the dashboard's worktree — your own checkout, a scratchpad — is copied into the dashboard's own attachments when you record it, so the panel previews it and the copy outlives your worktree. A folder outside is refused: record its files. `deliverable import <id> --source <the path it recorded>` copies the file of a deliverable recorded before that, in this run or an earlier one (an earlier or finished run keeps the path it recorded; the panel reads the copy recorded for that run and deliverable, and a copy is never rewritten once made). `--source` is the path you saw on the row, so a log alone never picks a file to copy; `--run <title, number, latest or #id>` names an earlier run when the live one reuses the id (`#<id>` is the run's own id, for when titles repeat; the commands a refusal suggests always use it — the deferred hint a pending `add` prints included — so a hint still repairs the same run after another one starts).
- Re-estimate with `ticket update <id> --estimate <minutes>` when you learn more. Nothing rewrites an estimate for you.
- `finish "<outcome>"` closes the run once every ticket is done or skipped and every question is answered.

## Reviewer

- Claim the ticket when review starts, so the dashboard names the reviewer.
- Record findings as `activity add --ticket <id>` or as a `deliverable add`, not by rewriting the worker's ticket history.
- The owner records the verdict in the panel; a review is not the reviewer's job to mark.

## Dashboard targeting

`--dashboard <path>` (or `ORCA_PROGRESS_DASHBOARD`) changes the log a command
writes to, never where the command runs. A claim therefore still records the
worker's real workspace, and the coordinator's dashboard shows the work.

The path must already exist as a folder that is a git worktree or already has a
Progress log; a typo is refused with the log path it would have used, so it can
never create a dashboard nobody sees. Paseo's own state
(`~/.local/state/paseo-progress`) is refused.
