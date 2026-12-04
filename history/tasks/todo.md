# Orca Progress tasks

Scope, decisions (D1–D8), constraints and Review Focus: [plan.md](plan.md). Check a box only after its verification passes. Sizes are relative scope (S/M/L), not calendar promises. Upstream = Paseo Progress (`stevecastaneda/paseo-plugins`, `progress/`) @ `5929e52`.

## 01 — Bootstrap and verbatim vendor (S)

Files: `LICENSE`, `UPSTREAM.md`, `README.md` (credit stub), `.gitignore`, `package.json`, upstream `client/ server/ shared/ skills/ images/ icon.* index.client.tsx index.server.ts OVERVIEW.md tsconfig.json` + all `*.test.ts`, `test-support/client-harness.mjs` (+ `.d.mts`).

- [x] Rename branch `master` → `main`; create private GitHub repo `Lilykos/orca-progress`; push.
- [x] Copy upstream files byte-for-byte; commit alone as `vendor: paseo-progress 1.14.7 verbatim (5929e52)`. Record this commit hash in `UPSTREAM.md`.
- [x] `npm install` with upstream's devDependencies (`@getpaseo/plugin@0.14.0` etc.) and fix only import paths for `test-support/`. Verify: `npm test` passes all 16 upstream test files. This is the baseline every later task must keep green.

Dependencies: none.

## 02 — Feasibility spike: Orca can host the upstream UI (M)

A throwaway plugin folder, deleted at the end of the task. Findings go in plan.md under a new "Spike findings" section.

- [x] `orca plugin create spike --template worker-panel`; switch the panel to an HTML entry that loads an esbuild bundle of React 19 + react-dom + react-native-web rendering `View`/`Text`/`Pressable`/`ScrollView` styled with `var(--orca-foreground)` etc. Verify with `orca plugin dev watch spike --check --shot`: the shot shows the themed text in light and dark.
- [x] Measure the minified bundle, including react-query, zod and the lucide subset. Confirm whether Orca's 1 MiB limit applies to prebuilt `.js`, and whether ESM chunk splitting loads.
- [x] Prove in the panel: a nested `<iframe sandbox srcdoc>` renders HTML (preview); `document.execCommand('copy')` and/or `navigator.clipboard` copies; `orca.plugin.request` round-trips to the worker; the worker imports a bundled ESM using `zod` and `node:fs`.
- [x] Find how a worker command opens the plugin's panel (host API, `commands.run`, or a manifest panel command); record the exact call.
- [x] Set `engines.orca` from the newest `Since` actually used.

Go/no-go: if React Native Web can't render in an HTML panel, stop and re-plan the UI (fallback: port the client files to plain React DOM by hand, keeping logic files verbatim). Dependencies: 01.

## 03 — Adapter: `@getpaseo/plugin` core (S)

Files: `adapter/plugin.ts`, `adapter/plugin.test.ts`.

Produces: `defineRpc({ name, input, output })` returning `{ name, input, output }`; `callPluginRpc(contract, invoke, input)` (parses input, invokes `name`, parses output); types `RpcOutput<C>`, `PluginRpcContract`; `defineSettings({ id, scope, version, schema })` returning the definition unchanged.

- [x] Tests: `callPluginRpc` rejects invalid input before invoking; returns parsed output; `defineSettings` keeps `schema` defaults (`questions` → `{ mode: DEFAULT_QUESTION_MODE }`).
- [x] Implement; alias `@getpaseo/plugin` → `adapter/plugin.ts` in `scripts/build.mjs` and `tsconfig.json` `paths`. `npm test` stays green.

Dependencies: 01.

## 04 — Adapter: server on Orca's worker (M)

Files: `adapter/server.ts`, `src/worker.ts` (`export default function activate(orca)`), `src/worker.test.ts`, `orca-plugin.json` (`main: dist/worker.mjs`, capabilities).

