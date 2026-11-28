# Orca Progress: how to continue

A port of Paseo Progress (Steve Castaneda, MIT, upstream commit `5929e52`, v1.14.7) to Orca. Read [README.md](README.md) for what it does and [UPSTREAM.md](UPSTREAM.md) for every change made to upstream.

## Where things stand

- 1.0.0 is built and on `main`; the repo is private.
- **What's next is on GitHub:** the pinned [Roadmap: 1.0 stable](https://github.com/Lilykos/orca-progress/issues/25) issue lists the open issues in the order to do them, milestone **1.0 stable**. Labels: `verify-in-orca` (needs a person at Orca), `stability`, `security`, `tests`, `release`, `priority: high|medium|low`.
- The owner approved the full plugin review: [improvement roadmap #61](https://github.com/Lilykos/orca-progress/issues/61), issues #41–#60. Start with the [reliability plan](docs/history/superpowers/plans/2026-11-26-reliability.md). Use Orca workers. Already assigned Luna tasks (#41, #42, #43, #45), including their review fixes, finish with `codex` / `gpt-6-luna` / `high`. After those tasks finish, all new implementation uses `pi` / `openrouter/deepseek/deepseek-v4.1-flash-1017` / `medium` (the available DeepSeek 4.1 OpenRouter model). Independent review uses `claude` / `claude-sonnet-5-5` / `medium` (Terra is no longer available; reviews of #41–#45 were done by `codex` / `gpt-6.1-terra` / `medium`). The coordinator's plan ledger records dispatches and reviews; resume it before starting more workers. Parallelize independent issues in isolated Orca worktrees; integrate reviewed changes sequentially.
- The original plan and its decisions (D1–D8, spike findings) are in [docs/history/tasks/plan.md](docs/history/tasks/plan.md); the 15 build tasks, all done, in [docs/history/tasks/todo.md](docs/history/tasks/todo.md).

Work one issue at a time, on a branch, and close it from the commit or PR (`Fixes #N`). Tick its roadmap (#25 or #61) after the reviewed change is integrated.

## Working with Progress

The workflow is stated once in [docs/workflow.md](docs/workflow.md); `skills/orca-progress/SKILL.md` §Working with Progress, the panel's starter prompt, [docs/dispatch-template.md](docs/dispatch-template.md) and `orca-progress --help` quote or point to it. In short: the coordinator adds one ticket per unit of work with an honest estimate and the source, dispatches with the ticket id and dashboard path, and never claims; the worker runs `ticket claim <id>` first (which also starts it), records the stages Build and Verify (Review while a review is open), adds activity and deliverables, and re-estimates when it learns more; the reviewer claims the ticket when review starts and records findings as activity or a deliverable. A worker records from its own worktree with `--dashboard <path>` (or `ORCA_PROGRESS_DASHBOARD`), never by cd-ing into the coordinator's checkout.

## Layout

| Path | What |
| --- | --- |
| `client/`, `server/`, `shared/`, `index.client.tsx`, `index.server.ts` | Upstream's code. Change as little as possible, and list every change in UPSTREAM.md |
| `adapter/` | Local package named `@getpaseo/plugin`: Orca stand-ins for the Paseo SDK members upstream imports (`plugin.ts`, `server.ts`, `client.tsx`, `client-core.ts`, `ui.tsx`, `host.tsx`, `icons.ts`) |
| `src/` | The Orca worker (`worker.ts`), status bar and notifications (`attention.ts`), Open Progress (`open-panel.ts`) |
| `panel/` | The HTML panel; `app.js` is a committed bundle |
| `dist/` | Committed worker and CLI bundles (Orca installs from Git with no build step) |
| `skills/orca-progress/SKILL.md` | The agent skill: upstream's text with only Paseo-specific parts changed |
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

In Orca (dev copy, key `local.progress`):

```sh
orca plugin dev load .            # first time; prints the access it asks for
orca plugin dev reload            # after a build
orca plugin dev request local.progress progress.get --data '{"workspaceId":"<id>","workspaceDirectory":"x"}'
orca plugin logs local.progress --json
orca plugin shot local.progress --panel progress --out /tmp/p.png   # needs a workspace showing; shoot twice, the first catches the load
orca plugin validate . --json && orca plugin check . --json
```

`node dist/server/cli.js <command>` runs the `orca-progress` command from this checkout.

## Rules that matter

- **Approval:** loading or enabling the plugin with new access needs an approval fingerprint. Show the owner the access list; approve only this repo's own plugin.
- **Don't take over the owner's Orca window** (switching workspaces, opening tabs) to verify something; use headless tests (`adapter/e2e.test.ts` runs the command, the bundled worker and upstream's client together) or ask.
- **Never touch Paseo's files:** `~/.local/state/paseo-progress/`, `~/.local/bin/paseo-progress`, and the `paseo-progress` skill links. This plugin uses `orca-progress` everywhere. Upstream's skill relinking once repointed Paseo's links during development (fixed by the rename; see #9 for the remaining risk).
- **Don't install into global folders** (`~/.local/bin`, `~/.claude/skills`, …) without asking; the panel's Install buttons are the owner's call.
- **Test first:** write the failing test, watch it fail, then fix. Keep upstream's tests green; adjust them when necessary for behavior changes the owner approved, preserving unrelated contracts and documenting those changes in UPSTREAM.md. **Make fakes behave like real Orca** (#90): `agents.list` is scoped by `workspaceId` and publishes native session ids, theme fixtures use CSS variables rather than hex, and a worker-initiated host call outside a panel request is refused. A test that needs a kinder fake must configure it deliberately and say why.
- **The worker trusts nothing the panel sends:** it resolves workspaces itself (`resolveWorkspace`), checks paths stay inside the focused workspace (`insideFocused`), and builds anything it types into a terminal from the log.
- **Answers must be plain JSON** (Orca refuses anything else); `createServerContext` already round-trips them.
- **Publishing** (making the repo public, tagging, the catalog) only when the owner asks (#22).
- Commit messages end with the `Co-Authored-By` line if an agent wrote them.
