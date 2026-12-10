Implement #{N}: {TITLE}

You are the implementation worker for issue #{N} only. Other issues run in
parallel in their own worktrees. Do not dispatch helpers or reviewers.

Read FIRST, in your checkout:
- GitHub issue #{N} (`gh issue view {N}`): problem, scope and acceptance
  criteria. These are your requirements; meet every checkbox.
- The approved design and plan the issue names, plus `CLAUDE.md` for the repo
  rules.
- `docs/workflow.md`: the one statement of the fishbone Progress workflow.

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
this approved behavior; keep unrelated assertions. Commit regenerated `dist/`
and `panel/app.js` with the source. Commit on your branch with `Fixes #{N}` and the agent's
`Co-Authored-By` line.

## fishbone Progress: claim first, then record

This dashboard lives in the coordinator's worktree. From your own worktree,
claim the ticket first (it also starts it):

```sh
fishbone-progress ticket claim {TICKET} --dashboard "{DASHBOARD}"
```

In a terminal, the claim records the terminal it runs in. Only a claim refused
for lacking a session and a terminal needs `FISHBONE_PROGRESS_AGENT_ID` set to your
`orcaSessionId` from `orca agent list --json`, on the claim itself.

`{DASHBOARD}` is the coordinator's existing worktree path: it must be a git
worktree or already have a fishbone Progress log, or the command refuses it.

Then record as you work, always with the same `--dashboard`, at least every 10
minutes:

```sh
fishbone-progress ticket update {TICKET} --stage Build --dashboard "{DASHBOARD}"
fishbone-progress activity add "<what changed>" --ticket {TICKET} --dashboard "{DASHBOARD}"
```

Stages: Build, then Verify while testing, then done. Move with `fishbone-progress ticket update {TICKET} --stage Build --dashboard "{DASHBOARD}"`, `fishbone-progress ticket update {TICKET} --stage Verify --dashboard "{DASHBOARD}"`, then `fishbone-progress ticket update {TICKET} --status done --dashboard "{DASHBOARD}"`. Don't set Review yourself: a reviewer's claim sets it while a review is open. Sizes are `--points` 1, 2, 3, 5 or 8 (1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start). Re-size with
`fishbone-progress ticket update {TICKET} --points <n> --dashboard "{DASHBOARD}"` when you learn more. A working ticket with no update for over 30 minutes shows as Quiet. After 15 minutes with nothing recorded the panel can show the run as possibly stale; deliverables and ticker set don't count as updates. When a review sends work back, run
`fishbone-progress ticket claim {TICKET} --stage Fixes --dashboard "{DASHBOARD}"`; that reopens the ticket; finish with `fishbone-progress ticket update {TICKET} --status done --dashboard "{DASHBOARD}"` again.

Never: push, open or merge PRs, close issues, reload the live plugin, use the
owner's Orca window, install anything globally, touch Paseo files, add CI, add
runtime dependencies, or publish.

Record the report as a deliverable with `fishbone-progress deliverable add "<title>" {REPORT_PATH} --ticket {TICKET} --dashboard "{DASHBOARD}"`; a file outside the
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
