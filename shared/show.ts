import type { Dashboard } from "./dashboard.ts";
import { headlineText, shortTitle } from "./dashboard.ts";
import { formatAgo, formatClock, formatMinutes, formatWorkDone, minutesSince } from "./format.ts";
import type { QuestionState } from "./question-modes.ts";

const STATUS: Record<string, string> = { not_started: "Not started", working: "Working", blocked: "Blocked", done: "Done", skipped: "Skipped" };
const QUESTION_STATE: Record<QuestionState, string> = {
  stopped: "agent stopped until the answer",
  waiting: "waiting for the answer",
  building: "building with it",
};

// A recorded choice as one pasteable command argument: an option letter stands
// alone; the user's own words are double-quoted, with what a shell would read
// inside them escaped, so a hint like `question answer Q1 "say \"hi\""` works.
function pasteable(choice: string): string {
  if (/^[A-Z]$/.test(choice)) return choice;
  const escaped = choice.replace(/[\\"$`]/g, (character) => `\\${character}`).replace(/\s*\r?\n\s*/g, " ");
  return `"${escaped}"`;
}

// The dashboard as plain text, so an agent can check what the user sees.
export function dashboardText(dashboard: Dashboard, nowMs: number): string {
  if (!dashboard.run && !dashboard.tickets.length) return 'No run yet. Start one with: orca-progress start "<title>"';
  const lines: string[] = [];
  const when = (iso: string) => `${formatClock(iso)} (${formatAgo(iso, nowMs)})`;
  lines.push(dashboard.run?.title ?? "Progress");
  if (dashboard.run?.subtitle) lines.push(dashboard.run.subtitle);
  lines.push(headlineText(dashboard));
  if (dashboard.run?.finished) {
    lines.push(`Finished ${when(dashboard.run.finished.at)}: ${dashboard.run.finished.outcome}`);
    lines.push(`This run is closed. Start new work with: orca-progress start "<title>"`);
  }
  if (dashboard.ticker) lines.push(`Now: ${dashboard.ticker.text}`);
  if (dashboard.updatedAt) lines.push(`Last updated ${when(dashboard.updatedAt)}`);
  if (dashboard.stale && dashboard.updatedAt) lines.push(`POSSIBLY STALE: no update for ${formatMinutes(minutesSince(dashboard.updatedAt, nowMs))}.`);
  if (dashboard.progress.totalMin) {
    lines.push(
      `${dashboard.progress.percent}% of estimated work done, ${dashboard.progress.tookMin !== undefined ? "took " : ""}${formatWorkDone(dashboard.progress.doneMin, dashboard.progress.totalMin, dashboard.progress.tookMin)}`,
    );
  }
  if (dashboard.issues.length) {
    lines.push("", `Skipped lines: ${dashboard.issues.map((issue) => `line ${issue.line} (${issue.reason})`).join(", ")}`);
  }
  if (dashboard.reporting.length) {
    // Uncertainty about the reporting, not a blocker: say when Progress last
    // heard about the ticket instead of claiming the work is stuck (#48).
    lines.push("", "No recent Progress update");
    for (const gap of dashboard.reporting) {
      lines.push(`  ${gap.title}: no Progress update for ${formatMinutes(minutesSince(gap.since, nowMs))} (its estimate is ${formatMinutes(gap.estimateMin)}), since ${when(gap.since)}`);
    }
  }
  if (dashboard.stuck.length) {
    lines.push("", "Stuck");
    for (const item of dashboard.stuck) {
      const detail = item.kind === "blocked" ? `blocked${item.note ? `: ${item.note}` : ""}` : `${item.id}: ${item.reason}`;
      lines.push(`  ${item.title} (${detail}), since ${when(item.since)}`);
    }
  }
  lines.push("", `${dashboard.run?.itemLabel ?? "Ticket"}s`);
  for (const ticket of dashboard.tickets) {
    const stage = ticket.status === "working" && ticket.stage ? `, ${ticket.stage} stage` : "";
    const status = ticket.waitingFor ? `Waiting for ${ticket.waitingFor.id}` : STATUS[ticket.status];
    lines.push(`  ${ticket.id}  ${status}${stage}  ${formatMinutes(ticket.estimateMin)}  ${ticket.title}`);
    if (ticket.source) lines.push(`      Source: ${ticket.source.path ?? ticket.source.url}${ticket.source.label ? ` (${ticket.source.label})` : ""}`);
  }
  if (dashboard.questions.open.length) {
    lines.push("", "Questions waiting");
    for (const question of dashboard.questions.open) {
      lines.push(
        `  ${question.id} ${question.ticketId ? `[${question.ticketId}] ` : ""}(${question.title}): ${question.question} You recommended ${question.recommended}, ${QUESTION_STATE[question.state]}${question.big ? `. Big: ${question.big}` : ""}`,
      );
      for (const option of question.options) lines.push(`      ${option.letter}) ${option.label}${option.consequence ? `: ${option.consequence}` : ""}`);
    }
  }
  if (dashboard.questions.answered.length) {
    lines.push("", "Answered");
    for (const question of dashboard.questions.answered) {
      const answer = question.answer!;
      // The user can answer in the panel (#47); the agent confirms it with its
      // own command, so it has to know which answers are still unconfirmed.
      const confirm = answer.source === "panel" && !answer.acknowledgedAt ? ` (recorded in the panel; confirm it with: question answer ${question.id} ${pasteable(answer.choice)})` : "";
      lines.push(`  ${question.id} (${question.title}): ${answer.choice}${answer.changedCourse ? " (changed course)" : ""}${confirm}`);
    }
  }
  if (dashboard.deliverables.length) {
    lines.push("", "Latest deliverables");
    for (const deliverable of dashboard.deliverables.slice(0, 5)) {
      const ticket = deliverable.ticketId ? `, ${deliverable.ticketLabel ?? shortTitle(deliverable.ticketId)}` : "";
      lines.push(`  ${deliverable.id}  ${deliverable.title}: ${deliverable.url ?? deliverable.path}${ticket}`);
    }
  }
  if (dashboard.activity.length) {
    lines.push("", "Activity");
    for (const entry of dashboard.activity.slice(0, 5))
      lines.push(`  ${entry.id}  ${entry.ticketId ? `[${entry.ticketId}] ` : ""}${entry.text} (${formatAgo(entry.at, nowMs)})`);
  }
  return lines.join("\n");
}
