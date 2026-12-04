# Progress reliability implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the six reproduced reliability defects before building the approved feature and UI improvements.

**Architecture:** Preserve the current client/worker/CLI architecture and event format. Fix limits and host behavior at the shared boundaries, then cover them with realistic transport and interaction tests. Each task is an independent branch/PR and receives a fresh independent review (Terra for Tasks 1–5, Sonnet medium afterwards).

**Tech Stack:** TypeScript, React 19, react-native-web, TanStack Query, Zod, node:test/jsdom, esbuild, Orca CLI/worker API.

**Spec:** `docs/history/superpowers/specs/2026-11-26-progress-improvements-design.md` (approved direction and constraints); GitHub roadmap #61 and issues #41–#46.

## Global Constraints

- Already assigned Tasks 1–5 finish with Orca worker `codex`, `gpt-6-luna`, effort `high`. After those assignments finish, unassigned Task 6 and subsequent implementation use Orca worker `pi`, `openrouter/deepseek/deepseek-v4.1-flash-1017`, effort `medium`. Reviewers of Tasks 1–5 were Orca worker `codex`, `gpt-6.1-terra`, effort `medium`; Terra is no longer available, so Task 6 and later reviews use Orca worker `claude`, `claude-sonnet-5-5`, effort `medium`.
- One issue per branch; use an isolated Orca-managed worktree. Workers do not dispatch subagents, push, merge, or close issues.
- No CI, GitHub Actions, paid infrastructure, framework rewrite, or new runtime dependency.
- No real Orca GUI interaction, workspace focus switching, unrelated-agent input, global installation changes, or publishing without separate approval.
- PDFs open in Orca's own viewer. Preserve path/symlink confinement, worker-resolved workspaces, terminal target checks, and plain JSON.
- Observe RED before a bug fix; use focused tests while iterating; final `npm test` and `npm run typecheck` pass. Commit rebuilt bundles and document upstream changes in `UPSTREAM.md`.
- Existing tests may change for the approved behavior, preserving unrelated contracts. Agent commits end in `Co-Authored-By`.

## Review Focus

- An encoded response near 1 MiB must fit after Base64/UTF-8 and wrapper overhead (Tasks 1 and 6).
- A failed sync followed by retry must actually repair this skill's relevant targets; unrelated drift must not trigger perpetual warnings (Task 2).
- Keyboard focus must stay in the topmost dialog across rerenders, nested layers, removed openers, and Escape (Task 3).
- A literal encoded `#` filename and an actual line/document fragment must remain different, while traversal stays refused (Task 5).
- A workspace switch while a read or fallback is pending must prevent stale preview/navigation and misleading notifications (Task 6).

---

### Task 1: Bound media preview replies (#41)

**Files:**
- Modify: `server/open.ts`, `client/attachments.tsx`, `client/preview.tsx`, `client/dialog-stack.tsx`, `client/messages.ts`, `client/locales/en.ts`, `client/locales/zh-CN.ts` as needed for the explicit fallback.
- Create: `test-support/orca-transport.ts` (small reusable JSON round-trip/reply-size guard for fake panel transport).
- Test: `server/progress.test.ts`, `client/preview.test.ts`, `adapter/e2e.test.ts`, `adapter/server.test.ts` as needed.
- Update: `UPSTREAM.md`, affected committed bundles.

**Interfaces:**
- Keep `previewDeliverable(directory, ref): Promise<Preview>` and `readDeliverablePiece(directory, ref, offset): Promise<{ data: string; bytes: number }>` compatible.
- Set `PIECE_BYTES = 512 * 1024` and `MAX_PREVIEW_BYTES = 720 * 1024`; text preview and overall video limits are unchanged.
- Produce `orcaReply<T>(value: T): T` in `test-support/orca-transport.ts`: enforce `Buffer.byteLength(JSON.stringify(value), "utf8") <= 1024 * 1024` and JSON-round-trip the value. Account for `{ output: value }` envelope overhead in the size check.
- An explicit Open in Orca fallback uses the existing worker-validated `adapter.open-file` route with the attachment's workspace path. It must not auto-open on an error. Reuse the attachment opener where possible.

- [ ] **Step 1: Write failing tests.** Use a video larger than one old piece and assert each `{ output: piece }` encodes to at most `1024 * 1024` bytes; decode pieces and assert byte-for-byte equality with the file. Test final partial piece and existing file-change handling. Exercise an image at 720 KiB and one byte over; the latter must give useful failure UI and an Open in Orca action that only calls the worker after a click. Fake transport must reject an over-budget reply.
- [ ] **Step 2: Observe RED.** Run the new focused server/client tests with the repository's Node/tsx loader; record the old oversized reply/fallback failure.
- [ ] **Step 3: Implement the bounds and fallback.** Preserve response shapes, MIME/path checks and PDF behavior. Use meaningful KiB/MiB wording rather than rounding a sub-megabyte file to `0 MB`. Wire the transport helper into the end-to-end fake request path.
- [ ] **Step 4: Verify GREEN.** Run the focused tests, then `npm test`, `npm run typecheck`, `git diff --check`, and `orca plugin validate . --json` without loading/reloading the plugin. Build output is included by `npm test`.
- [ ] **Step 5: Commit and report.** Update `UPSTREAM.md`, commit source/tests/bundles with `Fixes #41` and the coauthor line. Report exact RED/GREEN commands, results, commit, changed files and concerns to the supplied report path. Do not push.

