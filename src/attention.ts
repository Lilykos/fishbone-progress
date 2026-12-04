// What stands in for Paseo's composer pills outside the panel: a status bar
// item for the focused workspace, and a desktop notification for each new
// question in any workspace on this computer. Counts and words are upstream's.
// #49 adds one aggregate over every local workspace: the Needs you view in the
// panel reads the same look, so nothing is scanned twice.
import { messages, type ProgressMessages } from "../client/i18n.ts";
import type { NeedsYouItem, NeedsYouReport, NeedsYouWorkspace, RunState } from "../shared/rpc.ts";

export type WorkspaceAttention = {
  configured: boolean;
  run: RunState;
  stuck: number;
  questions: { id: string; question: string; askedAt?: string }[];
  // #49: the named blockers and when each started, for the Needs you view.
  blockers?: { id: string; title: string; since: string }[];
};

// One workspace Orca lists on this computer. `state` is Orca's own agent state
// for it: "permission" while an agent waits for the user, "working" while it
// works. Remote workspaces are listed so the view can say they are unsupported.
export type AttentionWorkspace = {
  id: string;
  name: string;
  directory: string;
  branch?: string | null;
  state?: "working" | "permission" | "done" | "active" | "inactive";
  // When the workspace last did anything, in ms since the epoch, as Orca says.
  lastActivityAt?: number | null;
  remote?: boolean;
};

// What one look found for one workspace. `failed` is a read that threw: it is
// unknown, not resolved, so the view must show it as such.
export type NeedsReading = {
  workspace: AttentionWorkspace;
  attention: WorkspaceAttention | null;
  failed?: boolean;
};

// Orca's workspace.list answer, as far as a look needs it. `truncated` means the
// list was cut, so some workspaces were not checked; `statusTruncated` means
// their statuses may be incomplete. Either makes the report unknown, never
// complete (#49 fix round 1).
export type WorkspaceList = {
  workspaces: AttentionWorkspace[];
  truncated?: boolean;
  statusTruncated?: boolean;
};

// What a look needs. `focused` is optional: the badge needs it, the panel's
// request does not.
export type LookDeps = {
  focused?(): Promise<string | null>;
  workspaces(): Promise<WorkspaceList | AttentionWorkspace[]>;
  read(directory: string): Promise<WorkspaceAttention | null>;
};

export type Look = {
  focused: string | null;
  readings: NeedsReading[];
  report: NeedsYouReport;
};

export type StatusItem = { visible: boolean; text?: string; tone?: "neutral" | "warning" | "danger"; tooltip?: string };

// What the badge counts beyond the focused workspace's own report (#49).
export type StatusMore = {
  // Permission waits in the focused workspace, which its report doesn't count.
  permission?: number;
  // Items waiting in other workspaces on this computer.
  elsewhere?: number;
  // Workspaces whose read failed, so the badge does not look resolved.
  readFailed?: number;
  // A cut workspace list, so the badge does not look resolved either.
  truncated?: boolean;
  // A blocker or a failed read in another workspace.
  danger?: boolean;
};

export function statusItem(report: WorkspaceAttention | null, m: ProgressMessages = messages, more: StatusMore = {}): StatusItem {
  const questions = report?.questions.length ?? 0;
  const stuck = report?.stuck ?? 0;
  const permission = more.permission ?? 0;
  const elsewhere = more.elsewhere ?? 0;
  const readFailed = more.readFailed ?? 0;
  const truncated = Boolean(more.truncated);
  const waiting = Boolean(questions || stuck || permission || elsewhere || readFailed || truncated);
  // Fishbone (guide §10): the item says something or is hidden. With nothing waiting it used to
  // read a bare "Progress"; the sidebar icon and "Progress: Open panel" still open the panel.
  if (!waiting) return { visible: false };
  const parts = ["Progress"];
  if (questions) parts.push(m.questionCount(questions));
  if (stuck) parts.push(m.stuckCount(stuck));
  if (permission) parts.push(m.permissionCount(permission));
  if (elsewhere) parts.push(m.elsewhereCount(elsewhere));
  if (readFailed) parts.push(m.readFailedCount(readFailed));
  if (truncated) parts.push(m.needsYouTruncated);
  return {
    visible: true,
    text: parts.join(" · "),
    tone: stuck || readFailed || truncated || more.danger ? "danger" : questions || permission || elsewhere ? "warning" : "neutral",
    tooltip: m.needsYou,
  };
}

