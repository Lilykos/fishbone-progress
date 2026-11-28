import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { hasTicketsAndAllSettled, type Dashboard, type Deliverable } from "../shared/dashboard.ts";
import { PROGRESS_FILE_NAME } from "../shared/events.ts";
import type { AttentionResult, DashboardResult, RunFileState, RunResult, RunState, RunsResult } from "../shared/rpc.ts";
import { RUN_ACTIVITY_LIMIT, RUN_REPLY_BYTES, markPanelOpened, readProgress, readRun, readRuns } from "./progress-file.ts";
import { findRoot } from "./paths.ts";
import { resolveRecordedFile } from "./snapshot.ts";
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
  if (input.since === version) return { unchanged: true, version };
  // A long job's live dashboard has the same 1 MiB ceiling as an archived run's
  // (#150 review): trim it rather than let Orca refuse the whole reply.
  const { dashboard, trimmed } = fitDashboard(
    result.dashboard,
    (candidate, marks) => replyBytes({ ...result, dashboard: candidate, file, savedTo, inRepo, lastSave, root, version, ...(hasTrim(marks) ? { trimmed: marks } : {}) } as DashboardResult) <= RUN_REPLY_BYTES,
    result.dashboard.activity.length,
  );
  return boundReply({
    ...result,
    dashboard,
    file,
    savedTo,
    inRepo,
    lastSave,
    root,
    version,
    ...(hasTrim(trimmed) ? { trimmed } : {}),
  });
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
  const files = await runFileStates(root, input.runId, found.dashboard.deliverables);
  const activityTotal = found.dashboard.activity.length;
  const { dashboard, trimmed } = fitDashboard(
    found.dashboard,
    (candidate, marks) => replyBytes({ run: found.summary, dashboard: candidate, files, activityTotal, ...(marks.history ? { trimmed: { history: marks.history } } : {}) }) <= RUN_REPLY_BYTES,
    RUN_ACTIVITY_LIMIT,
  );
  return boundReply({
    run: found.summary,
    dashboard,
    files,
    activityTotal,
    ...(trimmed.history ? { trimmed: { history: trimmed.history } } : {}),
  });
}

// Trims a dashboard to fit Orca's reply budget: activity first, newest kept, and
// then — for a run whose tickets alone are too big — each ticket's oldest changes.
// Every ticket keeps its latest change, nothing important is dropped silently, and
// `trimmed` says what the panel is not seeing. With nothing left to trim the reply
// is returned as it is: the transport refuses it rather than the worker pretending
// a partial run is the whole record.
type Trimmed = NonNullable<DashboardResult["trimmed"]>;
export const hasTrim = (marks: Trimmed): boolean => Boolean(marks.activity || marks.history || marks.text || marks.items);

function fitDashboard(
  dashboard: Dashboard,
  fits: (candidate: Dashboard, marks: Trimmed) => boolean,
  activityLimitStart: number,
): { dashboard: Dashboard; trimmed: Trimmed } {
  const activityTotal = dashboard.activity.length;
  const historyTotal = dashboard.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
  const longestHistory = dashboard.tickets.reduce((longest, ticket) => Math.max(longest, ticket.history.length), 0);
  let activityLimit = Math.min(activityLimitStart, activityTotal);
  let historyLimit = longestHistory;
  const marksFor = (candidate: Dashboard): Trimmed => {
    const shownHistory = candidate.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
    return {
      ...(activityLimit < activityTotal ? { activity: { shown: candidate.activity.length, total: activityTotal } } : {}),
      ...(shownHistory < historyTotal ? { history: { shown: shownHistory, total: historyTotal } } : {}),
    };
  };
  for (;;) {
    let candidate = activityLimit >= activityTotal ? dashboard : { ...dashboard, activity: dashboard.activity.slice(0, activityLimit) };
    if (historyLimit < longestHistory) candidate = { ...candidate, tickets: trimHistories(candidate.tickets, historyLimit) };
    const trimmed = marksFor(candidate);
    if (fits(candidate, trimmed)) return { dashboard: candidate, trimmed };
    if (activityLimit > 0) activityLimit = Math.floor(activityLimit / 2);
    else if (historyLimit > 1) historyLimit = Math.max(1, Math.floor(historyLimit / 2));
    // Nothing left to trim here; boundReply takes over on the whole reply.
    else return { dashboard: candidate, trimmed: marksFor(candidate) };
  }
}

