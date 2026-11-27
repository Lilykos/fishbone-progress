# Approved Progress improvements

The owner approved the 2026-11-26 plugin review and requested GitHub issues plus implementation through Orca workers: Luna high for code, Terra medium for review. This document records that approved direction; it does not request another approval cycle.

The owner later requested parallel isolated workers, then selected Pi with DeepSeek 4.1 through OpenRouter for all new implementation after the assigned Luna tasks finish. Pi's installed model catalog lists `openrouter/deepseek/deepseek-v4.1-flash-1017`; this is the selected model, with medium thinking. Existing Luna assignments (#41, #42, #43, #45), including their review corrections, finish on Luna. Terra medium remains the reviewer.

## Intent

Make Progress dependable for answering decisions, seeing what needs attention across workspaces, reviewing results, and recovering earlier work. Keep its local event log, per-worktree isolation, existing React/React Native Web client, and Orca's native PDF viewer.

## Approaches

The approved approach is incremental changes in four batches: reliability, everyday use, multiple jobs and continuity, then deliverable review and supported platform integration. Each issue is independently tested and reviewed. A framework rewrite and a cloud service are outside the scope. The visual concept illustrates information hierarchy, not pixel-exact styling or a promise that unsupported Orca APIs exist.

The approved [interactive layout concept](2026-11-26-progress-concept.html) uses sample data and does not perform live plugin actions.

## Backlog

The complete acceptance criteria and dependencies live in [roadmap #61](https://github.com/Lilykos/orca-progress/issues/61).

| Issue | Scope |
| --- | --- |
| #41 | Image/video responses fit the actual transport budget; clear image fallback |
| #42 | Skillshare source health and actual target synchronization; recoverable retry |
| #43 | Shared modal focus, inert background, topmost Escape, focus restoration |
| #44 | All deliverable icons render and their coverage is checked |
| #45 | Markdown document/line fragments are separated from filesystem paths |
| #46 | HTML uses UTF-8 reply sizing and actionable failure handling |
| #47 | Durable answers, free text, one primary action, delivery distinct from acknowledgment |
| #48 | Truthful agent activity, permission waits, blockers, and reporting freshness |
| #49 | Persistent local cross-workspace attention queue and aggregate badge |
| #50 | Read-only previous-run browser with safe historical references |
| #51 | Safe start semantics when another run still has unfinished work |
| #52 | Deterministic copyable handoff/recap from structured run data |
| #53 | Durable deliverable review states/comments and consistent file actions |
| #54 | Investigate and implement only supported native-chat identity/navigation/delivery |
| #55 | Workspace/run context, compact current work, clearer attention hierarchy and review outputs |
| #56 | Ticket search and Working/Waiting/Blocked/All filters |
| #57 | Consolidated setup health, starter prompt, notification settings in the panel |
| #58 | Suggested history folder, explicit repository-wide scope, actual save results/retry |
| #59 | Tab keyboard semantics, announced feedback, reduced motion, zoom/readability |
| #60 | Local verification command and realistic transport/browser checks |

Existing #5, #6, #7, #18, #21, #23, and #24 retain their manual/platform follow-through. Publishing remains #22 and requires the owner's request.

## Binding constraints

- Use Orca orchestration workers, not another subagent mechanism. Existing Luna assignments (#41, #42, #43, #45) finish with `codex`, model `gpt-6-luna`, effort `high`. After those tasks finish, new implementation uses `pi`, model `openrouter/deepseek/deepseek-v4.1-flash-1017`, effort `medium`. Reviewers use `codex`, model `gpt-6.1-terra`, effort `medium`.
- One implementation issue per branch. Use an isolated Orca-managed worktree for code; do not code on the coordinator's main checkout. A fresh reviewer checks each issue before integration.
- No CI, GitHub Actions, paid infrastructure, framework rewrite, or new runtime dependency for these reliability fixes.
- Do not operate the owner's Orca window, switch its focused workspace, open real test files/apps, submit prompts to unrelated agents, change global installations, or publish without separate approval. Starting the explicitly requested background Orca workers is authorized.
- Keep PDFs opening in Orca's own viewer. Preserve workspace resolution, symlink/path confinement, terminal target validation, and plain-JSON answers.
- Tests are local. First observe a meaningful failing regression test, then implement. Run focused tests while iterating, then `npm test` and `npm run typecheck` on the final change; record the evidence.
- Commit rebuilt `dist/` and `panel/app.js` with source changes. List upstream-file changes in `UPSTREAM.md`. Existing tests may be adjusted for the approved behavior; unrelated contracts stay intact.
- Commit messages end with the agent's `Co-Authored-By` line. Workers do not push, merge, close issues, or dispatch other agents; the coordinator owns those actions.

## Reliability design decisions

For #41, keep the preview protocol unchanged: set binary pieces to 512 KiB and cap inline images at 720 KiB raw. Those sizes leave encoded JSON below Orca's 1 MiB reply budget. Larger images get a visible reason plus an explicit Open in Orca action. This is an intentional bounded fallback, not a claim to support full-sized images inside the panel. All later transport changes must preserve that bound.

For #42, use skillshare's read-only `diff --json -g` to identify actionable drift for this skill in configured targets; do not declare this skill unhealthy because unrelated skills drift. An installed source with applicable `orca-progress` sync actions is not current. Explicit repair can sync without reinstalling an already-current source. Never use `--force` or edit skillshare configuration.

For #43, manage active modal layers in the shared adapter; move/contain/restore focus, preserve existing background inert/ARIA state, and consume Escape only for the topmost layer. Do not rely on Orca having Paseo's focus trap.

For #45, split a raw fragment before decoding the file path, so encoded `#` can remain part of a real filename. Scroll same-document anchors within their own rendered Markdown container. Current `editor.open` has only `workspaceId` and `path`: open the correct file and explain an unsupported line jump instead of inventing a line-position argument.

For #46, check the UTF-8 size of the entire serialized response, with 900 KiB as the preview payload budget below the 1 MiB transport ceiling. Read, fallback-open, and transport failures are visible; stale work from a previous workspace produces no late preview or navigation.

## Verification and release limits

The reviewed baseline is 323 passing tests, clean typecheck and valid manifest at main commit `33d44a2`. Headless probes reproduced missing icons, modal focus staying outside, broken file fragments, false-current skillshare sync recovery, and over-budget media/HTML replies. Live Orca/VoiceOver and Windows/Linux have not been verified in this review. No CI is required or to be added.
