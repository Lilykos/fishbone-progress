// Everything that reads or writes a worktree's progress files: the event log
// the command appends to and the panel-opened marker. Each function takes the
// folder that holds them, which `findStore` in store.ts picks. The command and
// the panel's RPC handlers go through here, so they agree on how they're read.
import { access, chmod, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { EMPTY_DASHBOARD, isSettled, latestRun, parseProgress, reduceProgress, type Dashboard, type FileIssue, type NextIds, type ParsedLine } from "../shared/dashboard.ts";
import { EVENT_VERSION, eventSchema, PANEL_OPENED_NAME, PROGRESS_FILE_NAME, type ProgressEvent } from "../shared/events.ts";
import { REPLY_BUDGET_BYTES } from "../shared/page.ts";
import { PLUGIN_ID } from "../shared/plugin-id.ts";
import type { RunSummary } from "../shared/rpc.ts";
import { withLock } from "./lock.ts";
import { appendFileIn, makeFolder, writeFileIn } from "./system.ts";

const LOCK_NAME = `${PROGRESS_FILE_NAME}.lock`;

// Orca (#50): how much of an earlier run travels with one reply. The selector
// lists the newest runs; one run's activity is trimmed to its newest updates, and
// the handler shrinks it further until the JSON fits below Orca's 1 MiB ceiling.
//
// Growth policy (#293): the log is kept whole on purpose — a run's id is its
// start line, so rotating or truncating the head would renumber every saved
// run and orphan the attachment copies named by those ids. Growth is bounded
// per event (MAX_EVENT_TEXT_CHARS, below) and per listing (MAX_RUNS, here);
// a log that outgrows comfortable parsing wants a renumbering migration, not
// silent truncation on append.
export const MAX_RUNS = 50;
export const RUN_ACTIVITY_LIMIT = 40;
export const RUN_REPLY_BYTES = REPLY_BUDGET_BYTES;

// An event as a command builds it; `append` stamps the version and time.
export type EventDraft = { [K in ProgressEvent["type"]]: Omit<Extract<ProgressEvent, { type: K }>, "v" | "ts"> }[ProgressEvent["type"]];

// A draft the event schema rejects. The message names each bad field.
export class InvalidEvent extends Error {}

interface ProgressRead {
  // Whether the worktree has a progress file at all.
  configured: boolean;
  dashboard: Dashboard;
  panelOpened: boolean;
  runId: number | null;
}

// The parsed file per folder, kept until its size or change time moves. The
// file only grows, and the panel and pills read it every few seconds.
// Bounded (#293): at most MAX_PARSED_FILES dashboards are retained, least
// recently read first out — an evicted entry simply parses again on its next
// read, so a long-lived worker cannot retain one parsed log per dashboard
// it has ever polled.
const MAX_PARSED_FILES = 32;
const parsedFiles = new Map<string, { size: number; mtimeMs: number; ctimeMs: number; parsed: ReturnType<typeof parseProgress> }>();
// Replaced file snapshots and their derived data can be collected together.
const dashboards = new WeakMap<ReturnType<typeof parseProgress>, { dashboard: Dashboard; from: number; until: number }>();

// The dashboard at `now`, for the panel, the pills and `show`. Repeated reads
// reuse the last one until the file changes or a stale or overdue time passes.
// Stale and overdue checks use the daemon host's clock, the same clock the
// command stamps events with.
export async function readProgress(directory: string, now = new Date()): Promise<ProgressRead> {
  const live = await readLive(directory, now);
  const panelOpened = await exists(join(directory, PANEL_OPENED_NAME));
  return { ...live, panelOpened };
}

// What the panel is showing, with the id of the run it belongs to, both derived
// from ONE parsed log. A run that starts between two reads must not pair one
// run's deliverable metadata with another run's copy scope (#112 review).
//
// `trace.afterParse` runs once the log's snapshot is taken and before anything
// is derived from it, which is where a test appends a new run: the answer still
// comes from the snapshot that was read, so the pair stays consistent.
export async function readLive(
  directory: string,
  now = new Date(),
  trace?: { afterParse?(): void },
): Promise<{ configured: boolean; dashboard: Dashboard; runId: number | null }> {
  const parsed = await readParsed(directory);
  trace?.afterParse?.();
  if (parsed === null) return { configured: false, dashboard: EMPTY_DASHBOARD, runId: null };
  const slices = runSlices(parsed);
  return { configured: true, dashboard: dashboardAt(parsed, now), runId: slices.length ? slices[slices.length - 1]!.id : null };
}

// The dashboard at `now` for one parsed snapshot, kept until its stale or
// overdue state moves with the clock.
function dashboardAt(parsed: ReturnType<typeof parseProgress>, now: Date): Dashboard {
  let cached = dashboards.get(parsed);
  // A backwards clock jump must also re-evaluate stale/overdue state.
  if (!cached || now.getTime() < cached.from || now.getTime() >= cached.until) {
    const { dashboard, validUntil } = reduceProgress(parsed, now);
    cached = { dashboard, from: now.getTime(), until: validUntil };
    dashboards.set(parsed, cached);
  }
  return cached.dashboard;
}

// The events of the latest run, oldest first.
export async function readLatestRun(directory: string): Promise<ProgressEvent[]> {
  return latestRun((await readParsed(directory))?.events ?? []).map(({ event }) => event);
}

// One run's own lines, and the lines the file couldn't use inside it. A run is
// named by the line its start event sits on: the file only grows, so that stays
// the same for as long as the panel can show the run.
interface RunSlice {
  id: number;
  events: ParsedLine[];
  issues: FileIssue[];
}

function runSlices(parsed: { events: ParsedLine[]; issues: FileIssue[] }): RunSlice[] {
  const starts = parsed.events.filter(({ event }) => event.type === "run.start");
  return starts.map((start, index) => {
    const until = starts[index + 1]?.line ?? Infinity;
    return {
      id: start.line,
      events: parsed.events.filter(({ line }) => line >= start.line && line < until),
      // A line the file couldn't use is the issue of the run it sits in. Lines
      // before the first start stay on the first run, exactly as the current
      // run's dashboard already shows them.
      issues: parsed.issues.filter(({ line }) => line >= (index === 0 ? 0 : start.line) && line < until),
    };
  });
}

function dashboardOf(slice: RunSlice, now: Date): Dashboard {
  return reduceProgress({ events: slice.events, issues: slice.issues }, now).dashboard;
}

function summarize(slice: RunSlice, dashboard: Dashboard): RunSummary {
  // A slice starts with its own run.start, so the derived run is never null.
  const run = dashboard.run!;
  return {
    id: slice.id,
    title: run.title,
    ...(run.subtitle ? { subtitle: run.subtitle } : {}),
    itemLabel: run.itemLabel,
    startedAt: run.startedAt,
    finishedAt: run.finished?.at ?? null,
    outcome: run.finished?.outcome ?? null,
    tickets: dashboard.tickets.length,
    unfinished: dashboard.tickets.filter((ticket) => !isSettled(ticket)).length,
    questions: dashboard.questions.open.length,
  };
}

// Every run in the file, newest first and capped. Summaries only: the panel
// loads one run at a time, so its polls never carry old history.
export async function readRuns(directory: string, now = new Date()): Promise<{ configured: boolean; runs: RunSummary[]; truncated: boolean }> {
  const parsed = await readParsed(directory);
  if (parsed === null) return { configured: false, runs: [], truncated: false };
  const runs = runSlices(parsed)
    .map((slice) => summarize(slice, dashboardOf(slice, now)))
    .reverse();
  return { configured: true, runs: runs.slice(0, MAX_RUNS), truncated: runs.length > MAX_RUNS };
}

// One earlier run's dashboard, from its own events only, or null when the file
// no longer holds that run.
export async function readRun(directory: string, id: number, now = new Date()): Promise<{ summary: RunSummary; dashboard: Dashboard } | null> {
  const parsed = await readParsed(directory);
  if (parsed === null) return null;
  const slice = runSlices(parsed).find((run) => run.id === id);
  if (!slice) return null;
  const dashboard = dashboardOf(slice, now);
  return { summary: summarize(slice, dashboard), dashboard };
}

// Appends the events `write` builds from the file as it is now, in order. One
// command is usually one event; a claim is its claim plus the status it starts
// (#89). Commands that run at once take turns, so each sees the others' events
// and no two hand out the same id. `write` may throw, or return no event, to
// append nothing: a repeat of an answer that is already recorded writes nothing
// (#47).
//
// `after` (the saved-run copy, which shells out to git) runs once the lock
// has been released, with the whole file as it now is (#293): a slow save no
// longer blocks other writers. The copy is rewritten from the full log by the
// next command that appends, so two racing saves can at worst leave the copy
// one command behind until then. `write` itself still runs inside the lock —
// deciding an event (a deliverable copy) is part of the decision the lock
// serializes, and the lock's heartbeat covers its length.
export async function appendProgress<T>(
  directory: string,
  now: () => Date,
  // `events` is the latest run as it is now, oldest first. A command that has
  // to read the file's earlier runs before it decides answers with a promise.
  write: (state: { dashboard: Dashboard; nextIds: NextIds; events: ProgressEvent[] }) =>
    | { event: EventDraft | EventDraft[] | null; result: T }
    | Promise<{ event: EventDraft | EventDraft[] | null; result: T }>,
  after?: (text: string) => Promise<void>,
): Promise<T> {
  await ensurePrivateStore(directory);
  const appended = await withLock(directory, LOCK_NAME, async () => {
    const text = (await readText(directory)) ?? "";
    const parsed = parseProgress(text);
    const { dashboard, nextIds } = reduceProgress(parsed, now());
    const { event, result } = await write({ dashboard, nextIds, events: latestRun(parsed.events).map((line) => line.event) });
    const drafts = event === null ? [] : Array.isArray(event) ? event : [event];
    // Nothing changed, so the file and its saved copy stay as they are.
    if (!drafts.length) return { result, text: null as string | null };
    const at = now().toISOString();
    const lines = drafts.map((draft) => {
      assertBoundedText(draft);
      const checked = eventSchema.safeParse({ v: EVENT_VERSION, ts: at, ...withoutUndefined(draft) });
      if (!checked.success) {
        throw new InvalidEvent(checked.error.issues.map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`).join("; "));
      }
      return JSON.stringify(checked.data);
    });
    // A line cut short (a killed command, a hand edit) would swallow this event, so start a new line.
    const lead = text && !text.endsWith("\n") ? "\n" : "";
    const line = `${lead}${lines.join("\n")}\n`;
    await appendFileIn(directory, PROGRESS_FILE_NAME, line, { mode: 0o600 });
    return { result, text: text + line };
  });
  if (appended.text !== null) await after?.(appended.text);
  return appended.result;
}

// The store folder and — when the store sits in the plugin's state root, as
// findStore puts it — the state root itself, created and kept private
// (700, like the attachments, #293). Tightening happens on open for writing,
// so an upgraded install closes folders an older version left at 755 on its
// next command; reads never write. Best effort throughout: privacy must not
// fail the command that asked for it.
async function ensurePrivateStore(directory: string): Promise<void> {
  await makeFolder(directory, { mode: 0o700 });
  const parent = dirname(directory);
  if (basename(parent) === PLUGIN_ID) await chmod(parent, 0o700).catch(() => {});
}

// The most one free-text field may hold. The panel's reply budget is 900 KiB, and
// a field that fills it on its own would make a long run unreadable (#150 review):
// real titles, notes, activity lines and question text are paragraphs, not books.
const MAX_EVENT_TEXT_CHARS = 64_000;

// Refuses an event whose free text is past that, naming the field, so the writer
// learns now rather than when the panel stops loading. Only the write path is
// checked: a log written before this rule still parses, and its long field is
// clamped in the reply instead of being dropped.
function assertBoundedText(value: unknown, path = "event"): void {
  if (typeof value === "string") {
    if (value.length > MAX_EVENT_TEXT_CHARS) throw new InvalidEvent(`${path} is ${value.length} characters; a fishbone Progress field may hold at most ${MAX_EVENT_TEXT_CHARS}.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertBoundedText(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) assertBoundedText(item, `${path}.${key}`);
}

export async function markPanelOpened(directory: string): Promise<void> {
  await ensurePrivateStore(directory);
  await writeFileIn(directory, PANEL_OPENED_NAME, "", { mode: 0o600 });
}

// #293: sessions Orca answered about without naming the agent's kind can
// never repair a claim (ownerRepairs needs the kind), so asking again on
// every command is a permanent tax of one bounded lookup each. The settled
// outcome is recorded beside the log — session ids of past such answers,
// newest last, capped — and the repair path skips sessions already recorded.
// A lookup that answers nothing records nothing: the session may yet be
// listed. Recording never fails a command, like the save status in store.ts.
const REPAIR_UNAVAILABLE_NAME = "repair-unavailable.json";
const MAX_REPAIR_RECORDS = 64;

export async function repairUnavailable(directory: string, session: string): Promise<boolean> {
  return (await repairRecords(directory)).includes(session);
}

export async function recordRepairUnavailable(directory: string, session: string): Promise<void> {
  try {
    const records = await repairRecords(directory);
    if (records.includes(session)) return;
    await ensurePrivateStore(directory);
    const kept = [...records, session].slice(-MAX_REPAIR_RECORDS);
    await writeFileIn(directory, REPAIR_UNAVAILABLE_NAME, JSON.stringify(kept), { atomic: true, mode: 0o600 });
  } catch {}
}

async function repairRecords(directory: string): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(directory, REPAIR_UNAVAILABLE_NAME), "utf8"));
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

async function readText(directory: string): Promise<string | null> {
  try {
    return await readFile(join(directory, PROGRESS_FILE_NAME), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function readParsed(directory: string): Promise<ReturnType<typeof parseProgress> | null> {
  const info = await stat(join(directory, PROGRESS_FILE_NAME)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) {
    parsedFiles.delete(directory);
    return null;
  }
  const cached = parsedFiles.get(directory);
  if (cached && cached.size === info.size && cached.mtimeMs === info.mtimeMs && cached.ctimeMs === info.ctimeMs) {
    // A hit counts as used: move the entry to the newest end (#293 eviction).
    parsedFiles.delete(directory);
    parsedFiles.set(directory, cached);
    return cached.parsed;
  }
  // Stat before reading: if the file grows in between, the next stat won't match and it's read again.
  const text = await readText(directory);
  if (text === null) {
    parsedFiles.delete(directory);
    return null;
  }
  const parsed = parseProgress(text);
  parsedFiles.set(directory, { size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, parsed });
  while (parsedFiles.size > MAX_PARSED_FILES) {
    const oldest = parsedFiles.keys().next().value;
    if (oldest === undefined) break;
    parsedFiles.delete(oldest);
  }
  return parsed;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}
