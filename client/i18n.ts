import type { Dashboard, HeadlinePart } from "../shared/dashboard";
import type { TimelineLabel } from "../shared/ticket-story";
import type { ProgressMessages } from "./messages";
import { messages } from "./locales/en";
import { ITEM_LABEL, taskLabel } from "../shared/task.ts";

export type { ProgressMessages } from "./messages";
export { messages };

// Orca (#91): the panel, the status bar and the notifications are English only.
// There is one catalog and no language selection, so nothing here takes a
// locale: the dates below are formatted as English and no other language is
// reachable.
const LOCALE = "en";

export function formatClientMinutes(totalMin: number): string {
  const whole = Math.max(0, Math.floor(totalMin));
  if (whole < 1) return messages.lessThanMinute;
  const hours = Math.floor(whole / 60);
  const minutes = whole % 60;
  return !hours ? messages.minutes(minutes) : minutes ? messages.hoursMinutes(hours, minutes) : messages.hours(hours);
}

// A ticket's size in points, as the panel says it (#230).
export function formatClientPoints(points: number): string {
  return messages.pointsCount(points);
}

// The run's time, read aloud: how long it took once every ticket is done; else the time
// worked so far, and the forecast's left time once one exists (#85, #230, #231). The left
// time is work time, not wall-clock.
export function formatClientWorkDone(workedMin: number, tookMin?: number, leftMin?: number | null): string {
  if (tookMin !== undefined) return messages.tookTime(formatClientMinutes(tookMin));
  const worked = messages.workedTime(workedMin < 1 ? messages.zeroMinutes : formatClientMinutes(workedMin));
  return leftMin === undefined || leftMin === null ? worked : `${worked}, ${messages.leftAbout(formatClientMinutes(leftMin))}`;
}

export function formatClientClock(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatClientTimeOfDay(iso: string, nowMs: number): string {
  const date = new Date(iso);
  const now = new Date(nowMs);
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return sameDay ? new Intl.DateTimeFormat(LOCALE, { hour: "numeric", minute: "2-digit" }).format(date) : formatClientClock(iso);
}

export function formatClientAgo(iso: string, nowMs: number): string {
  const minutes = (nowMs - Date.parse(iso)) / 60_000;
  return minutes < 1 ? messages.justNow : messages.ago(formatClientMinutes(minutes));
}

export function clientHeadline(dashboard: Dashboard): HeadlinePart[] {
  const counted = dashboard.tickets.filter((ticket) => ticket.status !== "skipped");
  const done = counted.filter((ticket) => ticket.status === "done").length;
  const parts: HeadlinePart[] = [{ text: messages.headlineDone(done, counted.length, ITEM_LABEL), tone: "normal" }];
  // #55: the open-question count is the questions section's badge, not a second
  // number in the run head. Stuck items have no section count, so they stay.
  if (dashboard.stuck.length) parts.push({ text: messages.stuckCount(dashboard.stuck.length), tone: "danger" });
  return parts;
}

export function timelineLabel(m: ProgressMessages, label: TimelineLabel): string {
  switch (label.kind) {
    case "added":
      return m.added;
    case "reset":
      return m.resetStatus;
    case "stage":
      return m.stageLabel(label.stage);
    case "status":
      return m.status[label.status];
    case "waiting":
      return m.waitingForTicket(taskLabel(label.id));
  }
}
