---
name: orca-progress
description: Keep the Orca Progress dashboard live with the orca-progress command. Use when working through a spec or a set of tickets, on any job over 5 steps or 30 minutes, or when the user asks for a progress dashboard.
---

# Orca progress

The user watches a live dashboard in Orca for this worktree. Keep it live: record each change the moment it happens, so the dashboard is a side effect of the work. Write every line for a product manager, in plain words.

Run the `orca-progress` command from inside the worktree. `orca-progress --help` is the reference for every command and flag.

## 1. Set up

Run `show` and continue an open run for this job. A Finished run is closed, so `start` a new one, then add every ticket in order:

- Title each `"Ticket 01: <title>"`. The dashboard shortens titles to that prefix.
- Give each an `--estimate`, plus `--waits-for` when it can't start before another and `--source` when a spec file or issue describes it.
- For a job without tickets, add its steps and pass `--item-label Step` to `start`.
- `start` refuses while a run is unfinished and prints what is still open, with how to inspect or continue it. Pass `--replace` only when the user asks to abandon that run; its events stay in the file but leave the dashboard.

Done when `show` lists every ticket with an estimate.

## 2. Work

Move each ticket through `--status working --stage Build`, then the stages `Review`, `Fixes` and `Verify`, then `--status done`. Along the way, record what the user would want to see: `deliverable add` for anything reviewable, `activity add` for milestones, `ticker set` for what you are doing right now. Tag each with `--ticket` unless it covers the whole run.

- An HTML deliverable opens in the Progress panel's preview in Orca, a sandboxed frame. Write the page for it:
  - Keep it self-contained, with its CSS in the page and images embedded as data URIs. The preview blocks every script, style and image from the web.
  - Keep the page's state in variables. localStorage, sessionStorage, cookies and IndexedDB throw an error.
  - Show messages in the page. `alert`, `confirm`, `prompt` and `window.open` do nothing. `confirm` returns false and `prompt` returns null.
  - Handle form input in a script. A form never submits.
  - To copy text, select a hidden textarea and call `document.execCommand("copy")`. `navigator.clipboard` throws an error.
  - Check that each script parses before you add the page. One syntax error stops that whole script, and the page can open blank.
- A ticket past its estimate with no recorded update shows "No Progress update for …" on the dashboard. That is uncertainty, not a blocker: keep recording, and leave `--estimate` as your honest estimate rather than inflating it to silence the line.
- Keep estimates honest: the dashboard measures active time against them, and the percent done is only as good as they are. When you learn more, re-estimate with `orca-progress ticket update T03 --estimate <minutes>`; `show` offers the median active time of this worktree's finished tickets as a suggestion, and nothing applies one for you.
- A ticket another session adds is part of the plan. Work it in order.
- `--status blocked` and `stuck set` are for things outside the run, like a service that's down or missing access.
- Put this in a subagent's prompt, with the ticket id filled in. While you wait on it, its updates are the dashboard's only sign the work is moving:

  ```text
  Record progress on the Orca dashboard as you work, with the orca-progress
  command, run from inside this worktree.
  - at each new stage: orca-progress ticket update T03 --stage <stage>
  - between stages:    orca-progress ticker set "<what you are doing now>"
  ```
- An Orca worker you dispatch to another worktree records on this worktree's dashboard too: put this worktree's path in its prompt and have it run the command from there, as in `cd "<this worktree's path>" && orca-progress ticket update T03 --stage Build`.
- Claim the ticket you are working on: `orca-progress ticket claim T03`, run from the same place you record that ticket. The dashboard then shows your agent and your workspace on the ticket while it isn't finished, and claiming a ticket that hasn't started also sets it to working, so the dashboard's working count matches the workers. A blocked ticket stays blocked, and you still update the stage as you go. Claim when you start the work and again when review starts, and note in your dispatch prompt that the worker claims its own ticket. A claim also records where and how you run, so the panel can find your live agent; a claim made by an older version recorded neither, so it stays unknown until you claim that ticket again. If you only coordinate, don't claim: the ticket keeps its worker's owner through your status, stage and note updates, so the dashboard never says the coordinator is doing the work.

### Reviews

A deliverable you add is "Ready to review" until the owner says otherwise in the panel: either "Reviewed", or "Changes requested" with a short comment. Only a changes request carries a comment, and only the owner records either; recording one messages nobody. Run `orca-progress show`, or `orca-progress recap`, to read the state and every changes request in full, then address each one with a new or corrected deliverable. A review is not the agent's job and not a ticket's completion, so keep working the ticket and closing it yourself.

### Signs of life

Touching a ticket counts as a sign of life. `orca-progress ticket update T03 --status working --stage Build` restarts the ticket's freshness clock even when it repeats the status and stage the ticket already has, and `orca-progress activity add "Resumed after the pause" --ticket T03` does the same. A working ticket that goes quiet for longer than its estimate shows "No Progress update for …": after a pause, touch every ticket that is still running before you carry on, and a coordinator should touch each running ticket on behalf of its worker. Set `orca-progress ticker set "<what you are doing now>"` after the activity it summarizes: a later ticket update or activity entry clears an older "Now" line.

Done when every ticket is done or skipped, or waits on a question.

## 3. Ask

When a decision belongs to the user, ask it with `question ask`, lettered `--option`s and your `--recommend`. Read `orca-progress question ask --help` before your first question. It defines a big question, which you mark with `--big "<the test it meets>"`.

The user picks the question mode in Orca's Settings, and `question ask` prints what that mode means for this question. Do what it prints. Record the user's reply ("Q7 A", or their own words) with `question answer Q7 A --words "<their words>"`, and do what that prints too.

The user can also answer in the Progress panel. That records the answer before typing it into your terminal, so it may reach you as text in your terminal while `show` already lists it as answered. `show` marks answers recorded in the panel that you haven't confirmed, like `(recorded in the panel; confirm it with: question answer Q7 A)`: run that, and do what it prints. Never overwrite a panel answer with another choice; the command refuses it, and only the user can replace their own answer in the panel. The reverse holds too: the panel never replaces an answer you recorded, so if the user wants a different answer than one you already recorded, they'll tell you and you record it with `question answer`.

- When the question is about how something looks, attach the screenshot or link with `--file`.
- When the user asks about a question, answer in chat and add the explanation with `question update Q7 --background`. If explaining it changes your mind, also pass `--recommend` with the new option, say in `--background` what changed, and do what it prints.

## 4. Finish

The job is over when every ticket is done or skipped and every question is answered. While questions wait on the user, leave the run open and tell the user in chat which ones. Then `finish` with a one-line outcome, and settle whatever it lists if it refuses.

Done when `show` says Finished with the right outcome.

To hand the work to another agent, copy the recap the panel's **Copy recap** button copies: `orca-progress recap` prints it, and `orca-progress recap --run "<title>"` prints an earlier run's.