Consumes: Task 03. Produces: `createServerContext(orca: OrcaWorkerApi): PluginServerContext` with `handle(contract, handler)` → `orca.panels.handle(contract.name, …)`, `registerSettings(def)` → `{ read(), subscribe(fn) }` over `orca.settings` keys `<def.id>.<field>`; `resolveWorkspace(orca, workspaceId): Promise<{ directory: string } | { unavailable: 'remote' | 'unknown' }>`.

- [x] Tests (`mountWorker` from `orca/testing`): `progress.get` for a known local workspace returns upstream's `DashboardResult` for a fixture log; an unknown id → `configured: false` and no folder created (Review Focus 1); a `hostId: 'ssh:…'` workspace → `unavailable: 'remote'` (Review Focus 3); a handler throwing zod errors surfaces as a request error with its message.
- [x] Implement. The adapter overrides the panel-supplied `workspaceDirectory` with `resolveWorkspace` before calling upstream handlers (D6). Upstream handler files stay unchanged.
- [x] Verify: `orca plugin dev request . progress.get --data '{"workspaceId":"<real id>","workspaceDirectory":"x"}'` prints the dashboard for this repo.

Dependencies: 03.

## 05 — CLI: `orca-progress` (M)

Files: `server/cli.ts`, `server/store.ts`, `server/paths.ts`, `server/launcher.ts`, `shared/show.ts`, CLI help strings; `dist/cli.js`.

- [x] Test first: `progressRoot` resolves a `.claude/worktrees/x` checkout to `ORCA_PROGRESS_AGENT_CWD`'s root (Review Focus 4); events carry `by` from `ORCA_PROGRESS_AGENT_ID` ?? `ORCA_AGENT_SESSION_ID`; `stateRoot()` is `~/.local/state/orca-progress`.
- [x] Apply D1/D2/D5: rename usage `paseo-progress` → `orca-progress`, state root, env names; "Paseo's Settings" → "Orca's Settings"; the deliverable help describes Orca's preview (from Task 02 findings).
- [x] Launcher (`~/.local/bin/orca-progress`): resolve the plugin folder via `ORCA_PROGRESS_PLUGIN_DIR`, then `orca plugin list --json` (`pluginKey: lilykos.progress`), else the absolute path written at install. Keep upstream's Node version check and its Windows `cmd.exe` cwd rule.
- [x] Verify: upstream `server/progress.test.ts` and `system.test.ts` pass with only string edits; `node dist/cli.js start "Demo"` then `show` round-trips in a temp worktree.

Dependencies: 01.

## 06 — Agent tools: retire cleanly (S)

Files: `index.server.ts`, `server/tool.ts`, `server/tool.test.ts`, `client/launcher.tsx`, locales.

- [x] `attachProgressTools` is not called; `progress.tools.status` returns the "tools unavailable" state upstream's `client/launcher.tsx` already renders. Its copy says Orca agents use the `orca-progress` command and there is nothing to turn on.
- [x] Test: tools status is unavailable and the setup panel shows both install buttons. Move `tool.test.ts` to "left out" in `UPSTREAM.md`.

Dependencies: 04.

## 07 — Adapter: client hooks (M)

Files: `adapter/client.tsx`, `adapter/client.test.tsx`.

Produces: `useRpc(contract)` → `(input) => orca.plugin.request(contract.name, input)` with `callPluginRpc`; `useSettings(def)` → `{ value, update, status }` over `orca.settings` + `onDidChange`; `useWorkspace(id)` → `PluginWorkspaceSnapshot` built from `workspace.changed` + `workspace.list` (`directory`, `name`, `kind`); `useAgent(id)` → `{ title }` from `agent.listSessions` (`history:read`), else null; `openExternalUrl` → `shell.openExternal`; `usePaseo`/theme → `PluginTheme` whose colors are `var(--orca-*)` (map: surface0/1/2 → background/card/muted, foreground, foregroundMuted → muted-foreground, accent → primary, accentForeground → primary-foreground, statusSuccess/Warning/Danger → Orca status vars or upstream defaults).

