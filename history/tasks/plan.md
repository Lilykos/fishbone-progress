# Orca Progress implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Tasks live in [todo.md](todo.md).

**Goal:** A complete port of the Paseo Progress plugin (`@stevecastaneda/paseo-progress` 1.14.7) to Orca, with the same dashboard, command, skill and behavior, reusing the original code wherever Orca allows, and credited to its author.

**Architecture:** Keep upstream's `client/`, `server/` and `shared/` files as close to verbatim as possible, and put a thin **adapter** under them that re-implements the small slice of the Paseo plugin SDK they import (`@getpaseo/plugin`, `/client`, `/client/ui`, `/server`) on top of Orca's plugin host API. esbuild aliases those imports to the adapter and `react-native` to `react-native-web`, then bundles the panel (an Orca HTML panel), the worker (`trusted-worker` `main`) and the CLI. Agents keep talking to the dashboard the way upstream does: the `orca-progress` command appends events to a per-worktree JSONL log outside the repo, and the worker reads that log for the panel.

**Tech Stack:** TypeScript, React 19, react-native-web, @tanstack/react-query, zod 4, lucide-react (icon subset), esbuild, `node --test`, the Orca plugin toolchain (`orca plugin dev watch|check|test|validate`).

**Spec:** this document. Upstream source of truth: [Paseo Progress](https://github.com/stevecastaneda/paseo-plugins/tree/main/progress) at commit `5929e52b33d1db98ddf4cd88686696308320ee17` (2026-11-13, version 1.14.7), identical to the copy Paseo installed locally. Parity means: what upstream's OVERVIEW.md, README.md, `paseo-progress --help` and the skill describe also works in Orca, except for the items under "Cannot port" below.

## Status

Planned 2026-11-25; all 15 tasks done and 1.0.0 merged to `main` on 2026-11-26. Remaining work: the **1.0 stable** GitHub milestone, in the order of the pinned roadmap (https://github.com/Lilykos/orca-progress/issues/25). How to continue: [CLAUDE.md](../../../CLAUDE.md).

## Spike findings (Task 02, Orca 1.4.274, Electron 43 / Chrome 150)

- **React Native Web renders in an Orca HTML panel.** React 19.1 + react-dom + react-native-web 0.21.2 + react-query + zod + 23 lucide icons → 784 KB minified (196 KB gzip). `var(--orca-*)` colors apply. Build flags: `--jsx-import-source=react --alias:react-native=react-native-web --define:process.env.NODE_ENV="production"`.
- **The 1 MiB limit applies only to files Orca transpiles.** A prebuilt 1.3 MB `.js` module and esbuild-style ESM chunks (`import('./chunk.js')`) both load from the panel folder.
- **Worker:** a bundled ESM `main` (`dist/worker.mjs`) using `zod`, `node:fs`, `node:os` and `node:child_process` works. `workspace.readContext().workspaceId` uses the same `identity:wt2:local:<uuid>` ids as `workspace.list()`, whose rows carry `path`, `kind` and `hostId`.
- **Opening the panel from a command:** the worker host API has no panel-open method. The worker can run `orca plugin open <pluginKey> --panel <id> --json`. `ORCA_CLI_COMMAND` is **not** set in the worker, but `PATH` is the user's, so try `orca` on PATH, then `/Applications/Orca.app/Contents/Resources/bin/orca` on macOS.
- **The preview iframe works:** `<iframe sandbox="allow-scripts" srcdoc>` renders and runs inline scripts. A `postMessage` from the iframe to the panel was not observed, so the preview must not rely on it.
- **Clipboard:** `navigator.clipboard.writeText` throws `NotAllowedError: Document is not focused` without a user gesture, and `execCommand('copy')` returns false then. `copyText` tries `navigator.clipboard` first, then `execCommand`, and rejects if both fail. It works from a button press, which is upstream's only use. Confirm by hand in Task 09.
- **Storage:** `localStorage` works in Orca panels, unlike Paseo's preview. Upstream doesn't use it in the panel, so nothing changes.
- **Shots:** `orca plugin shot` needs a workspace showing, can't `--act` on HTML panels, and `--theme` only applies while Orca's window is hidden. For HTML panels, the panel reports results to the worker log (`orca plugin logs`), which is how verification runs.
- `engines.orca` stays `>=1.4.274`. The changelog doesn't give a `Since` for `agent.listSessions` / `history:read` (host API 1.9), so the floor is the version tested.

## Credit and license

- Upstream is MIT, © 2026 Steve Castaneda. Keep upstream's `LICENSE` text and copyright line, and add ours below it.
- `UPSTREAM.md` records the upstream repo, path, commit and version. It also lists every upstream file we changed or left out, with a one-line reason each. The first commit after bootstrap vendors upstream **verbatim**, so `git diff <vendor-commit> -- client server shared` is always the full list of Orca changes.
- The README opens with the credit: "A port of Paseo Progress by Steve Castaneda to Orca", with links to upstream.

## How it works (communication)

```
agent ──runs──▶ orca-progress ticket update T03 --stage Review
                  │  (upstream server/cli.ts, unchanged logic)
                  ▼
   ~/.local/state/orca-progress/<worktree>-<sha1(realpath)[:8]>/progress.jsonl   (append + lock)
                  ▲
                  │ node:fs reads, cached by size and mtime (upstream progress-file.ts)
 Orca worker (adapter/server.ts runs upstream index.server.ts) ◀── plugin.request('progress.get') ── Orca panel
                  │                                                (upstream client/, polls every 3 s)
                  └──▶ statusBar.update / notifications.show          (stands in for Paseo's composer pills)
```

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Plugin id `progress` (key `lilykos.progress`); repo `Lilykos/orca-progress`; command `orca-progress`; skill `orca-progress`. | Ids starting `orca-` are reserved. `paseo-progress` is already taken on this machine by Paseo's launcher. |
| D2 | State root `~/.local/state/orca-progress/`, separate from Paseo's. | Two copies of the reducer updated on their own schedules must not share one log. A newer event version written by one would be rejected by the other's schema. The file format stays upstream's, so a later task could merge them. |
| D3 | The UI is an Orca **HTML panel** that bundles React + react-native-web, not a components panel. | It is the only way to reuse upstream's 33 React Native client files. Theme colors are only ever passed as plain strings (no color math; checked), so `var(--orca-*)` values work. |
| D4 | The adapter implements only the SDK members upstream imports. Each Paseo surface Orca lacks gets the closest Orca surface (table below). | Smallest shim that keeps upstream files verbatim. |
| D5 | Agent attribution: the CLI reads `ORCA_PROGRESS_AGENT_ID`, falling back to `ORCA_AGENT_SESSION_ID`, where upstream reads `PASEO_AGENT_ID`. A worker `agent.launch.before` hook sets `ORCA_PROGRESS_AGENT_CWD` to the workspace path, where upstream reads `PASEO_AGENT_CWD`. | Orca already gives every agent session `ORCA_AGENT_SESSION_ID`, and the hook covers subagent checkouts the same way upstream does. |
| D6 | The panel sends a `workspaceId`; the **worker** looks up the directory with `workspace.list`. The worker refuses directories that aren't local Orca workspaces. | Upstream trusts the panel's `workspaceDirectory`. Orca's panel is sandboxed, so the worker must not read whatever path a frame names. |
| D7 | Committed build output: `dist/panel/app.js`, `dist/worker.mjs`, `dist/cli.js`. `npm run build` regenerates them, and CI-style task checks verify they match the source. | Orca installs plugins from Git with no build step, and `node_modules/` must not be committed. |
| D8 | Publishing (public repo, tag, catalog) happens only when the user asks. The GitHub repo starts **private**. | Publishing is outward-facing. Private is reversible. |

### Paseo surface → Orca surface

| Upstream contribution | Orca port |
|---|---|
| `addWorkspacePanel` "Progress" (Explorer) | `contributes.panels` entry `progress` (sidebar), HTML panel |
| `addCommandCenterItem` "Open Progress" | `commands` entry `progress.open` plus a keybinding. How a worker command opens the panel is confirmed in the Task 02 spike |
| Composer pills (`contributePills`: questions / stuck / Progress) | A pill strip at the top of the panel (upstream `pills.tsx` + `pill-popover.tsx`), plus a `statusBarItems` entry that the worker keeps current |
| `addSettingsScreen` (question mode, language) | `contributes.settings` (`questions.mode`, `display.language`) in Orca Settings, plus upstream's settings view as a modal in the panel |
| `addFilePanel` PDF | `contributes.customEditors` for `*.pdf`, reusing `client/pdf.tsx` (Task 12) |
| Agent tools (`attachProgressTools`, 11 `mcp__paseo__progress_*`) | **Cannot port**: Orca plugins can't contribute MCP servers ("reserved, not buildable yet"). The CLI is the only path, which upstream's skill already supports |
| Timeline transformer / renderer (chat rows) | **Cannot port**: Orca agents run in terminals and plugins have no timeline API. `client/chat-row*` are left out |
| `server.registerSettings` + question-mode mirror | `orca.settings` + upstream's `question-mode.ts` writing `settings.json` under D2's root |
| Launcher / skill install RPCs | Same RPCs and buttons, writing `~/.local/bin/orca-progress` and linking `skills/orca-progress` |

## Global Constraints

- Node.js `^22.18.0 || >=23.6.0` for the CLI (upstream `engines.node`); the launcher prints upstream's version error.
- `engines.orca` `>=1.4.274` unless the spike shows every method used exists earlier; `pluginApi: 1`; `execution: "trusted-worker"`.
- Capabilities, at most: `workspace:read`, `agent:read`, `history:read`, `storage:own`, `settings:own`, `notifications:show`, `workspace:write` (only if `editor.open` needs it), `terminal:send` (only for Task 10's send-answer). Each one is justified in README.
- Orca limits: ≤ 2,000 files and 50 MiB per plugin; ≤ 1 MiB per file Orca transpiles; request answers ≤ 1 MiB; posts ≤ 256 KiB and 200 per 10 s; the panel has no network.
- Upstream's event schema `EVENT_VERSION`, file names, ids (T01, Q1, D1), statuses, stages (`Build`, `Review`, `Fixes`, `Verify`), CLI flags and printed output stay unchanged. Only "Paseo" wording changes to "Orca".
- Locales `en` and `zh-CN` are both kept, and both get the Paseo → Orca copy changes.
- Every upstream test that covers ported code still passes, unchanged or with only Paseo → Orca string edits.

## Review Focus

1. **A panel asking for a path that isn't a workspace** (a crafted request, a stale id). The worker returns `configured: false`, reads nothing and doesn't create a folder. Test in Task 04.
2. **Focus changes**: no workspace focused, a folder (non-git) workspace, a workspace removed while its panel is open. The panel shows upstream's empty state or that workspace's dashboard, never the previous workspace's. Test in Task 07.
3. **SSH or paired-runtime workspaces** (`hostId` not `local`). The log lives on another machine, so the panel says progress isn't available for remote workspaces yet, rather than showing an empty dashboard. Test in Task 04.
4. **A Claude subagent in `.claude/worktrees/<name>`** records progress. It lands on the parent workspace's dashboard through `ORCA_PROGRESS_AGENT_CWD`. Test in Task 05.
5. **The bundled panel goes over Orca's per-file limit, or the HTML preview iframe is blocked by the panel's sandbox.** The build fails loudly over 1 MiB, splitting into chunks if needed, and preview falls back to "Open". Checks in Tasks 02, 09 and 11.
