import type { Dashboard, Deliverable, DeliverableReview, Question, Ticket } from "./dashboard.ts";
import { MAX_REVIEW_COMMENT_CHARS } from "./events.ts";
import { oneLine } from "./format.ts";
import { headlineText, isSettled, suggestedEstimate, ticketTime } from "./dashboard.ts";
import { ITEM_LABEL, stripSelfNumber, taskLabel, taskTitle } from "./task.ts";
import { formatActual, formatAgo, formatClock, formatMinutes, formatTicketTime, formatWorkDone, minutesSince } from "./format.ts";
import type { QuestionState } from "./question-modes.ts";

// A handoff recap is small on purpose: the next agent reads it as one prompt,
// so each section names how much it left out instead of repeating a long log.
const RECAP_MAX_TICKETS = 8;
const RECAP_MAX_QUESTIONS = 3;
const RECAP_MAX_ANSWERS = 3;
const RECAP_MAX_BLOCKERS = 4;
const RECAP_MAX_DELIVERABLES = 5;
const RECAP_MAX_REPORTING = 3;
const RECAP_NOTE_CHARS = 100;
// Free text is clipped so one unusual title or question cannot blow the
// "small enough to paste" budget (#52 review round 1).
const RECAP_TITLE_CHARS = 72;
const RECAP_SETTLED_NAMES = 8;
const RECAP_SETTLED_TITLE_CHARS = 60;
const RECAP_SUBTITLE_CHARS = 100;
const RECAP_QUESTION_CHARS = 200;
const RECAP_OPTION_CHARS = 60;
const RECAP_CONSEQUENCE_CHARS = 80;
const RECAP_BIG_CHARS = 160;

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

// Where a recorded deliverable's file is now, as the worker checked it for an
// archived run (#50). Structurally `RunFileState`, kept local so this file
// needs nothing from the RPC layer.
export interface RecapFileState {
  id: string;
  state: "present" | "missing" | "outside" | "url";
}

export interface RecapOptions {
  dashboard: Dashboard;
  nowMs: number;
  // The workspace the run was recorded in, as the user sees it.
  workspace: string;
  // True for a run opened from run history: it is read-only and no longer updated.
  historical?: boolean;
  // What the run browser found at each deliverable's path, when it checked.
  files?: readonly RecapFileState[];
  // The command that prints this recap, so its hints can be pasted as they are.
  command?: string;
}

