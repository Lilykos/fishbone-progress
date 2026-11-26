import type { Dashboard, HeadlinePart, TicketTime } from "../shared/dashboard";
import type { LanguagePreference } from "../shared/settings";
import type { TimelineLabel } from "../shared/ticket-story";
import type { ProgressMessages } from "./messages";
import { messages as en } from "./locales/en";
import { messages as zhCN } from "./locales/zh-CN";

export type { ProgressMessages } from "./messages";
export type ProgressLocale = "en" | "zh-CN";

export function systemLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return "en";
  }
}

export function resolveLocale(preference: LanguagePreference, system = systemLocale()): ProgressLocale {
  if (preference !== "system") return preference;
  const [language, ...rest] = system.replaceAll("_", "-").toLowerCase().split("-");
  // Extensions like "-u-nu-hanidec" say nothing about the script.
  const singleton = rest.findIndex((part) => part.length === 1);
  const subtags = singleton === -1 ? rest : rest.slice(0, singleton);
  if (language !== "zh") return "en";
  // A script tag beats the region: zh-Hans-HK is Simplified.
  if (subtags.includes("hans")) return "zh-CN";
  if (subtags.includes("hant")) return "en";
  return subtags.length === 0 || subtags.some((part) => ["cn", "sg"].includes(part)) ? "zh-CN" : "en";
}

export function messagesFor(locale: ProgressLocale): ProgressMessages {
  return locale === "zh-CN" ? zhCN : en;
}

export function formatClientMinutes(locale: ProgressLocale, totalMin: number): string {
  const m = messagesFor(locale);
  const whole = Math.max(0, Math.floor(totalMin));
  if (whole < 1) return m.lessThanMinute;
  const hours = Math.floor(whole / 60);
  const minutes = whole % 60;
  return !hours ? m.minutes(minutes) : minutes ? m.hoursMinutes(hours, minutes) : m.hours(hours);
}

// The run's estimate bar, or, once every ticket is done, how long it took beside
// the estimates it is measured against (#85).
export function formatClientWorkDone(locale: ProgressLocale, doneMin: number, totalMin: number, tookMin?: number): string {
  const m = messagesFor(locale);
  if (tookMin !== undefined) return m.tookEstimate(formatClientMinutes(locale, tookMin), formatClientMinutes(locale, totalMin));
  return m.workDone(doneMin < 1 ? m.zeroMinutes : formatClientMinutes(locale, doneMin), formatClientMinutes(locale, totalMin));
}

// A ticket's real time beside its estimate (#85): "35m of est 2h" while it is
// worked, "took 35m, estimated 2h" once done; a pause adds its elapsed time.
// Without a usable estimate the real time stands alone, never "est 0m".
export function formatClientTicketTime(locale: ProgressLocale, time: TicketTime, estimateMin: number, done: boolean): string {
  const m = messagesFor(locale);
  const actual = time.activeMin < 1 ? m.zeroMinutes : formatClientMinutes(locale, time.activeMin);
  const estimate = estimateMin > 0 ? formatClientMinutes(locale, estimateMin) : "";
  const line = !estimate ? (done ? m.tookOnly(actual) : m.actualOnly(actual)) : done ? m.tookEstimate(actual, estimate) : m.actualOfEstimate(actual, estimate);
  return time.elapsedMin - time.activeMin >= 1 ? `${line} (${m.elapsedAside(formatClientMinutes(locale, time.elapsedMin))})` : line;
}

export function formatClientClock(locale: ProgressLocale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatClientTimeOfDay(locale: ProgressLocale, iso: string, nowMs: number): string {
  const date = new Date(iso);
  const now = new Date(nowMs);
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return sameDay ? new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date) : formatClientClock(locale, iso);
}

export function formatClientAgo(locale: ProgressLocale, iso: string, nowMs: number): string {
  const m = messagesFor(locale);
  const minutes = (nowMs - Date.parse(iso)) / 60_000;
  return minutes < 1 ? m.justNow : m.ago(formatClientMinutes(locale, minutes));
}

export function clientHeadline(locale: ProgressLocale, dashboard: Dashboard): HeadlinePart[] {
  const m = messagesFor(locale);
  const counted = dashboard.tickets.filter((ticket) => ticket.status !== "skipped");
  const done = counted.filter((ticket) => ticket.status === "done").length;
  const parts: HeadlinePart[] = [{ text: m.headlineDone(done, counted.length, dashboard.run?.itemLabel ?? "Ticket"), tone: "normal" }];
  // #55: the open-question count is the questions section's badge, not a second
  // number in the run head. Stuck items have no section count, so they stay.
  if (dashboard.stuck.length) parts.push({ text: m.stuckCount(dashboard.stuck.length), tone: "danger" });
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
      return m.waitingForTicket(label.id);
  }
}
