// What stands in for Paseo's composer pills outside the panel: a status bar
// item for the focused workspace, and a desktop notification for each new
// question in any workspace on this computer. Counts and words are upstream's.
// #49 adds one aggregate over every local workspace: the Needs you view in the
// panel reads the same look, so nothing is scanned twice.
import { messagesFor, type ProgressMessages } from "../client/i18n.ts";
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

export type StatusItem = { visible: boolean; text?: string; tone?: "neutral" | "warning" | "danger"; tooltip?: string };

// What the badge counts beyond the focused workspace's own report (#49).
export type StatusMore = {
  // Permission waits in the focused workspace, which its report doesn't count.
  permission?: number;
  // Items waiting in other workspaces on this computer.
  elsewhere?: number;
  // Workspaces whose read failed, so the badge does not look resolved.
  readFailed?: number;
  // A blocker or a failed read in another workspace.
  danger?: boolean;
};

export function statusItem(report: WorkspaceAttention | null, m: ProgressMessages = messagesFor("en"), more: StatusMore = {}): StatusItem {
  const questions = report?.questions.length ?? 0;
  const stuck = report?.stuck ?? 0;
  const permission = more.permission ?? 0;
  const elsewhere = more.elsewhere ?? 0;
  const readFailed = more.readFailed ?? 0;
  const waiting = Boolean(questions || stuck || permission || elsewhere || readFailed);
  if (!report?.configured && !waiting) return { visible: false };
  if (!waiting && report?.run === "closed") return { visible: false };
  const parts = ["Progress"];
  if (questions) parts.push(m.questionCount(questions));
  if (stuck) parts.push(m.stuckCount(stuck));
  if (permission) parts.push(m.permissionCount(permission));
  if (elsewhere) parts.push(m.elsewhereCount(elsewhere));
  if (readFailed) parts.push(m.readFailedCount(readFailed));
  return {
    visible: true,
    text: parts.join(" · "),
    tone: stuck || readFailed || more.danger ? "danger" : questions || permission || elsewhere ? "warning" : "neutral",
    tooltip: waiting ? m.needsYou : m.openProgress,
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
export function needsReport(readings: NeedsReading[], at: string): NeedsYouReport {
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
  return { at, count: workspaces.reduce((total, workspace) => total + workspace.items.length, 0), remote, workspaces };
}

export type AttentionDeps = {
  focused(): Promise<string | null>;
  workspaces(): Promise<AttentionWorkspace[]>;
  read(directory: string): Promise<WorkspaceAttention | null>;
  notify(notification: { title: string; body: string }): Promise<void>;
  status(item: StatusItem): Promise<void>;
  setting(key: string): Promise<unknown>;
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
};

const SEEN_KEY = "attention.seenQuestions";

export function createAttentionWatcher(deps: AttentionDeps) {
  // "<workspace id> <question id>" for every question already seen open.
  let seen: Set<string> | null = null;
  // The last look's report, for the panel's Needs you view (#49).
  let last: NeedsYouReport | null = null;
  return {
    async tick() {
      if (!seen) {
        const stored = await deps.storage.get(SEEN_KEY);
        seen = Array.isArray(stored) ? new Set(stored as string[]) : null;
      }
      const baseline = seen === null;
      const next = new Set<string>();
      const notifyOn = (await deps.setting("notifications.questions")) !== false;
      // The plugin is English only (#83), so the status bar and notifications
      // never follow Display → Language, even with an old stored preference.
      const m = messagesFor("en");
      const focused = await deps.focused();
      const readings: NeedsReading[] = [];
      let focusedReport: WorkspaceAttention | null = null;
      for (const workspace of await deps.workspaces()) {
        // A workspace Orca runs elsewhere can't be read from this computer;
        // the report counts it so the view can say it is unsupported (#49).
        if (workspace.remote) {
          readings.push({ workspace, attention: null });
          continue;
        }
        let report: WorkspaceAttention | null = null;
        let failed = false;
        try {
          report = await deps.read(workspace.directory);
        } catch {
          failed = true;
        }
        // A read that failed (a lock, a half-written line) keeps what this
        // workspace had, so its questions don't notify again next look.
        if (failed) {
          for (const key of seen ?? []) if (key.startsWith(`${workspace.id} `)) next.add(key);
        }
        if (workspace.id === focused) focusedReport = report;
        for (const question of report?.questions ?? []) {
          const key = `${workspace.id} ${question.id}`;
          next.add(key);
          if (!baseline && !seen!.has(key) && notifyOn) {
            await deps.notify({ title: m.questionForYouIn(workspace.name), body: `${question.id}: ${question.question}` }).catch(() => {});
          }
        }
        readings.push({ workspace, attention: report, failed });
      }
      // The report goes out first, so the panel and the badge agree.
      last = needsReport(readings, new Date().toISOString());
      const own = last.workspaces.find((workspace) => workspace.workspaceId === focused);
      const others = last.workspaces.filter((workspace) => workspace.workspaceId !== focused);
      await deps
        .status(
          statusItem(focusedReport, m, {
            permission: own?.items.filter((item) => item.kind === "permission").length ?? 0,
            elsewhere: others.reduce((total, workspace) => total + workspace.items.length, 0),
            readFailed: last.workspaces.filter((workspace) => workspace.state === "error").length,
            // A permission wait is waiting, not stuck; a blocker or a failed
            // read elsewhere is what turns the badge red.
            danger: others.some((workspace) => workspace.state === "error" || workspace.items.some((item) => item.kind === "blocker")),
          }),
        )
        .catch(() => {});
      // Written only when it changed, not every look (#15).
      const changed = baseline || next.size !== seen!.size || [...next].some((key) => !seen!.has(key));
      seen = next;
      if (changed) await deps.storage.set(SEEN_KEY, [...next]).catch(() => {});
      return last;
    },
    // The last completed look, or null before the first one (#49).
    report(): NeedsYouReport | null {
      return last;
    },
  };
}