function clipped(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

// The option a letter or the user's own words name, when it is one of the options.
function choiceLabel(question: Question, choice: string): string {
  const option = question.options.find((entry) => entry.letter === choice);
  return option ? `${choice} (${option.label})` : choice;
}

// Lowercase, because a recap line reads as a sentence ("T01 done").
const RECAP_STATUS: Record<string, string> = { not_started: "not started", working: "working", blocked: "blocked", done: "done", skipped: "skipped" };

function ticketStatusLine(ticket: Ticket): string {
  if (ticket.waitingFor) return `waiting for ${ticket.waitingFor.id}`;
  if (ticket.status === "working" && ticket.stage) return `working, ${ticket.stage} stage`;
  return RECAP_STATUS[ticket.status] ?? ticket.status;
}

// What a ticket took is measured active time, so a handoff reads the real cost
// beside the estimate instead of repeating the estimate as if it were a
// measurement (#85).
function ticketRecapLine(ticket: Ticket, nowMs: number): string {
  const time = ticketTime(ticket, nowMs);
  const took = ticket.status === "done" ? formatActual(time.activeMin, ticket.estimateMin, true) : `estimate ${formatMinutes(ticket.estimateMin)}`;
  const parts = [`- ${ticket.id} ${ticketStatusLine(ticket)} (${took})`, clipped(stripSelfNumber(ticket.title), RECAP_TITLE_CHARS)];
  if (ticket.source) parts.push(`source: ${ticket.source.path ?? ticket.source.url}${ticket.source.label ? ` (${ticket.source.label})` : ""}`);
  if (ticket.note) parts.push(`last note: ${clipped(ticket.note, RECAP_NOTE_CHARS)}`);
  return parts.join(" — ");
}

// #47: an answer is saved in the panel, then typed into the asking agent's
// terminal, which Orca accepts without promising the agent read it, or the
// typing fails; the agent's own command acknowledges it. A handoff has to say
// which of those happened, not just that an answer exists.
function answerStateLine(answer: NonNullable<Question["answer"]>): string {
  if (answer.acknowledgedAt) return "acknowledged by the agent";
  if (answer.delivery?.state === "failed")
    return `delivery to the agent's terminal failed${answer.delivery.reason ? `: ${clipped(answer.delivery.reason, RECAP_NOTE_CHARS)}` : ""}, so the agent may not have it`;
  if (answer.delivery?.state === "accepted") return "typed into the agent's terminal (accepted by Orca, not necessarily read)";
  if (answer.source === "panel") return "saved in the panel, not yet typed into the agent's terminal";
  return "recorded by the agent";
}

function deliverableStateLine(state: string): string {
  if (state === "missing") return "no file at that path any more";
  if (state === "outside") return "that path now leads outside the workspace";
  return "";
}

// The owner's review (#53) as one phrase: what they decided, and what they asked
// to change. A review comment gets its own, larger clip (the comment's own limit)
// rather than a note's: it is the only instruction the owner ever sends, so a
// clipped one would send the agent to fix the wrong thing (fix round 1, F1).
function reviewSummary(review: DeliverableReview): string {
  const what = review.state === "changes_requested" ? "changes requested" : "reviewed";
  const who = review.by ? ` by ${review.by}` : "";
  return review.comment ? `${what}${who}: ${printedComment(review.comment)}` : `${what}${who}`;
}

// A comment as the agent reads it: one line, no terminal keys, and within the
// comment's own limit. Cleaned again here because a hand-written or older log
// line may hold raw text (F6, fix round 2).
function printedComment(comment: string): string {
  return clipped(oneLine(comment), MAX_REVIEW_COMMENT_CHARS);
}

// Every deliverable the owner asked to change, in full and regardless of the
// deliverable list's cap: one hidden past the newest five would otherwise never
// reach the agent (#53 fix round 1, F1).
function changesRequested(dashboard: Dashboard): Deliverable[] {
  return dashboard.deliverables.filter((deliverable) => deliverable.review?.state === "changes_requested");
}

function changesRequestedRecapLines(dashboard: Dashboard): string[] {
  const waiting = changesRequested(dashboard);
  if (!waiting.length) return [];
  const lines = ["", `Changes requested (${waiting.length})`];
  for (const deliverable of waiting) lines.push(`- ${deliverable.id} ${clipped(deliverable.title, RECAP_TITLE_CHARS)}: ${printedComment(deliverable.review!.comment ?? "")}`);
  return lines;
}

function deliverableRecapLine(deliverable: Deliverable, files: readonly RecapFileState[]): string {
  const ticket = deliverable.ticketId ? ` (${deliverable.ticketId})` : "";
  const parts = [`- ${deliverable.id} ${clipped(deliverable.title, RECAP_TITLE_CHARS)}: ${deliverable.url ?? deliverable.path}${ticket}`];
  const state = deliverableStateLine(files.find((entry) => entry.id === deliverable.id)?.state ?? "present");
  if (state) parts.push(state);
  // Ready to review is the default, so only a recorded review is worth a word.
  if (deliverable.review) parts.push(reviewSummary(deliverable.review));
  return parts.join(" — ");
}

function moreLine(shown: number, total: number, noun: string): string | null {
  return total > shown ? `(+${total - shown} more ${noun} not shown; open the dashboard for the rest.)` : null;
}

// The handoff recap (#52): what another agent needs to continue this run, in
// plain Markdown, built only from the same derived dashboard the panel and
// `show` use. No file contents, no environment, no model call, no side effects.
export function recapText(options: RecapOptions): string {
  const { dashboard, nowMs, workspace, historical = false } = options;
  // `files` present means the run browser checked each deliverable's path.
  const files = options.files;
  const command = options.command ?? "orca-progress";
  const lines: string[] = [];
  const run = dashboard.run;
  if (!run) {
    lines.push("# Handoff recap", `Workspace: ${workspace}`, "", `No run recorded in this workspace yet. Start one with: ${command} start "<title>"`);
    return lines.join("\n");
  }
  const label = ITEM_LABEL;
  const settled = dashboard.tickets.filter((ticket) => ticket.status === "done" || ticket.status === "skipped").length;
  lines.push(
    `# Handoff recap: ${run.title}`,
    `Workspace: ${workspace}`,
    `Run: ${run.title} (${label}s)${run.subtitle ? ` — ${clipped(run.subtitle, RECAP_SUBTITLE_CHARS)}` : ""} — started ${formatClock(run.startedAt)} (${formatAgo(run.startedAt, nowMs)})`,
  );
  if (run.finished) {
    lines.push(`Status: finished ${formatClock(run.finished.at)} — ${run.finished.outcome}`);
  } else {
    const working = dashboard.tickets.some((ticket) => ticket.status === "working");
    const progress = dashboard.progress.totalMin ? `, ${dashboard.progress.percent}% of estimated work` : "";
    lines.push(`Status: ${working ? "Working" : "Open"}, ${settled} of ${dashboard.tickets.length} ${label.toLowerCase()}${dashboard.tickets.length === 1 ? "" : "s"} done or skipped${progress}`);
  }
  if (historical) lines.push("Archived run: this is a recorded run from the worktree's history, so it is read-only and nothing updates it.");
  lines.push(
    "",
    `Everything below comes from the progress log only: no file contents, no environment, no AI. An estimate is the agent's own guess; active time is what Progress saw, so it leaves out long silences.`,
    `Recap taken ${formatClock(new Date(nowMs).toISOString())}.`,
  );
  if (dashboard.deliverables.length && !files) lines.push("File presence not checked: the deliverable paths are as the progress log recorded them.");
  if (dashboard.stale && dashboard.updatedAt && !run.finished) lines.push(`Possibly stalled: no Progress update for ${formatMinutes(minutesSince(dashboard.updatedAt, nowMs))}.`);
  if (dashboard.ticker) lines.push(`Now: ${dashboard.ticker.text}`);
  if (dashboard.reporting.length) {
    const gaps = dashboard.reporting.slice(0, RECAP_MAX_REPORTING).map((gap) => `${gap.ticketId} (estimate ${formatMinutes(gap.estimateMin)}, last update ${formatAgo(gap.since, nowMs)})`);
    lines.push(`No recent Progress update: ${gaps.join("; ")}`);
  }

  if (dashboard.tickets.length) {
    lines.push("", `${label}s (${dashboard.tickets.length})`);
    if (dashboard.tickets.length <= RECAP_MAX_TICKETS) {
      lines.push(...dashboard.tickets.map((ticket) => ticketRecapLine(ticket, nowMs)));
    } else {
      // A long run: the work still ahead is what a handoff needs, so the
      // settled tickets become one line of ids instead of eating the budget.
      const remaining = dashboard.tickets.filter((ticket) => !isSettled(ticket));
      const finished = dashboard.tickets.filter(isSettled);
      if (remaining.length) {
        lines.push(`Remaining (${remaining.length})`, ...remaining.slice(0, RECAP_MAX_TICKETS).map((ticket) => ticketRecapLine(ticket, nowMs)));
        const more = moreLine(RECAP_MAX_TICKETS, remaining.length, `${label.toLowerCase()}s`);
        if (more) lines.push(more);
      } else {
        lines.push(`Every ${label.toLowerCase()} is done or skipped.`, ...finished.slice(0, 3).map((ticket) => ticketRecapLine(ticket, nowMs)));
      }
      if (finished.length) {
        // Completed work keeps its titles, so a handoff can tell whether
        // something was already done; only the tail is ids.
        const named = finished.slice(0, RECAP_SETTLED_NAMES).map((ticket) => `${ticket.id} ${clipped(stripSelfNumber(ticket.title), RECAP_SETTLED_TITLE_CHARS)}`);
        const rest = finished.slice(RECAP_SETTLED_NAMES).map((ticket) => ticket.id);
        lines.push(`Done or skipped (${finished.length}): ${[...named, rest.join(", ")].filter(Boolean).join("; ")}.`);
      }
    }
  }

  if (dashboard.questions.open.length) {
    lines.push("", `Open questions (${dashboard.questions.open.length})`);
    for (const question of dashboard.questions.open.slice(0, RECAP_MAX_QUESTIONS)) {
      const ticket = question.ticketId ? ` [${question.ticketId}]` : "";
      const recommended = question.options.find((option) => option.letter === question.recommended);
      const big = question.big ? `. Big: ${clipped(question.big, RECAP_BIG_CHARS)}` : "";
      // "Recommended", not "You recommend": the reader is the receiving agent.
      lines.push(
        `- ${question.id} (${clipped(question.title, RECAP_TITLE_CHARS)})${ticket}: ${clipped(question.question, RECAP_QUESTION_CHARS)} Recommended: ${question.recommended}${recommended ? ` (${clipped(recommended.label, RECAP_OPTION_CHARS)})` : ""}, ${QUESTION_STATE[question.state]}${big}`,
      );
      for (const option of question.options) lines.push(`  ${option.letter}) ${clipped(option.label, RECAP_OPTION_CHARS)}${option.consequence ? `: ${clipped(option.consequence, RECAP_CONSEQUENCE_CHARS)}` : ""}`);
    }
    const more = moreLine(RECAP_MAX_QUESTIONS, dashboard.questions.open.length, "open questions");
    if (more) lines.push(more);
  }

  if (dashboard.questions.answered.length) {
    lines.push("", `Answers recorded (${dashboard.questions.answered.length})`);
    for (const question of dashboard.questions.answered.slice(0, RECAP_MAX_ANSWERS)) {
      const answer = question.answer!;
      const parts = [`- ${question.id} (${clipped(question.title, RECAP_TITLE_CHARS)}): ${choiceLabel(question, answer.choice)}`];
      if (answer.words) parts.push(`words: "${clipped(answer.words, RECAP_NOTE_CHARS)}"`);
      if (answer.changedCourse) parts.push("changed course");
      parts.push(answerStateLine(answer));
      lines.push(parts.join(" — "));
    }
    const more = moreLine(RECAP_MAX_ANSWERS, dashboard.questions.answered.length, "answers");
    if (more) lines.push(more);
  }

  if (dashboard.stuck.length) {
    lines.push("", `Blockers (${dashboard.stuck.length})`);
    for (const item of dashboard.stuck.slice(0, RECAP_MAX_BLOCKERS)) {
      if (item.kind === "blocked") lines.push(`- ${clipped(item.title, RECAP_TITLE_CHARS)} — blocked${item.note ? `: ${clipped(item.note, RECAP_NOTE_CHARS)}` : ""} (since ${formatClock(item.since)})`);
      else lines.push(`- ${item.id} ${clipped(item.reason, RECAP_NOTE_CHARS)}${item.ticketId ? ` (${item.ticketId})` : ""} (since ${formatClock(item.since)})`);
    }
    const more = moreLine(RECAP_MAX_BLOCKERS, dashboard.stuck.length, "blockers");
    if (more) lines.push(more);
  }

  if (dashboard.deliverables.length) {
    lines.push("", `Deliverables (${dashboard.deliverables.length})`);
    for (const deliverable of dashboard.deliverables.slice(0, RECAP_MAX_DELIVERABLES)) lines.push(deliverableRecapLine(deliverable, files ?? []));
    const more = moreLine(RECAP_MAX_DELIVERABLES, dashboard.deliverables.length, "deliverables");
    if (more) lines.push(more);
  }

  lines.push(...changesRequestedRecapLines(dashboard));

  lines.push("", "What to do next");
  const next: string[] = [];
  if (run.finished) {
    next.push(`- The run is finished. Start new work with: ${command} start "<title>".`);
  } else {
    if (dashboard.questions.open.length) next.push(`- Ask the owner to answer ${dashboard.questions.open.map((question) => question.id).join(", ")}: the questions and their options are above.`);
    const blocked = dashboard.stuck.flatMap((item) => (item.kind === "blocked" ? [item.ticketId] : []));
    if (blocked.length) next.push(`- Unblock ${[...new Set(blocked)].join(", ")}.`);
    const waitingOnReview = changesRequested(dashboard);
    if (waitingOnReview.length)
      next.push(
        `- Fix what the owner asked to change on ${waitingOnReview.map((deliverable) => deliverable.id).join(", ")} (above), then add the corrected deliverable with: ${command} deliverable add "<title>" <path>. Only the owner marks a review.`,
      );
    for (const item of dashboard.stuck.slice(0, RECAP_MAX_BLOCKERS)) {
      if (item.kind === "manual") next.push(`- Clear ${item.id} with ${command} stuck clear ${item.id}.`);
    }
    const working = dashboard.tickets.filter((ticket) => ticket.status === "working");
    if (working.length) {
      const named = working.slice(0, 3).map((ticket) => (ticket.stage ? `${ticket.id} (${ticket.stage} stage)` : ticket.id));
      next.push(`- Continue ${named.join(", ")}${working.length > 3 ? ` and ${working.length - 3} more` : ""}.`);
    }
    const unstarted = dashboard.tickets.filter((ticket) => ticket.status === "not_started" && !ticket.waitingFor);
    if (unstarted.length) next.push(`- Start ${unstarted.slice(0, 3).map((ticket) => ticket.id).join(", ")}${unstarted.length > 3 ? ` and ${unstarted.length - 3} more` : ""}.`);
    const held = dashboard.tickets.filter((ticket) => ticket.waitingFor);
    if (held.length) {
      const waits = [...new Set(held.flatMap((ticket) => (ticket.waitingFor ? [ticket.waitingFor.id] : [])))];
      next.push(`- ${held.map((ticket) => ticket.id).join(", ")} ${held.length === 1 ? "starts" : "start"} after ${waits.join(", ")}.`);
    }
    if (!dashboard.tickets.length) next.push(`- Add the first ${label.toLowerCase()} with ${command} ticket add "<title>" --estimate <minutes>.`);
    if (dashboard.tickets.length && settled === dashboard.tickets.length) next.push(`- Every ${label.toLowerCase()} is done or skipped: close the run with ${command} finish "<outcome>".`);
    next.push(`- Record updates as you work with ${command} ticket update <id> --status working --stage <stage>; this recap is a snapshot of the log.`);
  }
  lines.push(...next);
  return lines.join("\n");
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
      `${dashboard.progress.percent}% of estimated work done, ${formatWorkDone(dashboard.progress.doneMin, dashboard.progress.totalMin, dashboard.progress.tookMin)}`,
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
  lines.push("", `${ITEM_LABEL}s`);
  for (const ticket of dashboard.tickets) {
    const stage = ticket.status === "working" && ticket.stage ? `, ${ticket.stage} stage` : "";
    const status = ticket.waitingFor ? `Waiting for ${taskLabel(ticket.waitingFor.id)}` : STATUS[ticket.status];
    // The measured time beside the estimate, and elapsed whenever a pause makes
    // it different, so the estimate is never the only number shown (#85).
    const time = ticketTime(ticket, nowMs);
    const took = formatTicketTime(time, ticket.estimateMin, ticket.status === "done");
    const line = ticket.status === "done" || time.activeMin >= 1 ? took : `est ${formatMinutes(ticket.estimateMin)}`;
    lines.push(`  ${ticket.id}  ${status}${stage}  ${line}  ${stripSelfNumber(ticket.title)}`);
    if (ticket.source) lines.push(`      Source: ${ticket.source.path ?? ticket.source.url}${ticket.source.label ? ` (${ticket.source.label})` : ""}`);
  }
  // An offer, never a rewrite: the estimate an agent types stays its own call.
  const suggestion = suggestedEstimate(dashboard.tickets, nowMs);
  if (suggestion) {
    lines.push(
      "",
      `Suggested estimate: ${formatMinutes(suggestion.minutes)} (median active time of ${suggestion.sample} finished ${suggestion.sample === 1 ? "ticket" : "tickets"} here). It is only a suggestion: pass --estimate yourself, or re-estimate with ticket update --estimate; nothing is applied for you.`,
    );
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
      const ticket = deliverable.ticketId ? `, ${deliverable.ticketLabel ?? taskLabel(deliverable.ticketId)}` : "";
      const review = deliverable.review ? ` (${reviewSummary(deliverable.review)})` : "";
      lines.push(`  ${deliverable.id}  ${deliverable.title}: ${deliverable.url ?? deliverable.path}${ticket}${review}`);
    }
    // Independent of the five above, and in full: every request reaches the agent.
    const waiting = changesRequested(dashboard);
    if (waiting.length) {
      lines.push("", `Changes requested (${waiting.length})`);
      for (const deliverable of waiting) lines.push(`  ${deliverable.id}  ${deliverable.title}: ${printedComment(deliverable.review!.comment ?? "")}`);
    }
  }
  if (dashboard.activity.length) {
    lines.push("", "Activity");
    for (const entry of dashboard.activity.slice(0, 5))
      lines.push(`  ${entry.id}  ${entry.ticketId ? `[${entry.ticketId}] ` : ""}${entry.text} (${formatAgo(entry.at, nowMs)})`);
  }
  return lines.join("\n");
}
