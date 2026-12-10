import { defineRpc } from "@getpaseo/plugin";
import * as z from "zod";
import { MAX_REVIEW_COMMENT_CHARS, REVIEW_STATES, type ReviewState } from "./events.ts";
import { oneLine } from "./format.ts";
import type { Dashboard, Deliverable } from "./dashboard.ts";
import type { WhatsNew } from "./whats-new.ts";

// `panelOpened`: the Progress panel has been opened for this worktree before.
// `root`: the worktree root the file was read from, which stored paths are
// relative to. It can sit above the workspace directory.
// `file`: where the progress file is, for people. `savedTo`: the repo folder
// each run is saved to, or null when history stays on this computer.
// `inRepo`: saving history needs a git repo to keep the choice in.
// `lastSave`: what happened the last time the run was saved into `savedTo`,
// or null when nothing was attempted. `version` changes whenever anything else
// in the result does.
export type DashboardResult = {
  configured: boolean;
  dashboard: Dashboard;
  runId: number | null;
  panelOpened: boolean;
  file: string;
  savedTo: string | null;
  inRepo: boolean;
  lastSave: SaveStatus | null;
  root: string;
  version: string;
  // A long run's activity (and, in the extreme, its ticket histories) is trimmed
  // to fit Orca's reply budget rather than being refused whole, and this says what
  // the panel is not seeing. Absent when the reply is complete (#150 review).
  trimmed?: {
    activity?: { shown: number; total: number };
    history?: { shown: number; total: number };
    // One free-text field was longer than a reply may carry and was cut short.
    text?: true;
    // The reply held more items than it could carry and the list was cut.
    items?: true;
  };
};

// Whether the last save of the run into the repo's chosen folder wrote its
// file, when it was tried, and what stopped it when it didn't. The problem is
// a name, not a sentence, so the panel words it in English (#83, #91).
export type SaveStatus = {
  folder: string;
  ok: boolean;
  at: string;
  // Orca (#58): a folder step is a file or a link, or the file can't be written.
  problem?: "folderUnusable" | "writeFailed";
};

export const getDashboard = defineRpc({
  name: "progress.get",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    // The version the caller already has; if it's current, the reply is `unchanged`.
    since: z.string().optional(),
  }),
  output: z.custom<DashboardResult | { unchanged: true; version: string }>(),
});

export type RunState = "closed" | "ticketsLeft" | "ticketsSettled";
export type AttentionResult = { configured: boolean; questions: number; stuck: number; run: RunState; panelOpened: boolean };

export const getAttention = defineRpc({
  name: "progress.attention",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
  }),
  output: z.custom<AttentionResult>(),
});

// #49: the attention queue across every local workspace, so a decision made
// elsewhere is not lost while the panel shows one workspace. Items are plain
// JSON and bounded by what the dashboard already holds.
export type NeedsYouItem = {
  kind: "question" | "blocker" | "permission";
  // The question's id, the stuck item's key, or "permission" for a wait.
  id: string;
  // The question or blocker as written. Null for a permission wait, which the
  // panel words in English (#83, #91).
  title: string | null;
  // When it started waiting, as an ISO time, when the dashboard or Orca says.
  since: string | null;
};

// One workspace's place in the queue. `state: "error"` means the read failed:
// that is unknown, not a settled workspace.
export type NeedsYouWorkspace = {
  workspaceId: string;
  name: string;
  branch: string | null;
  state: "ok" | "error";
  // Whether its work is stopped or still going; absent when the read failed.
  work?: "stopped" | "continuing";
  items: NeedsYouItem[];
};

// `at` is when the last look finished; without one the queue is unknown, not
// empty. `remote` counts workspaces Orca runs elsewhere, which this cannot read.
// `truncated` means Orca cut the workspace list, so some workspaces were not
// checked: the report is unknown, never complete (#49 fix round 1).
export type NeedsYouReport = {
  at: string | null;
  count: number;
  remote: number;
  workspaces: NeedsYouWorkspace[];
  truncated?: boolean;
};

export const getNeedsYou = defineRpc({
  name: "progress.needs-you",
  input: z.object({}),
  output: z.custom<NeedsYouReport>(),
});
// The owner's review of one deliverable (#53), recorded through the worker's
// `adapter.record-review` route rather than an upstream RPC, so upstream's
// `index.server.ts` keeps its own list. The panel names the deliverable and the
// state; the worker proves both against the run it resolves and appends the
// event itself.
export const reviewRequest = z.object({
  workspaceId: z.string().min(1),
  // A deliverable of the current run, like "D3".
  deliverableId: z.string().min(1),
  // When the panel saw that deliverable added. Ids restart with every run, so this
  // is what tells this run's D1 from a newer run's reused id (fix round 1, F2).
  expectAddedAt: z.string().trim().min(1),
  state: z.enum(REVIEW_STATES),
  // Trimmed before the limit, so padding can't make an acceptable comment refused.
  // Only Changes requested is offered a comment by the panel (#53 fix round 1, F5).
  comment: z.string().trim().max(MAX_REVIEW_COMMENT_CHARS).optional(),
});
export type ReviewRequest = z.infer<typeof reviewRequest>;

