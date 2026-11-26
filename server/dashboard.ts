import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { hasTicketsAndAllSettled, type Dashboard, type Deliverable } from "../shared/dashboard.ts";
import { PROGRESS_FILE_NAME } from "../shared/events.ts";
import type { AttentionResult, DashboardResult, RunFileState, RunResult, RunState, RunsResult } from "../shared/rpc.ts";
import { RUN_ACTIVITY_LIMIT, RUN_REPLY_BYTES, markPanelOpened, readProgress, readRun, readRuns } from "./progress-file.ts";
import { findRoot, outside } from "./paths.ts";
import { findStore, historyFolder, inGitRepo, lastSaveStatus, listFolders, saveRunCopy, setHistoryFolder } from "./store.ts";

const versions = new WeakMap<Dashboard, { key: string; version: string }>();

export async function handleMarkPanelOpened(input: { workspaceId: string; workspaceDirectory: string }, _context: PluginHandlerContext) {
  await markPanelOpened((await findStore(findRoot(input.workspaceDirectory))).directory);
  return {};
}

// The panel polls with the version it already has; when nothing it shows has
// changed, the reply is just "unchanged" instead of the whole dashboard again.
export async function handleGetDashboard(
  input: { workspaceId: string; workspaceDirectory: string; since?: string },
  _context: PluginHandlerContext,
): Promise<DashboardResult | { unchanged: true; version: string }> {
  const root = findRoot(input.workspaceDirectory);
  const store = await findStore(root);
  const result = await readProgress(store.directory);
  const file = join(store.shown, PROGRESS_FILE_NAME);
  const savedTo = await historyFolder(root);
  const inRepo = await inGitRepo(root);
  // Orca (#58): what the last save into that folder actually did.
  const lastSave = savedTo ? await lastSaveStatus(root) : null;
  const key = JSON.stringify([result.panelOpened, file, savedTo, inRepo, lastSave]);
  let cached = versions.get(result.dashboard);
  if (!cached || cached.key !== key) {
    cached = {
      key,
      version: createHash("sha1")
        .update(JSON.stringify(result) + key)
        .digest("base64url"),
    };
    versions.set(result.dashboard, cached);
  }
  const { version } = cached;
  return input.since === version ? { unchanged: true, version } : { ...result, file, savedTo, inRepo, lastSave, root, version };
}

// Orca (#50): every run in the worktree's file, as summaries. Only asked for
// while the run browser is open.
export async function handleListRuns(
  input: { workspaceId: string; workspaceDirectory: string },
  _context: PluginHandlerContext,
): Promise<RunsResult> {
  return readRuns((await findStore(findRoot(input.workspaceDirectory))).directory);
}

// Orca (#50): one earlier run, read-only. Its dashboard comes from the same
// derivation the current run uses, and each deliverable carries where its file is
// now, checked the way the worker opens files: links resolved, inside the
// worktree. A long activity list is trimmed until the whole reply fits.
export async function handleGetRun(
  input: { workspaceId: string; workspaceDirectory: string; runId: number },
  _context: PluginHandlerContext,
): Promise<RunResult> {
  const root = findRoot(input.workspaceDirectory);
  const found = await readRun((await findStore(root)).directory, input.runId);
  if (!found) throw new Error("That run isn't in this worktree's progress file any more.");
  const files = await runFileStates(root, found.dashboard.deliverables);
  const activityTotal = found.dashboard.activity.length;
  // Activity goes first; then, for a run whose tickets alone are too big, each
  // ticket's oldest changes. Every ticket keeps its latest change, and `trimmed`
  // tells the panel what it isn't seeing.
  const historyTotal = found.dashboard.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
  const longestHistory = found.dashboard.tickets.reduce((longest, ticket) => Math.max(longest, ticket.history.length), 0);
  let activityLimit = Math.min(RUN_ACTIVITY_LIMIT, activityTotal);
  let historyLimit = longestHistory;
  for (;;) {
    let dashboard = activityLimit >= activityTotal ? found.dashboard : { ...found.dashboard, activity: found.dashboard.activity.slice(0, activityLimit) };
    if (historyLimit < longestHistory) dashboard = { ...dashboard, tickets: trimHistories(dashboard.tickets, historyLimit) };
    const shownHistory = dashboard.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
    const result: RunResult = {
      run: found.summary,
      dashboard,
      files,
      activityTotal,
      ...(shownHistory < historyTotal ? { trimmed: { history: { shown: shownHistory, total: historyTotal } } } : {}),
    };
    if (replyBytes(result) <= RUN_REPLY_BYTES) return result;
    if (activityLimit > 0) activityLimit = Math.floor(activityLimit / 2);
    else if (historyLimit > 1) historyLimit = Math.max(1, Math.floor(historyLimit / 2));
    // Nothing left to trim: the transport refuses the reply rather than the
    // worker pretending a partial run is the whole record.
    else return result;
  }
}

