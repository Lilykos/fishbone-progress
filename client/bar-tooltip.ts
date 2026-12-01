// The text of a progress bar segment's tooltip (#237): its task, points, stage and start.
// Pure, so the lines and their clamp can be checked without a DOM.

import { startedAt, ticketTime, type ProgressSegment, type Ticket } from "../shared/dashboard";
import { taskLabel, taskTitle } from "../shared/task.ts";
import { formatClientMinutes, formatClientPoints, formatClientTimeOfDay, messages as m } from "./i18n";

export type BarTooltip = {
  // Line 1: "Task 05: title", the title clipped to two lines by the view.
  title: string;
  // Line 2: "3 points · Build" while working, else the state: "Done", "Blocked", "Not started".
  meta: string;
  // Line 3: "Started 2:46 PM", with "· Took 21m" once the task is done. Absent when not started.
  time?: string;
  // The whole tooltip as one spoken sentence, for the segment's aria-label.
  spoken: string;
};

// The word on line 2 for a ticket's state (#239). A finished task reads Done even when its
// last stage was Review; a task that waits names the one it waits for; a working task shows
// its stage, or Working when it has none. Blocked and not-started read as their state word,
// so a stage from before the block does not show.
function stateOf(ticket: Ticket): string {
  if (ticket.status === "done") return m.status.done;
  if (ticket.waitingFor) return m.waitingForTicket(taskLabel(ticket.waitingFor.id));
  if (ticket.status === "working") return ticket.stage || m.status.working;
  return m.status[ticket.status];
}

// The tooltip for a segment's ticket, or null when the ticket is not in the list (a
// segment with no ticket shows nothing).
export function barTooltip(ticket: Ticket | undefined, now: number): BarTooltip | null {
  if (!ticket) return null;
  const title = taskTitle(ticket);
  const points = formatClientPoints(ticket.points);
  const state = stateOf(ticket);
  // The same start the task dialog's Started fact shows (shared/dashboard.ts).
  const started = startedAt(ticket);
  const startedText = started ? m.tooltipStarted(formatClientTimeOfDay(started, now)) : null;
  const tookText = ticket.status === "done" ? m.tooltipTook(formatClientMinutes(ticketTime(ticket, now).activeMin)) : null;
  const time = [startedText, tookText].filter(Boolean);
  return {
    title,
    meta: [points, state].join(m.metaSeparator),
    ...(time.length ? { time: time.join(m.metaSeparator) } : {}),
    spoken: [title, points, state, startedText, tookText].filter(Boolean).join(", "),
  };
}

// What a screen reader hears for a segment. With no ticket, the task's name and points.
export function segmentSpokenLabel(segment: ProgressSegment, ticket: Ticket | undefined, now: number): string {
  const tip = barTooltip(ticket, now);
  return tip ? tip.spoken : [taskLabel(segment.id), formatClientPoints(segment.points)].join(", ");
}

// The tooltip's left edge: centred over the hovered segment, then pulled inside the bar so it
// stays within the panel over the first and last segments.
export function barTooltipLeft(centerX: number, barWidth: number, tooltipWidth: number): number {
  return Math.min(Math.max(centerX - tooltipWidth / 2, 0), Math.max(0, barWidth - tooltipWidth));
}