// What the log now holds for that deliverable.
export type ReviewRecord = { state: ReviewState; comment?: string; at: string };
export type ReviewReply = { state: "recorded"; review: ReviewRecord } | { state: "invalid"; message: string };

// Why a review can't be recorded, or the comment to keep. Changes requested is
// an instruction to the agent, so it needs a comment; Reviewed has none in the
// panel (the schema stays tolerant of one in a hand-written log). A review of the
// wrong telling of a reused id is refused rather than written to the new run.
export function planReview(
  deliverable: Deliverable | undefined,
  id: string,
  state: ReviewState,
  expectAddedAt: string,
  rawComment?: string,
): { kind: "record"; comment?: string } | { kind: "invalid"; message: string } {
  if (!deliverable) return { kind: "invalid", message: `${id} isn't in this run.` };
  // The panel names the deliverable it drew; a new run reusing D1 has its own.
  if (deliverable.addedAt !== expectAddedAt) return { kind: "invalid", message: "This run has changed; reopen the deliverable." };
  // A review comment is printed into the agent's terminal by `show` and the recap,
  // so it is stored as one line with no control characters (F6): a paste can carry
  // an escape sequence, and the route trusts nothing the panel sends. A comment
  // made only of controls has nothing left, so it counts as empty.
  const comment = rawComment === undefined ? undefined : oneLine(rawComment) || undefined;
  if (comment && comment.length > MAX_REVIEW_COMMENT_CHARS)
    return { kind: "invalid", message: `A review comment is at most ${MAX_REVIEW_COMMENT_CHARS} characters; this one has ${comment.length}. Summarize it instead.` };
  if (state === "changes_requested" && !comment) return { kind: "invalid", message: "Changes requested needs a short comment saying what should change." };
  return { kind: "record", ...(comment ? { comment } : {}) };
}

// Records that the Progress panel was opened, so the "Progress" pill goes away for good.
export const markPanelOpened = defineRpc({
  name: "progress.panel.opened",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
  }),
  output: z.object({}),
});

// The `fishbone-progress` launcher on this host. "foreign" means another
// file already sits at that path; the plugin leaves it alone.
const launcherStatus = z.object({
  path: z.string(),
  state: z.enum(["missing", "current", "outdated", "foreign"]),
  onPath: z.boolean(),
});
export type LauncherStatus = z.infer<typeof launcherStatus>;

export const getLauncherStatus = defineRpc({
  name: "progress.launcher.status",
  input: z.object({}),
  output: launcherStatus,
});

export const installLauncher = defineRpc({
  name: "progress.launcher.install",
  input: z.object({}),
  output: launcherStatus,
});

// Whether agents get the Progress tools. Upstream's contract names
// "unsupported" (before Paseo 0.14) and the host's "Enable Paseo tools"
// setting as "on" or "off"; under Orca the sole handler (server/tool.ts)
// always answers "unsupported", so "on"/"off" are retained in the contract
// for upstream compat but never produced, and the panel no longer polls
// this RPC (#309).
export const TOOLS_STATES = ["unsupported", "off", "on"] as const;
export type ToolsState = (typeof TOOLS_STATES)[number];

export const getToolsStatus = defineRpc({
  name: "progress.tools.status",
  input: z.object({}),
  output: z.object({ state: z.enum(TOOLS_STATES) }),
});

// The fishbone-progress skill, linked into each agent's skills folder.
const skillState = z.enum(["missing", "current", "outdated", "foreign"]);
const skillStatus = z.object({
  state: skillState,
  targets: z.array(z.object({ path: z.string(), state: skillState })),
  // Orca: "skillshare" when skillshare installs the skill for every agent (#1).
  manager: z.literal("skillshare").optional(),
});
export type SkillStatus = z.infer<typeof skillStatus>;

export const getSkillStatus = defineRpc({
  name: "progress.skill.status",
  input: z.object({}),
  output: skillStatus,
});

export const installSkill = defineRpc({
  name: "progress.skill.install",
  input: z.object({}),
  output: skillStatus,
});

// #291: the directory's review asks for a removal path for what Install writes
// outside the plugin: the command in PATH and the agent skill. The output is
// each piece's state after, so the setup card shows Install again, and the
// paths that were actually removed (a file this plugin didn't write stays).
export const removeSetup = defineRpc({
  name: "progress.setup.remove",
  input: z.object({}),
  output: z.object({ launcher: launcherStatus, skill: skillStatus, removed: z.array(z.string()) }),
});

// The skill agents get: its SKILL.md without the frontmatter, and the
// frontmatter's description.
export const readSkill = defineRpc({
  name: "progress.skill.read",
  input: z.object({}),
  output: z.object({ markdown: z.string(), description: z.string() }),
});

