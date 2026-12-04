# fishbone Progress: how to continue

fishbone Progress is inspired by Paseo Progress (Steve Castaneda, MIT): it began from upstream commit `5929e52` (v1.14.7) and has since diverged. Read [README.md](README.md) for what it does and [UPSTREAM.md](UPSTREAM.md) for every change made to upstream.

## Where things stand

- 1.0.0, the first release, is being prepared on `main`; the repo is public. The polish pass before it is tracked in [Roadmap: polish before 1.0](https://github.com/Lilykos/fishbone-progress/issues/212).
- What's next is on GitHub: the roadmap issue lists the open issues in the order to do them. Labels: `verify-in-orca` (needs a person at Orca), `stability`, `security`, `tests`, `release`, `priority: high|medium|low`.
- Current behavior, in short: a ticket is sized in story points (1, 2, 3, 5, 8) and its time is every minute it is working; a working ticket with no update for over 30 minutes is Quiet; the run header shows the workspace's name, Started or Finished (or Updated while running); a run has no subtitle; every header opens with the lockup: the 37 px logo `branding/fishbone/logo.svg` (`client/logo.tsx`), the wordmark `branding/fishbone/wordmark.svg` beside it (`client/wordmark.tsx`) and the gear; the run's title · the workspace's name is the line under it. The brand is lowercase: fishbone Progress. [UPSTREAM.md](UPSTREAM.md) records each change and marks the rows it superseded.
- The original plan and its decisions (D1–D8, spike findings) are in [history/tasks/plan.md](history/tasks/plan.md); the 15 build tasks, all done, in [history/tasks/todo.md](history/tasks/todo.md). `history/` holds internal records (old plans, specs and design notes such as [history/orca-agent-routes.md](history/orca-agent-routes.md)); it sits outside `docs/` because GitHub Pages serves `docs/`.

Work one issue at a time, on a branch, and close it from the commit or PR (`Fixes #N`). Tick its entry on the roadmap after the reviewed change is integrated.

## Model policy

- **Implementation** is done by Orca workers `claude` / `claude-haiku-5-5`: at effort `low` for mechanical work (docs, cleanup, README, screenshots), or `medium` for judgement or test design (flaky-test hardening, visual and accessibility checks, review fixes).
- **Independent review** is done by `claude` / `claude-sonnet-5-5` at effort `low`, on narrow slices.

## Working with fishbone Progress

The workflow is stated once in [docs/workflow.md](docs/workflow.md); the skill, the panel's starter prompt, [docs/dispatch-template.md](docs/dispatch-template.md) and `fishbone-progress --help` quote it, and `server/workflow.test.ts` keeps them in agreement. In short: the coordinator adds one ticket per unit of work and dispatches with the ticket id and dashboard path, and never claims; the worker runs `ticket claim <id>` first, records Build, Verify and done with `--ticket` on everything, and claims again with `--stage Fixes` when a review sends work back (that reopens a done ticket); the reviewer claims with `--stage Review` and marks the ticket done if it passes.

## Layout

| Path | What |
| --- | --- |
| `client/`, `server/`, `shared/`, `index.client.tsx`, `index.server.ts` | Upstream's code. Change as little as possible, and list every change in UPSTREAM.md |
| `adapter/` | Local package named `@getpaseo/plugin`: Orca stand-ins for the Paseo SDK members upstream imports (`plugin.ts`, `server.ts`, `client.tsx`, `client-core.ts`, `ui.tsx`, `host.tsx`, `icons.ts`) |
| `src/` | The Orca worker (`worker.ts`), status bar and notifications (`attention.ts`), Progress: Open panel (`open-panel.ts`) |
| `panel/` | The HTML panel; `app.js` is a committed bundle |
| `dist/` | Committed worker and CLI bundles (Orca installs from Git with no build step) |
| `skills/fishbone-progress/SKILL.md` | The agent skill: upstream's text with only Paseo-specific parts changed |
| `test-support/` | Upstream's client test harness, the tsx loader and jsdom setup, upstream's README as a fixture, and realistic Orca fakes: workspace-scoped `agents.list` with native session ids, CSS-variable theme colors, refused worker-initiated host calls. Temp folders and browsers a check starts are removed when the test process exits (`test-support/cleanup.ts`), because node:test cancels a check that times out |

## Commands

```sh
npm install
npm run verify      # the single local check: CI was dropped (#20), run this instead
npm test            # builds first; the suite includes the headless browser focus checks
npm run typecheck   # must be 0 errors
npm run build       # regenerates dist/ and panel/app.js: commit them with the source
```

`npm run verify` runs typecheck, build plus committed-bundle freshness (hashes before and after the build), tests, `git diff --check` and `git diff --cached --check`, and `orca plugin validate . --json` / `orca plugin check . --json`; it skips manifest validation with a message when the `orca` CLI is absent, and the browser checks skip without Chrome/Chromium. `--only=<step>` runs a subset. CI was dropped at the owner's request because GitHub Actions credits are unavailable (#20, PR #35); do not add a workflow unless asked.

`npm test` runs the suite in two passes (`scripts/test.mjs`, #268): the headless-browser checks (`test-support/browser-*.test.ts`, each starting its own Chrome) with a concurrency cap of 2, and the rest with a cap of 4.

In Orca (dev copy, key `local.fishbone-progress`):

```sh
orca plugin dev load .            # first time; prints the access it asks for
orca plugin dev reload            # after a build
orca plugin dev request local.fishbone-progress progress.get --data '{"workspaceId":"<id>","workspaceDirectory":"x"}'
orca plugin logs local.fishbone-progress --json
orca plugin shot local.fishbone-progress --panel fishbone-progress --out /tmp/p.png   # needs a workspace showing; shoot twice, the first catches the load
orca plugin validate . --json && orca plugin check . --json
```

`node dist/server/cli.js <command>` runs the `fishbone-progress` command from this checkout.

## Rules that matter

- **Approval:** loading or enabling the plugin with new access needs an approval fingerprint. Show the owner the access list; approve only this repo's own plugin.
- **Don't take over the owner's Orca window** (switching workspaces, opening tabs) to verify something; use headless tests (`adapter/e2e.test.ts` runs the command, the bundled worker and upstream's client together) or ask.
- **Never touch Paseo's files:** `~/.local/state/paseo-progress/`, `~/.local/bin/paseo-progress`, and the `paseo-progress` skill links. fishbone Progress uses only its own names: the plugin, panel, command and skill are `fishbone-progress`, its state is in `~/.local/state/fishbone-progress/`, and a repo's Save to repo choice is the `fishbone-progress.saveRuns` git config key. Upstream's skill relinking once repointed Paseo's links during development (fixed by giving the skill its own name; see #9 for the remaining risk).
- **Don't install into global folders** (`~/.local/bin`, `~/.claude/skills`, …) without asking; the panel's Install buttons are the owner's call.
- **Test first:** write the failing test, watch it fail, then fix. Keep upstream's tests green; adjust them when necessary for behavior changes the owner approved, preserving unrelated contracts and documenting those changes in UPSTREAM.md. **Make fakes behave like real Orca** (#90): `agents.list` is scoped by `workspaceId` and publishes native session ids, theme fixtures use CSS variables rather than hex, and a worker-initiated host call outside a panel request is refused. A test that needs a kinder fake must configure it deliberately and say why.
- **The worker trusts nothing the panel sends:** it resolves workspaces itself (`resolveWorkspace`), checks paths stay inside the focused workspace (`insideFocused`), and builds anything it types into a terminal from the log.
- **Answers must be plain JSON** (Orca refuses anything else); `createServerContext` already round-trips them.
- **Publishing** (making the repo public, tagging, the catalog) only when the owner asks (#22).
- Commit messages end with the `Co-Authored-By` line if an agent wrote them.
