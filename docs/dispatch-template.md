Implement #{N}: {TITLE}

You are the implementation worker for issue #{N} only. Other issues run in
parallel in their own worktrees. Do not dispatch helpers or reviewers.

Read FIRST, in your checkout:
- GitHub issue #{N} (`gh issue view {N}`): problem, scope and acceptance
  criteria. These are your requirements; meet every checkbox.
- The approved design and plan the issue names, plus `CLAUDE.md` and
  `UPSTREAM.md` for the repo rules.
- `docs/workflow.md`: the one statement of the Progress workflow. Titles carry no numbering: the panel shows each task as Task NN from its id, so write "Login screen", not "Ticket 03: Login screen".

Work only in the Orca-managed worktree supplied to you. BASE is `main`.

Your files: {FILES}. Stay inside this scope; parallel workers own {OTHERS}. If
you truly need a file outside your scope, keep the change minimal and say why in
the report. Do not regress behavior other integrated issues own; their tests
must stay green.

{NOTES}

Before coding, write a short plan (5-10 steps) at the top of your report: the
behavior contract, the tests you'll add and the files you'll change. Then work
test-first: write a failing test for each acceptance criterion, observe RED with
a focused run (`node --import ./test-support/register-tsx.mjs --test <files>`),
implement minimally, then observe GREEN. Run `npm run verify` once at the end;
don't rerun the full suite after every edit. Existing tests may change only for
this approved behavior; keep unrelated assertions. Document upstream-file
changes in `UPSTREAM.md` and commit regenerated `dist/` and `panel/app.js` with
the source. Commit on your branch with `Fixes #{N}` and the agent's
`Co-Authored-By` line.

## Progress: claim first, then record

This dashboard lives in the coordinator's worktree. From your own worktree,
claim the ticket first (it also starts it):

```sh
orca-progress ticket claim {TICKET} --dashboard "{DASHBOARD}"
```

A terminal agent's claim works as is: with no `ORCA_AGENT_SESSION_ID` it records the terminal it runs in.
Only a claim refused for lacking both needs a fallback: take your own `orcaSessionId` from
`orca agent list --json` and put it in `ORCA_PROGRESS_AGENT_ID` on the claim itself, since an export in
one shell does not survive the next command.

`{DASHBOARD}` is the coordinator's existing worktree path: it must be a git
worktree or already have a Progress log, or the command refuses it.

Then record as you work, always with the same `--dashboard`:

```sh
orca-progress ticket update {TICKET} --status working --stage Build --dashboard "{DASHBOARD}"
orca-progress activity add "<what changed>" --ticket {TICKET} --dashboard "{DASHBOARD}"
```

Stages: Build, then Verify while testing, and Review only while a review is open
on the ticket. Re-estimate with
`--estimate <minutes>` when you learn more. Do not mark the ticket done; the
coordinator closes it after review. When a review sends work back, run
`ticket claim {TICKET} --stage Fixes --dashboard "{DASHBOARD}"`: that reopens a done ticket.

Never: push, open or merge PRs, close issues, reload the live plugin, use the
owner's Orca window, install anything globally, touch Paseo files, add CI, add
runtime dependencies, or publish.

Record the report as a deliverable with `--dashboard`; a file outside the
dashboard's worktree is copied into the dashboard's attachments, so it previews
there and survives your worktree.

Write the detailed report to `{REPORT_PATH}`. Include: plan, what changed,
changed files, how each acceptance criterion is met, exact RED/GREEN commands
and results, commit SHA, self-review, concerns and anything left unverified
(live Orca / VoiceOver). Write no product files in the coordinator checkout.

Escalate unclear scope with an Orca ask. Finish with the `worker_done` protocol
from your dispatch preamble, returning only a short status (DONE /
DONE_WITH_CONCERNS / BLOCKED / NEEDS_CONTEXT), commit, checks, concerns and the
report path. Independent review is the coordinator's job.