### Task 2: Recover skillshare synchronization (#42)

**Files:**
- Modify: `server/skillshare.ts`; `shared/rpc.ts`, `client/launcher.tsx`, `client/messages.ts`, `client/locales/*.ts` only if required to explain synchronization state.
- Test: `server/skillshare.test.ts`, `client/lifecycle.test.ts`.
- Update: `UPSTREAM.md`, affected bundles.

**Interfaces:**
- Preserve the injected `SkillshareRun(args)` boundary and current `skillshareStatus`, `installWithSkillshare`, `refreshSkillshare` signatures.
- Inspect `skillshare diff --json -g`: `targets[].items[]` exposes `{ name, kind, action, is_sync }`. Only actionable `orca-progress` skill entries in applicable targets indicate this skill needs syncing; unrelated differences and local-only `is_sync: false` entries do not.
- Existing `state: "outdated"` may represent installed-but-needing-repair. Do not add a persistent second settings store or edit skillshare config. If per-target status details are needed, keep them optional/backward-compatible and carry them through the RPC schema.

- [ ] **Step 1: Write failing tests.** Install succeeds, sync fails, source matches, target diff still needs this skill: status must not be current. A retry actually syncs; a successful repair reports healthy. Cover partial targets, unrelated drift, explicit current-source repair, foreign skills and unavailable/malformed diff results. Test the visible repair notice where client output changes.
- [ ] **Step 2: Observe RED.** Run `node --import ./test-support/register-tsx.mjs --test server/skillshare.test.ts` with the newly added assertions.
- [ ] **Step 3: Implement.** Derive target health via the CLI; skip reinstall when source content is current but perform necessary sync. Explicit install/repair must be retryable. Do not use `--force`, suppress errors or invoke real global install/sync in tests.
- [ ] **Step 4: Verify GREEN.** Focused tests, then `npm test`, `npm run typecheck`, `git diff --check`; all fixture HOME/source/targets are temporary and cleaned up.
- [ ] **Step 5: Commit and report.** Update upstream notes/bundles, `Fixes #42`, coauthor and detailed test evidence. Do not push.

### Task 3: Make shared dialogs truly modal (#43)

**Files:**
- Modify: `adapter/ui.tsx`; `client/dialog-stack.tsx`/`adapter/host.tsx` only for demonstrated integration requirements.
- Test: `adapter/ui.test.ts`, `adapter/host.test.ts`, `client/dialog-stack.test.ts` where affected.
- Update: bundles and `UPSTREAM.md` if upstream files change.

**Interfaces:**
- Preserve `Modal`/`Modal.Content` props and the existing single-dialog stacked navigation contract.
- Shared adapter modal behavior owns active-layer ordering, focus placement/containment/restoration, `aria-modal`, and background inertness. Restore pre-existing inert/ARIA attributes instead of clearing them unconditionally.

- [ ] **Step 1: Write failing tests.** Opener focused before opening; focus moves inside. Last Tab wraps to first; first Shift+Tab wraps to last. Escape closes only the active layer and is prevented/stopped. Closing restores a connected opener; a removed opener is harmless. Rerendered callback identities do not steal focus; mounting/unmounting nested modals restores the remaining layer and background state.
- [ ] **Step 2: Observe RED.** Run `node --import ./test-support/register-tsx.mjs --test adapter/ui.test.ts adapter/host.test.ts` with new focus assertions.
- [ ] **Step 3: Implement.** Use DOM behavior in the shared adapter, existing labels and no new dependency. Focus a suitable heading/control on opening; retain focus while content changes. Full-screen-preview Escape continues to exit the layer before closing the underlying dialog.
- [ ] **Step 4: Verify GREEN.** Focused tests, full `npm test`, typecheck and diff check. Do not send Escape or any keys to the real Orca window.
- [ ] **Step 5: Commit and report.** Source/tests/bundles and upstream notes as needed, `Fixes #43`, coauthor and evidence. Do not push.

### Task 4: Complete deliverable icon coverage (#44)

**Files:** Modify `adapter/icons.ts`; test `adapter/ui.test.ts` or a focused attachment-icon test; rebuild `panel/app.js`.

**Interfaces:** `attachmentIcon(attachment): string` and `Icon({ name, ... })` retain their contracts. Add existing lucide-react `Image`, `Video`, `FileCode`, `File`, `FileChartColumn`, `Globe` imports/registry entries.