// The "waiting" count for a workspace whose agent is waiting for the user.
function permissionItem(workspace: AttentionWorkspace): NeedsYouItem {
  return { kind: "permission", id: "permission", title: null, since: isoOrNull(workspace.lastActivityAt) };
}

function isoOrNull(ms: number | null | undefined): string | null {
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

// #49: one plain-JSON report over every workspace the look read. A workspace
// with no Progress file is left out; a failed read is kept as an error; a
// remote workspace is counted, not read. Exported so the aggregation can be
// tested without timers.
export function needsReport(readings: NeedsReading[], at: string, truncated = false): NeedsYouReport {
  const workspaces: NeedsYouWorkspace[] = [];
  let remote = 0;
  for (const reading of readings) {
    const { workspace } = reading;
    if (workspace.remote) {
      remote++;
      continue;
    }
    if (reading.failed) {
      workspaces.push({ workspaceId: workspace.id, name: workspace.name, branch: workspace.branch ?? null, state: "error", items: [] });
      continue;
    }
    if (!reading.attention?.configured) continue;
    const items: NeedsYouItem[] = [
      ...reading.attention.questions.map((question) => ({ kind: "question" as const, id: question.id, title: question.question, since: question.askedAt ?? null })),
      ...(reading.attention.blockers ?? []).map((blocker) => ({ kind: "blocker" as const, id: blocker.id, title: blocker.title, since: blocker.since })),
    ];
    if (workspace.state === "permission") items.push(permissionItem(workspace));
    workspaces.push({
      workspaceId: workspace.id,
      name: workspace.name,
      branch: workspace.branch ?? null,
      state: "ok",
      work: workspace.state === "working" ? "continuing" : "stopped",
      items,
    });
  }
  return {
    at,
    count: workspaces.reduce((total, workspace) => total + workspace.items.length, 0),
    remote,
    workspaces,
    // A cut list is unknown, not complete: the view says some workspaces
    // weren't checked (#49 fix round 1).
    ...(truncated ? { truncated: true } : {}),
  };
}

// One pass over every workspace Orca lists, with no side effects: the worker's
// timer and the panel's request run the same code, so the view never depends on
// the timer's look (#49 fix round 1). A look without a focused workspace still
// reports; the panel's request does not need one.
export async function look(deps: LookDeps): Promise<Look> {
  const focused = deps.focused ? await deps.focused() : null;
  const listed = await deps.workspaces();
  const workspaces = Array.isArray(listed) ? listed : listed.workspaces;
  const truncated = !Array.isArray(listed) && Boolean(listed.truncated || listed.statusTruncated);
  const readings: NeedsReading[] = [];
  for (const workspace of workspaces) {
    // A workspace Orca runs elsewhere can't be read from this computer; the
    // report counts it so the view can say it is unsupported (#49).
    if (workspace.remote) {
      readings.push({ workspace, attention: null });
      continue;
    }
    let attention: WorkspaceAttention | null = null;
    let failed = false;
    try {
      attention = await deps.read(workspace.directory);
    } catch {
      failed = true;
    }
    readings.push({ workspace, attention, failed });
  }
  return { focused, readings, report: needsReport(readings, new Date().toISOString(), truncated) };
}

// #97 round 2: the same status item for the timer's look and for the panel
// request's look, so the panel can keep the status bar current even when the
// timer's own host calls are refused.
export function statusFor(result: Look, m: ProgressMessages = messages): StatusItem {
  const focusedReport = result.readings.find((reading) => reading.workspace.id === result.focused)?.attention ?? null;
  const own = result.report.workspaces.find((workspace) => workspace.workspaceId === result.focused);
  const others = result.report.workspaces.filter((workspace) => workspace.workspaceId !== result.focused);
  return statusItem(focusedReport, m, {
    permission: own?.items.filter((item) => item.kind === "permission").length ?? 0,
    elsewhere: others.reduce((total, workspace) => total + workspace.items.length, 0),
    readFailed: result.report.workspaces.filter((workspace) => workspace.state === "error").length,
    truncated: Boolean(result.report.truncated),
    // A permission wait is waiting, not stuck; a blocker or a failed read
    // elsewhere is what turns the badge red.
    danger: others.some((workspace) => workspace.state === "error" || workspace.items.some((item) => item.kind === "blocker")),
  });
}

export type AttentionDeps = {
  focused(): Promise<string | null>;
  workspaces(): Promise<WorkspaceList | AttentionWorkspace[]>;
  read(directory: string): Promise<WorkspaceAttention | null>;
  notify(notification: { title: string; body: string }): Promise<void>;
  status(item: StatusItem): Promise<void>;
  setting(key: string): Promise<unknown>;
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  // Where a refused host call is named once per (call, reason) (#97). The
  // worker passes Orca's log; a test can leave it out.
  log?(message: string): void;
};

const SEEN_KEY = "attention.seenQuestions";

// A question is one telling: its workspace, its id and when it was asked. Ids
// restart with each run, the timestamp does not (#150 review).
function questionKey(workspaceId: string, question: { id: string; askedAt?: string }): string {
  return `${workspaceId} ${question.id} ${question.askedAt ?? ""}`;
}

// #97: a host call the worker made outside a panel request was refused. The
// watcher already logged it; the poll catches this so it does not log the
// same message again.
export class RefusedHostCall extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusedHostCall";
  }
}