// The newest `limit` changes of each ticket, oldest first out.
function trimHistories(tickets: Dashboard["tickets"], limit: number): Dashboard["tickets"] {
  return tickets.map((ticket) => (ticket.history.length > limit ? { ...ticket, history: ticket.history.slice(-limit) } : ticket));
}

// The whole reply as Orca's transport would encode it.
function replyBytes(result: RunResult): number {
  return Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
}

// Where each archived deliverable's file is now. A path that no longer resolves
// is `missing` rather than an error: the panel explains it with the recorded path.
async function runFileStates(root: string, deliverables: Deliverable[]): Promise<RunFileState[]> {
  // A worktree that went away (a removed checkout) has no files left to check.
  const realRoot = await realpath(root).catch(() => null);
  const states: RunFileState[] = [];
  for (const deliverable of deliverables) {
    if (!deliverable.path) {
      states.push({ id: deliverable.id, state: "url" });
      continue;
    }
    const realTarget = realRoot ? await realpath(resolve(realRoot, deliverable.path)).catch(() => null) : null;
    if (!realRoot || !realTarget) {
      states.push({ id: deliverable.id, state: "missing" });
      continue;
    }
    if (outside(relative(realRoot, realTarget))) {
      states.push({ id: deliverable.id, state: "outside" });
      continue;
    }
    const info = await stat(realTarget).catch(() => null);
    states.push({ id: deliverable.id, state: "present", ...(info?.isDirectory() ? { folder: true } : {}) });
  }
  return states;
}

// Just what a message-box pill needs, so polling every workspace stays small.
export async function handleGetAttention(input: { workspaceId: string; workspaceDirectory: string }, _context: PluginHandlerContext): Promise<AttentionResult> {
  const { configured, dashboard, panelOpened } = await readProgress((await findStore(findRoot(input.workspaceDirectory))).directory);
  return {
    configured,
    questions: dashboard.questions.open.length,
    stuck: dashboard.stuck.length,
    run: runState(dashboard),
    panelOpened,
  };
}

function runState(dashboard: Dashboard): RunState {
  if (!dashboard.run || dashboard.run.finished) return "closed";
  return hasTicketsAndAllSettled(dashboard.tickets) ? "ticketsSettled" : "ticketsLeft";
}

export async function handleListFolders(input: { workspaceId: string; workspaceDirectory: string; folder: string }, _context: PluginHandlerContext) {
  return listFolders(findRoot(input.workspaceDirectory), input.folder);
}

// Runs only when the user picks a folder, or stops saving, in the panel.
export async function handleSetHistoryFolder(
  input: { workspaceId: string; workspaceDirectory: string; folder: string | null },
  _context: PluginHandlerContext,
) {
  const root = findRoot(input.workspaceDirectory);
  const savedTo = await setHistoryFolder(root, input.folder);
  // Orca: save the run on screen now, so the choice shows in the repo at once.
  if (savedTo) {
    const text = await readFile(join(findStore(root).directory, PROGRESS_FILE_NAME), "utf8").catch(() => null);
    if (text) await saveRunCopy(root, text);
  }
  return { savedTo };
}