- [x] Tests: focus switch A → none → B renders B's id and never A's after the switch (Review Focus 2); a removed workspace → null snapshot; `useSettings` reflects a Settings change without reload.
- [x] Implement. Verify `npm test` and `npx tsc -p .`.

Dependencies: 02, 03.

## 08 — Adapter: client UI kit (M)

Files: `adapter/ui.tsx`, `adapter/icons.ts`, `adapter/markdown.tsx`, `adapter/ui.test.tsx`.

Produces exactly the upstream-used members: `Icon` (the 23 lucide names upstream uses: Ban, Bot, Check, ChevronRight, CircleCheck, CircleSlash, Clock, Copy, ExternalLink, FileWarning, Folder, FolderOpen, FolderPlus, Gift, History, ListChecks, MessageCircleQuestion, OctagonAlert, Package, Settings, Sparkles, TriangleAlert, X; unknown → null), `Modal` + `Modal.Content`, `ScrollView`, `FlatList`, `TextInput`, `Markdown` (renders sanitized HTML; no remote images), `useToast` (`show`, `error`), `copyText` (the method Task 02 proved), `SettingsCard/Row/Select/Action/Section`.

- [x] Tests: unknown icon renders nothing; `Modal` closes on Escape and backdrop press; `Markdown` strips `<script>` and `on*` attributes; `copyText` rejects when copying fails.
- [x] Implement with upstream's props from `@getpaseo/plugin@0.14.0` `dist/client/ui.d.ts`.

Dependencies: 02.

## 09 — Panel host and build (L)

Files: `adapter/host.tsx` (an implementation of `PluginClientContext`), `panel/index.html`, `scripts/build.mjs`, `orca-plugin.json` (panel, command, keybinding, settings), `dist/panel/app.js`.

Consumes: 07, 08. Produces: `mountClient(contribute: (client) => cleanup, root: HTMLElement)`. It keeps the panel from `addWorkspacePanel` and renders it, with `openSettings(id)` opening the settings screen in a `Modal`. Pills from `contributePills` render as a strip above it (button content + popover). `addCommandCenterItem` maps to the Orca command, `addFilePanel` is kept for Task 12, and the timeline transformer/renderer are no-ops.

- [x] Run upstream `client/lifecycle.test.ts` and the other client tests against the harness: all pass.
- [x] `npm run build`; the build fails if any output file is over 1 MiB (Review Focus 5).
- [x] Verify in Orca: `orca plugin dev watch . --check --shot` shows the empty state, then a live dashboard after running `orca-progress start` + `ticket add` ×3 + `question ask` in this repo, matching upstream's `images/1-panel.png` and `3-question.png` layouts. Light and dark shots.

Dependencies: 04, 05, 07, 08.

## 10 — Status bar, notifications, answer to terminal (M)

Files: `src/attention.ts`, `src/attention.test.ts`, `src/worker.ts`, `orca-plugin.json`.

- [x] Tests: the worker polls `progress.attention` for the focused workspace every 3 s (upstream `POLL_MS`) and sets the status item to `Progress · 2 questions · 1 stuck`, hidden when the run is closed and nothing is open; a newly opened question raises one `notifications.show` (setting `notifications.questions`, default on), not one per poll.
- [x] Improvement over upstream: an option's **Send** button, next to upstream's Copy, types `Q7 A` into the asking agent's terminal (`terminal.sendText`, found via `agents.list` by session id). It is hidden when no terminal matches. Behind `terminal:send`; skip this item if the user declines that capability.

Dependencies: 09.

## 11 — Deliverables: open and preview (M)

Files: `server/open.ts`, `client/preview.tsx`, `client/attachments.tsx` (minimal edits), skill preview rules.

- [x] "Open" keeps upstream's host-app opener, and adds "Open in Orca" for text files via `editor.open`.
- [x] The HTML preview uses the iframe approach the spike proved; if blocked, it falls back to Open (Review Focus 5). The skill's preview rules (no web assets, storage throws, alert no-op…) are re-checked against Orca's actual frame and corrected.
- [x] Verify: upstream `preview.test.ts`, `deliverables.test.ts`, `write-up.test.ts` pass; a manual image, Markdown, HTML and folder deliverable each preview in Orca.