- [ ] **Step 1: Write failing coverage.** Exercise every attachment preview/kind mapping, including URL and fallback, and assert the returned name belongs to `ICONS`. Render the newly supported kinds; unknown `NoSuchIcon` still draws nothing.
- [ ] **Step 2: Observe RED.** Run `node --import ./test-support/register-tsx.mjs --test adapter/ui.test.ts` (or the exact new focused test file).
- [ ] **Step 3: Add the six registry entries.** No new dependency or broad icon import.
- [ ] **Step 4: Verify GREEN.** Focused test, `npm test`, `npm run typecheck`, `git diff --check`.
- [ ] **Step 5: Commit and report.** Include built panel, `Fixes #44`, coauthor and evidence. Do not push.

### Task 5: Separate Markdown fragments from filenames (#45)

**Files:** Modify `adapter/ui.tsx`; `adapter/server.ts` only if required by the existing request contract; test `adapter/ui.test.ts`/`adapter/server.test.ts`; update bundles and upstream notes if upstream files change.

**Interfaces:** Preserve `adapter.open-file`'s validated `{ path }` input. Raw link parsing strips a real query/fragment before URI decoding. Encoded `%23` is a filename character, not the fragment delimiter. Web URLs remain external URLs with their query/fragment intact.

- [ ] **Step 1: Write failing tests.** `notes.md#L12` and `notes.md#L12-L18` open the correct file, without fragments in the filesystem path. In-document `#heading` scrolls a matching heading within its own rendered Markdown container; generate deterministic unique heading IDs if the renderer does not supply them. Cover `%23`/spaces/Unicode filenames, file URLs, malformed encoding, traversal and external web fragments.
- [ ] **Step 2: Observe RED.** Run `node --import ./test-support/register-tsx.mjs --test adapter/ui.test.ts adapter/server.test.ts` with new assertions.
- [ ] **Step 3: Implement.** Preserve shared/markdown.ts's document-relative rewriting. The installed Orca `editor.open` API has no line argument: open the file and announce that the line jump is unsupported instead of inventing an API. HTML links with fragments still open the correct safe target; do not treat the suffix as part of its extension.
- [ ] **Step 4: Verify GREEN.** Focused tests, full suite, typecheck/diff check. Confirm refused/outside links still show an error.
- [ ] **Step 5: Commit and report.** Built output and any upstream notes, `Fixes #45`, coauthor and evidence. Do not push.

### Task 6: Bound HTML replies and expose failures (#46)

**Files:** Modify `adapter/server.ts`, `adapter/host.tsx`; test `adapter/server.test.ts`, `adapter/host.test.ts`; update affected bundles.

**Interfaces:** Preserve `adapter.read-page` success `{ html, name }` and its existing failure reasons. Check the full serialized reply with `Buffer.byteLength(JSON.stringify(reply), "utf8")` against `900 * 1024` bytes, beneath Orca's `1024 * 1024` ceiling.

- [ ] **Step 1: Write failing tests.** Non-ASCII/escaping-heavy HTML that passes the old `.length` guard is rejected as too_large. Exercise read rejection, fallback-open rejection, `{ opened: false }`, retry, and workspace switch during read/fallback. Errors must not misleadingly claim a file opened.
- [ ] **Step 2: Observe RED.** Run `node --import ./test-support/register-tsx.mjs --test adapter/server.test.ts adapter/host.test.ts`.
- [ ] **Step 3: Implement.** Byte-budget the complete reply. Show visible actionable failure messages/Retry or explicit Open in Orca as appropriate; use existing safe worker routes. Guard late failure and fallback work against workspace changes; preserve outside/symlink/non-HTML restrictions.
- [ ] **Step 4: Verify GREEN.** Focused tests, `npm test`, `npm run typecheck`, `git diff --check`, manifest validation. Run or inspect the transport guard from Task 1 if shared boundaries changed.
- [ ] **Step 5: Commit and report.** Built output, `Fixes #46`, coauthor and evidence. Do not push.

## Integration and subsequent work

The coordinator records BASE before dispatch, receives the report, prepares a full BASE..HEAD review package, and starts a fresh independent reviewer (Sonnet medium from Task 6 on) for spec compliance and code quality. Fixes return to the original implementation worker, followed by scoped re-review. Only approved changes are pushed/merged; tick #61 and any applicable #25 item after integration. Follow the review skill's bounded fix loop rather than silently accepting important findings.

The owner requested parallel implementation after the initial dispatch: independent tasks run in isolated Orca worktrees, up to four active workers including reviews. Integrate approved branches sequentially and verify their combined source and regenerated bundles. Later #47–#60 work receives separate subsystem plans against the approved design and issue acceptance criteria; do not accidentally expand a reliability fix into those features. Manual/platform checks remain explicit, and publishing stays blocked until requested.