// The folders inside one folder of the worktree ("" is the top), for the
// folder picker.
export const listFolders = defineRpc({
  name: "progress.folders.list",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    folder: z.string(),
  }),
  output: z.object({ folder: z.string(), folders: z.array(z.string()) }),
});

// Starts saving each run to a folder in the repo (relative to the worktree
// root), for every worktree of the repo, or stops when `folder` is null.
export const setHistoryFolder = defineRpc({
  name: "progress.history.set",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    folder: z.string().nullable(),
  }),
  output: z.object({ savedTo: z.string().nullable() }),
});

// Orca (#50): earlier runs. Every `run.start` in the worktree's file begins a
// run; the selector needs only these summaries, so a poll of the current run
// never carries old history with it. `id` is the line the run's start event sits
// on, which stays the same while the file only grows. `unfinished` counts the
// tickets not done or skipped when the run is read.
export type RunSummary = {
  id: number;
  title: string;
  subtitle?: string;
  itemLabel: string;
  startedAt: string;
  finishedAt: string | null;
  outcome: string | null;
  tickets: number;
  unfinished: number;
  // Questions still open in that run.
  questions: number;
};

export type RunsResult = { configured: boolean; truncated: boolean; runs: RunSummary[] };

// Where an archived deliverable's file is now. `missing`: nothing at the path the
// agent recorded any more (moved or deleted). `outside`: it now resolves outside
// the worktree, so the worker refuses to open it. `url`: it was a web link.
export type RunFileState = { id: string; state: "present" | "missing" | "outside" | "url"; folder?: boolean };

// One run loaded on demand: its own dashboard, built the way the current run's is,
// and the file state of each deliverable. A long activity list is trimmed to the
// newest updates that fit the panel's reply budget; `activityTotal` says how many
// the run has. `trimmed` names anything else the reply had to leave out, so the
// run view never shows a partial record as if it were whole.
export type RunResult = {
  run: RunSummary;
  dashboard: Dashboard;
  files: RunFileState[];
  activityTotal: number;
  trimmed?: { history?: { shown: number; total: number }; text?: true; items?: true };
};

// Lists the runs in the worktree's progress file, newest first.
export const listRuns = defineRpc({
  name: "progress.runs",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
  }),
  output: z.custom<RunsResult>(),
});

// Opens one earlier run, read-only: nothing here can answer into, or resolve a
// reference against, the current run.
export const getRun = defineRpc({
  name: "progress.run.get",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    runId: z.number().int().min(1),
  }),
  output: z.custom<RunResult>(),
});

// Opens a recorded local deliverable on the daemon host with its default app.
export const openDeliverable = defineRpc({
  name: "progress.deliverable.open",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    // A deliverable ("D3") or a question attachment ("Q7.2").
    ref: z.string().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: z.number().int().min(1).optional(),
  }),
  output: z.object({ opened: z.string() }),
});

export const canOpenOnHost = defineRpc({
  name: "progress.host.can-open",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
  }),
  output: z.object({ canOpen: z.boolean() }),
});

// An image, text or Markdown file's contents, for the preview dialog.
export const previewDeliverable = defineRpc({
  name: "progress.deliverable.preview",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    // A deliverable ("D3") or a question attachment ("Q7.2").
    ref: z.string().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: z.number().int().min(1).optional(),
  }),
  output: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("image"), path: z.string(), dataUri: z.string(), bytes: z.number() }),
    z.object({ kind: z.literal("video"), path: z.string(), mimeType: z.string(), bytes: z.number() }),
    z.object({ kind: z.literal("pdf"), path: z.string(), bytes: z.number() }),
    z.object({ kind: z.literal("text"), path: z.string(), text: z.string(), bytes: z.number(), truncated: z.boolean() }),
    z.object({ kind: z.literal("markdown"), path: z.string(), markdown: z.string(), bytes: z.number(), truncated: z.boolean() }),
    z.object({ kind: z.literal("folder"), entries: z.array(z.object({ name: z.string(), folder: z.boolean() })), truncated: z.boolean() }),
  ]),
});

export const readDeliverablePiece = defineRpc({
  name: "progress.deliverable.piece",
  input: z.object({
    workspaceId: z.string().min(1),
    workspaceDirectory: z.string().min(1),
    ref: z.string().min(1),
    // The run to read it from, when it is an earlier run the browser shows.
    runId: z.number().int().min(1).optional(),
    offset: z.number().int().min(0),
  }),
  output: z.object({ data: z.string(), bytes: z.number() }),
});

// This version's changelog notes, once after an update; null otherwise.
// `headline` is the first sentence of the first note, without Markdown.
// A changelog bullet. `title` is its bold lead without Markdown, when it has
// one; `body` is the rest, Markdown kept.
export const getWhatsNew = defineRpc({
  name: "progress.whats-new.get",
  input: z.object({}),
  output: z.custom<WhatsNew | null>(),
});

// The user closed it; it stays away for this version.
export const dismissWhatsNew = defineRpc({
  name: "progress.whats-new.dismiss",
  input: z.object({ version: z.string().min(1) }),
  output: z.object({}),
});