// The last resort, over the whole reply rather than a list of fields: every string
// is clamped and, if that is not enough, every list is capped, until the reply fits
// Orca's budget. A field nobody thought of can therefore not make the panel
// unreachable, and `trimmed.text`/`trimmed.items` say that something was cut.
const REPLY_TEXT_CHARS = 2_000;
const NARROW_TEXT_CHARS = 200;
export function boundReply<T extends { trimmed?: Trimmed }>(reply: T): T {
  // `capEverything` rebuilds plain objects, so the type is the caller's to keep.
  for (const [textChars, itemCap] of [
    [REPLY_TEXT_CHARS, Infinity],
    [REPLY_TEXT_CHARS, 50],
    [NARROW_TEXT_CHARS, 20],
    [NARROW_TEXT_CHARS, 5],
  ] as const) {
    const capped = capEverything(reply, textChars, itemCap);
    if (!capped.text && !capped.items) {
      // Nothing in this stage changed anything. A reply that already fits keeps its
      // identity (the version hash and the panel's poll both rely on that); one that
      // does not must fall through to the stage that caps lists, not be returned
      // unmeasured (#150 review, third pass).
      if (replyBytes(reply) <= RUN_REPLY_BYTES) return reply;
      continue;
    }
    const base = capped.value as { trimmed?: Trimmed; dashboard?: Dashboard };
    const marks: Trimmed = {
      ...(base.trimmed ?? {}),
      ...(capped.text ? { text: true as const } : {}),
      ...(capped.items ? { items: true as const } : {}),
    };
    // A capped list makes the counts in a marker stale: say how many changes and
    // updates the capped reply actually carries, not how many the uncapped one did.
    if (capped.items) {
      const shown = base.dashboard;
      if (marks.history && shown) {
        const history = shown.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
        marks.history = { shown: history, total: marks.history.total };
      }
      if (marks.activity && shown) marks.activity = { shown: shown.activity.length, total: marks.activity.total };
    }
    const bounded = { ...(base as T), trimmed: marks };
    if (replyBytes(bounded) <= RUN_REPLY_BYTES) return bounded;
  }
  const capped = capEverything(reply, NARROW_TEXT_CHARS, 5);
  const base = capped.value as { trimmed?: Trimmed };
  return { ...(base as T), trimmed: { ...(base.trimmed ?? {}), ...(capped.text ? { text: true as const } : {}), ...(capped.items ? { items: true as const } : {}) } };
}

// Every string shortened to `textChars`, every list cut to `itemCap`, with the
// reply's own markers recording that. Copy-on-write: an untouched reply is
// returned as the same object, so a poll that changed nothing keeps the identity
// the panel (and the version hash above) relies on. Numbers, booleans and ids stay
// as they are.
function capEverything(value: unknown, textChars: number, itemCap: number): { value: unknown; text: boolean; items: boolean } {
  const cut = { text: false, items: false };
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") {
      if (item.length <= textChars) return item;
      cut.text = true;
      return `${item.slice(0, textChars)}…`;
    }
    if (Array.isArray(item)) {
      const shown = itemCap === Infinity || item.length <= itemCap ? item : item.slice(0, itemCap);
      const mapped = shown.map(walk);
      const changedLength = shown.length !== item.length;
      if (changedLength) cut.items = true;
      return mapped.some((entry, index) => entry !== shown[index]) || changedLength ? mapped : item;
    }
    if (item && typeof item === "object") {
      const entries = Object.entries(item as Record<string, unknown>);
      let changed = false;
      const next: Record<string, unknown> = {};
      for (const [key, entry] of entries) {
        const walked = walk(entry);
        if (walked !== entry) changed = true;
        next[key] = walked;
      }
      return changed ? next : item;
    }
    return item;
  };
  const walked = walk(value);
  return { value: walked, text: cut.text, items: cut.items };
}

// The newest `limit` changes of each ticket, oldest first out.
function trimHistories(tickets: Dashboard["tickets"], limit: number): Dashboard["tickets"] {
  return tickets.map((ticket) => (ticket.history.length > limit ? { ...ticket, history: ticket.history.slice(-limit) } : ticket));
}

// The whole reply as Orca's transport would encode it.
function replyBytes(result: unknown): number {
  return Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
}

// Where each archived deliverable's file is now. A path that no longer resolves
// is `missing` rather than an error: the panel explains it with the recorded
// path. A report recorded from another worktree is read from the dashboard's
// own copy of it.
async function runFileStates(root: string, runId: number, deliverables: Deliverable[]): Promise<RunFileState[]> {
  const states: RunFileState[] = [];
  for (const deliverable of deliverables) {
    if (!deliverable.path) {
      states.push({ id: deliverable.id, state: "url" });
      continue;
    }
    const found = resolveRecordedFile(root, deliverable.path, { runId, deliverableId: deliverable.id });
    if (found.state !== "present") {
      states.push({ id: deliverable.id, state: found.state });
      continue;
    }
    const info = await stat(found.real).catch(() => null);
    if (!info) {
      states.push({ id: deliverable.id, state: "missing" });
      continue;
    }
    states.push({ id: deliverable.id, state: "present", ...(info.isDirectory() ? { folder: true } : {}) });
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