export function createAttentionWatcher(deps: AttentionDeps) {
  // "<workspace id> <question id> <asked at>" for every question already seen
  // open. Question ids restart with each run, so the id alone would make a new
  // run's Q1 pass for the Q1 that was answered a minute ago and never notify.
  let seen: Set<string> | null = null;
  // The last look's report, for the badge and for tests; the panel's view
  // builds its own report from a request (#49 fix round 1).
  let last: NeedsYouReport | null = null;
  // #97: one line per (call, reason), so a host that refuses the timer's calls
  // does not repeat the same line on every look.
  const refused = new Set<string>();
  const host = async <T>(call: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const key = `${call}\u0000${message}`;
      if (!refused.has(key)) {
        refused.add(key);
        deps.log?.(`attention: ${call} refused: ${message}`);
      }
      throw new RefusedHostCall(message);
    }
  };
  return {
    async tick() {
      if (!seen) {
        const stored = await host("storage.get", () => deps.storage.get(SEEN_KEY));
        seen = Array.isArray(stored) ? new Set(stored as string[]) : null;
      }
      const baseline = seen === null;
      const next = new Set<string>();
      const notifyOn = (await host("settings.get", () => deps.setting("notifications.questions"))) !== false;
      // The plugin is English only (#83, #91): the status bar and the
      // notifications use the one English catalog, never a stored language
      // preference an older build left in Orca's settings.
      const m = messages;
      // The same look the panel's request runs, without its side effects.
      const result = await look({
        focused: () => host("workspace.readContext", () => deps.focused()),
        workspaces: () => host("workspace.list", () => deps.workspaces()),
        read: deps.read,
      });
      const { focused, readings, report: found } = result;
      for (const { workspace, attention, failed } of readings) {
        // A read that failed (a lock, a half-written line) keeps what this
        // workspace had, so its questions don't notify again next look.
        if (failed) {
          for (const key of seen ?? []) if (key.startsWith(`${workspace.id} `)) next.add(key);
        }
        for (const question of attention?.questions ?? []) {
          const key = questionKey(workspace.id, question);
          next.add(key);
          // A key stored before the asked-at was part of it still means "seen":
          // the upgrade neither re-notifies an old question nor hides a new one.
          const legacy = `${workspace.id} ${question.id}`;
          if (!baseline && !seen!.has(key) && !seen!.has(legacy) && notifyOn) {
            await host("notifications.show", () => deps.notify({ title: m.questionForYouIn(workspace.name), body: `${question.id}: ${question.question}` })).catch(() => {});
          }
        }
      }
      // The report goes out first, so the panel and the badge agree.
      last = found;
      await host("statusBar.update", () => deps.status(statusFor(result, m))).catch(() => {});
      // Written only when it changed, not every look (#15).
      const changed = baseline || next.size !== seen!.size || [...next].some((key) => !seen!.has(key));
      seen = next;
      if (changed) await host("storage.set", () => deps.storage.set(SEEN_KEY, [...next])).catch(() => {});
      return last;
    },
    // The last completed look, or null before the first one (#49).
    report(): NeedsYouReport | null {
      return last;
    },
  };
}
