# Upstream

fishbone Progress began as a port of **Paseo Progress** by Steve Castaneda (MIT) and has since diverged a long
way. This file says what it began from, how to see every change, and what changed in broad strokes.

| | |
|---|---|
| Repository | https://github.com/stevecastaneda/paseo-plugins |
| Path | `progress/` (plus `test-support/client-harness.mjs` and `.d.mts`) |
| Commit | `5929e52b33d1db98ddf4cd88686696308320ee17` (2026-11-13) |
| Version | 1.14.7 (`@stevecastaneda/paseo-progress`) |
| Vendored verbatim in | `c221fdba0592241f0278f4d5a45581c350ca5402` |

The upstream copyright notice is kept in [LICENSE](LICENSE).

## Every change

The first commit vendors upstream verbatim; everything after it is this port. So this shows every change made to
upstream's files, and `git log` says why:

```sh
git diff c221fdb -- client server shared skills index.client.tsx index.server.ts
```

## What changed, in short

- **Orca instead of Paseo.** Upstream's client and server run unchanged where they can, over `adapter/`, a local
  package named `@getpaseo/plugin` that stands in for the Paseo SDK. The Orca worker (`src/`), the HTML panel
  (`panel/`) and the manifest (`orca-plugin.json`) are new.
- **The command and the skill** are `fishbone-progress`, with one workflow (`docs/workflow.md`) that the skill, the
  starter prompt, the dispatch template and `--help` all quote. Claims record the agent's Orca session or terminal,
  and a worker can record on its coordinator's dashboard with `--dashboard`. The command parses every branch through
  one strict pass over the dashboard-stripped arguments (#292): extra positionals are refused, usage errors go to
  stderr, group `--help` and `--version` exist, and titles fold through the shared control-safe `oneLine`.
- **Tasks** are sized in story points; a task's time is every minute it is working, and a working task with no
  update for 30 minutes shows as Quiet. Rows show the stage, the agent and its workspace, with search and filters.
- **Questions** have lettered options and a recommendation; **Record answer** types the pick into the asking
  agent's terminal. Deliverables preview in the panel and can be marked Reviewed or Changes requested. Earlier
  runs can be browsed and saved to the repo.
- **Around the panel:** a status bar item and desktop notifications when something needs you, and a Needs you
  view across workspaces.
- **The look** follows the fishbone family: Orca's theme through shared tokens, the fishbone header and wordmark,
  and every state (loading, empty, error, stale).
- **Shared time formatting (#299):** the floor/h/m decomposition and the zero-spent decision live once in
  `shared/format.ts` (`splitMinutes`, `isZeroSpent`), used by both the CLI (`show`) and the panel
  (`formatClientSpent`); each side keeps its own wording, and work-done takes a named options object in both.
- **Client splits and larger targets (#303):** `client/panel.tsx`'s ticket rows and list, empty state, status
  line and stuck section, and `client/preview.tsx`'s full-screen image and dialog actions, are mechanical moves
  into their own `client/` modules (`panel.tsx` keeps composition and `DashboardView`); the listed small
  rows/buttons/chips now carry 44px of padding or min-height instead of resting on `hitSlop` alone.
- **Agent tools (#24)** use the local `fishbone-progress mcp` command. Orca starts it through the manifest.
  The stdio server passes validated arguments to the same CLI as the launcher. The skill names the tools
  and keeps a command fallback. The old Paseo session injection RPC cannot detect an MCP connection.
- **Dead Paseo-tools surface (#309):** the panel no longer polls `progress.tools.status` or branches on its
  "on"/"off" states, which Orca's sole handler (`server/tool.ts`, still registered) can never produce — the
  tools copy, the Settings row and the empty-state variants are deleted. In `adapter/`, the uncalled
  `useFocusedWorkspace` hook and the never-supplied `navigation.openBrowser` are deleted (links open via
  `shell.openExternal`), and the intentionally no-op file-panel/timeline contributions plus the
  definition-only SDK types are labelled as Orca stand-ins. `--subtitle` stays accepted and ignored (#292).
- **Safety:** the worker resolves workspaces itself, keeps paths inside the focused workspace, fits replies to
  Orca's size limit, and caps what a log may hold. The append lock carries an owner token with a heartbeat so a
  live writer's lock is never stolen or deleted by its predecessor, subprocesses run under timeouts, state
  folders and logs are private (`700`/`600`), and a session Orca cannot name a kind for is not re-asked on
  every command (`server/lock.ts`, `server/system.ts`, `server/progress-file.ts`, `server/store.ts`, #293).
  The 900 KiB reply budget, the measurer that counts a reply as Orca encodes it and the byte-size formatter
  each live once in `shared/page.ts` / `shared/format.ts` (#298), and the fake transport imports the same
  1 MiB platform limit it models. Path containment in `server/` is one predicate (`isInside` in
  `server/paths.ts`, #296) with one case-fold and canonical spelling (`canonicalForCompare`); verified opens
  keep their anchored-root and same-file guarantees unchanged. The three small JSON state files share one
  schema-checked reader and one atomic writer, every subprocess result is unwrapped in one place
  (`server/json-state.ts`, `server/system.ts`, #297), and the last-save status file now ends with a newline
  like the others — its only reader parses JSON, so nothing depended on its absence.
- **Tests:** realistic Orca fakes, headless browser checks for focus, layout and contrast, and an end-to-end test
  from the command through the worker to the panel.

- **Final sweep (#310):** the compiler flags `noUnusedLocals`, `noUnusedParameters`,
  `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames` and
  `noUncheckedIndexedAccess` are on (`exactOptionalPropertyTypes` was measured at 125
  errors combined with indexed access — 79 production, 46 test; an earlier
  head-truncated probe undercounted it as 36 — and deliberately not adopted:
  fixing it would mean widening shared
  optional types to `| undefined` or broad conditional-spread churn in `shared/dashboard.ts`
  and `server/cli.ts`). The indexed-access fixes in upstream files are guards or `charAt`
  on length-bounded loops — behaviour-identical. `any` casts outside `test-support/` are
  audited to labelled survivors, error-message extraction is one `messageOf` in
  `client/errors.ts` (also replacing `server/cli.ts`'s `(error as Error).message` casts),
  unused exports are de-exported (81) and test-only exports labelled (82; `server/cli.ts`'s
  own are upstream's and are labelled in the #310 fixes round). The plugin id lives once in the new `shared/plugin-id.ts`
  (with the version-hash regexes); upstream's `PROGRAM_NAMES` vestige in `server/cli.ts`
  and the `fishbone-progress` defaults in `shared/show.ts` are deliberately left.

## Upstream files left out

| File | Why |
|---|---|
| `paseo-plugin.json` | Paseo's manifest; `orca-plugin.json` replaces it |
| `images/` | Screenshots of Paseo's UI |
| `scripts/windows-check.mjs` | Checks how the launcher finds Paseo's `.cmd` on Windows; the Orca launcher names its folder instead |
| `server/tool.test.ts`: "the skill loads every tool in one search" | Replaced with checks for Orca MCP tool discovery in server/workflow.test.ts |

## Added for Orca

| Path | What |
|---|---|
| `orca-plugin.json` | The Orca manifest: worker, panel, command, status bar item, event, hook, settings and fishbone Progress MCP server |
| `adapter/` | The Paseo SDK stand-ins over Orca: RPCs, settings, the panel host, UI kit, icons |
| `src/` | The Orca worker, the status bar and notifications, and Progress: Open panel |
| `panel/` | The HTML panel and its committed bundle |
| `client/brand-header.tsx`, `client/logo*.ts*`, `client/wordmark*.ts*` | The fishbone header, logo and wordmark |
| `branding/fishbone/` | The brand assets |
| `test-support/` | The test harness: tsx loading, jsdom, headless Chrome, realistic Orca fakes, cleanup |
| `scripts/` | Build, test runner, local verify, screenshots, catalog images and the site check |
| `docs/` | The site, the workflow and the catalog listing notes |

Icons vendored from Lobe Icons (MIT) are listed in [THIRD-PARTY-ICONS.md](THIRD-PARTY-ICONS.md); bundled
third-party code and the wordmark's font in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
