// What stands in for Paseo's composer pills outside the panel: a status bar
// item for the focused workspace, and a desktop notification for each new
// question in any workspace on this computer. Counts and words are upstream's.
import { messagesFor, resolveLocale, type ProgressMessages } from "../client/i18n.ts";
import type { RunState } from "../shared/rpc.ts";

export type WorkspaceAttention = {
  configured: boolean;
  run: RunState;
  stuck: number;
  questions: { id: string; question: string }[];
};

export type StatusItem = { visible: boolean; text?: string; tone?: "neutral" | "warning" | "danger"; tooltip?: string };

export function statusItem(report: WorkspaceAttention | null, m: ProgressMessages = messagesFor("en")): StatusItem {
  if (!report?.configured) return { visible: false };
  const questions = report.questions.length;
  if (!questions && !report.stuck && report.run === "closed") return { visible: false };
  const parts = ["Progress"];
  if (questions) parts.push(m.questionCount(questions));
  if (report.stuck) parts.push(m.stuckCount(report.stuck));
  const needsYou = Boolean(questions || report.stuck);
  return {
    visible: true,
    text: parts.join(" · "),
    tone: report.stuck ? "danger" : questions ? "warning" : "neutral",
    tooltip: needsYou ? m.needsYou : m.openProgress,
  };
}

export type AttentionDeps = {
  focused(): Promise<string | null>;
  workspaces(): Promise<{ id: string; name: string; directory: string }[]>;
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
  return {
    async tick() {
      if (!seen) {
        const stored = await deps.storage.get(SEEN_KEY);
        seen = Array.isArray(stored) ? new Set(stored as string[]) : null;
      }
      const baseline = seen === null;
      const next = new Set<string>();
      const notifyOn = (await deps.setting("notifications.questions")) !== false;
      // Display → Language, as the panel reads it (#16).
      const language = await deps.setting("display.language").catch(() => undefined);
      const m = messagesFor(resolveLocale(language === "en" || language === "zh-CN" ? language : "system"));
      const focused = await deps.focused();
      let focusedReport: WorkspaceAttention | null = null;
      for (const workspace of await deps.workspaces()) {
        const report = await deps.read(workspace.directory).catch(() => undefined);
        // A read that failed (a lock, a half-written line) keeps what this
        // workspace had, so its questions don't notify again next look.
        if (report === undefined) {
          for (const key of seen ?? []) if (key.startsWith(`${workspace.id} `)) next.add(key);
          continue;
        }
        if (workspace.id === focused) focusedReport = report;
        for (const question of report?.questions ?? []) {
          const key = `${workspace.id} ${question.id}`;
          next.add(key);
          if (!baseline && !seen!.has(key) && notifyOn) {
            await deps.notify({ title: m.questionForYouIn(workspace.name), body: `${question.id}: ${question.question}` }).catch(() => {});
          }
        }
      }
      // A focused workspace Orca doesn't list here (remote) shows nothing.
      await deps.status(statusItem(focusedReport, m)).catch(() => {});
      // Written only when it changed, not every look (#15).
      const changed = baseline || next.size !== seen!.size || [...next].some((key) => !seen!.has(key));
      seen = next;
      if (changed) await deps.storage.set(SEEN_KEY, [...next]).catch(() => {});
    },
  };
}