Dependencies: 09.

## 12 — PDF custom editor (S)

Files: `orca-plugin.json` `customEditors` (`*.pdf`), `editor/pdf.html`, `dist/editor/pdf.js`.

- [x] Reuse `client/pdf.tsx` through `mountClient`'s recorded `addFilePanel`. Verify: upstream `pdf.test.ts` passes; a PDF deliverable opens in an Orca tab.

Dependencies: 09.

## 13 — The `orca-progress` skill (M)

Files: `skills/orca-progress/SKILL.md`, `server/skill.ts`.

- [x] Start from upstream `skills/paseo-progress/SKILL.md` byte-for-byte, then change only: the name/description; the whole "Use the Progress tools…ToolSearch…" block → "run the `orca-progress` command from inside the worktree"; tool/flag mapping paragraph removed; "Paseo" → "Orca"; the preview rules from Task 11; the subagent prompt gets the command-only lines. Improvement: a line for Orca orchestration workers, which use the same command from their own worktree.
- [x] `skill.ts` links it into `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills` as `orca-progress`, keeping upstream's never-replace-your-file rule.
- [x] Verify: a fresh Claude Code agent in an Orca worktree, given only "work through these 3 tickets", keeps the dashboard live end to end (start → stages → a question → finish).

Dependencies: 05, 09.

## 14 — What's New, docs and media (S)

Files: `README.md`, `OVERVIEW.md`, `server/whats-new.ts` + `shared/whats-new.ts` (reset to an Orca 1.0 entry), `orca-plugin.json` (`icon`, `cover`, `screenshots`), `docs/images/`.

- [x] README: credit first, then install, how it works, capabilities and why each is needed, what's left out (agent tools, chat rows) and why.
- [ ] Screenshots via `orca plugin shot` matching upstream's 7 images where a counterpart exists.

Dependencies: 09–13.

## 15 — Release check (S)

- [x] `npm test`, `npx tsc -p .`, `npm run build` with no diff in `dist/`, `orca plugin validate . --json` exits 0, `orca plugin check . --json` clean; show the user `orca plugin inspect . --json`.
- [x] Run Paseo and Orca side by side on one worktree: each keeps its own log (D2) and neither breaks the other.
- [ ] Only when the user asks: make the repo public, add the `orca-plugin` topic, tag `v1.0.0`, `orca plugin release-entry`.

Dependencies: all.

## Next — 1.0 stable (tracked on GitHub)

The 15 tasks above are done (1.0.0 on `main`, 303 tests). Everything left is a GitHub issue in the **1.0 stable** milestone; the pinned roadmap gives the order:

- Roadmap: https://github.com/Lilykos/orca-progress/issues/25
- Milestone: https://github.com/Lilykos/orca-progress/milestone/1
- How to work on the repo: [CLAUDE.md](../../../CLAUDE.md)

Order: (1) check it in a real Orca: #2 #3 #4 #5 #8 #6 · (2) skillshare: #9 then #1 · (3) review fixes: #10 #11 #12 #13 #14 #16 · (4) keep it stable: #17 #7 #18 · (5) release: #19 #21 #22 (publish only on the owner's word). Later: #15 #23 #24.

CI (#20, PR #35) was dropped at the owner's request because GitHub Actions credits are unavailable. Run checks locally.

## Approved review improvements — 2026-11-26

The owner approved the feature/UI review and requested Orca subagents (Luna high implementation, Terra medium review). All 20 improvements are tracked as issues #41–#60 under [roadmap #61](https://github.com/Lilykos/orca-progress/issues/61). The first implementation batch is the six confirmed reliability defects, #41–#46: [approved design](../superpowers/specs/2026-11-26-progress-improvements-design.md), [implementation plan](../superpowers/plans/2026-11-26-reliability.md). Later subsystem plans follow the dependencies in #61. No CI; GUI verification and publishing still require separate approval.
