import { DEFAULT_POINTS, EVENT_VERSION, eventSchema, pointsForMinutes, type DELIVERABLE_KINDS, type FileLink, type PointSize, type ProgressEvent, type QuestionOption, type ReviewState, type TicketStatus } from "./events.ts";
import { QUESTION_MODE_RULES, type QuestionState } from "./question-modes.ts";
import { ITEM_LABEL, taskLabel, taskTitle } from "./task.ts";

// One recorded change to a ticket, oldest first. `stage: ""` clears the stage.
export interface TicketChange {
  at: string;
  status?: TicketStatus;
  stage?: string;
  note?: string;
}

export interface TicketOwner {
  // The Orca agent session, which the panel asks Orca for its state and kind.
  // Absent for a terminal claim (#168), which names its terminal instead.
  agentId?: string;
  // Orca's terminal handle, for a claim made from a terminal with no session id
  // (#168). The worker finds the live row by it, as it does for a question's asker (#155).
  terminalId?: string;
  // Where it works: Orca's workspace id when the claim knew it, and the
  // worktree path, for a session outside Orca.
  workspaceId?: string;
  path?: string;
  // What the claim recorded so the panel can find the live agent at all (#96):
  // Orca's agent kind, and the agent's own resumable session id when its
  // environment publishes one. Orca's plugin API reports agents by that id,
  // never by `agentId`, so a claim with neither is unknown to the panel.
  agentKind?: string;
  nativeAgentId?: string;
  // True when the session claimed the ticket rather than having set it working.
  claimed: boolean;
}

export interface Ticket {
  id: string;
  title: string;
  // Story points (#230): the ticket's size, relative and not hours. Nothing computes
  // from minutes any more; see `reduceProgress` for how an older log's minutes become points.
  points: PointSize;
  status: TicketStatus;
  // When the ticket entered its current status.
  statusSince: string;
  // When the ticket last started working.
  workingSince?: string;
  stage?: string;
  stageSince?: string;
  note?: string;
  // The ticket this one waits for, while that ticket isn't done or skipped yet.
  // Waiting is the order of work, not a problem, so it never counts as stuck.
  waitingFor?: { id: string; title: string };
  waitsFor?: string;
  // Where the ticket is written up: a spec file or an issue link.
  source?: FileLink;
  // The Paseo agent that last added or updated it, when written from Paseo.
  agentId?: string;
  // The agent working on it, as far as #74 can say: the session that claimed
  // it, else the last one that set it working. Another session's notes, stages
  // and status changes leave it alone, and a finished ticket has none.
  owner?: TicketOwner;
  // When the last Progress event reported on this ticket: the add, any update
  // mentioning it (even one that sets the same values), or activity tagged to
  // it. The sign-of-life clock; `history` keeps only the changes.
  lastUpdateAt?: string;
  // Every status, stage and note change, starting with when it was added.
  history: TicketChange[];
  // #229: the run's quiet gaps that the ticket's working time may cross: each one a
  // stretch longer than QUIET_GAP_MIN in which no event of any kind was recorded in the
  // run, as [start, end] ISO times. Time inside one is not the ticket's. Stamped by the
  // reducer; a ticket built by hand has none.
  quietGaps?: [string, string][];
  // #229: the time of the run's last event, while the run is not finished. Once it is
  // more than QUIET_GAP_MIN old, the time since then is left out of working time too
  // (the open tail). Absent for a finished run and for a ticket built by hand.
  runLastEventAt?: string;
}

export type StuckItem =
  | { kind: "blocked"; key: string; ticketId: string; title: string; since: string; note?: string }
  | { kind: "manual"; key: string; id: string; ticketId?: string; title: string; reason: string; since: string };

// #230: a working ticket with no Progress update for this long is quiet. Fixed, not
// tied to the ticket's size: a 1-point ticket and an 8-point one are both quiet after 30m.
export const QUIET_AFTER_MIN = 30;

// A working ticket with no Progress update for QUIET_AFTER_MIN. That is uncertainty,
// not a blocker: the agent may be working without recording, or the work may be
// paused, so the panel says when it last heard about the ticket instead of claiming
// it is stuck (#48).
export interface ReportingGap {
  ticketId: string;
  title: string;
  // The last recorded Progress update about the ticket.
  since: string;
}

export interface Question {
  id: string;
  title: string;
  question: string;
  options: QuestionOption[];
  // The option the agent leans toward.
  recommended: string;
  // What the agent does while the question is open.
  state: QuestionState;
  // Why the question holds even in Keep building mode.
  big?: string;
  background?: string;
  files: FileLink[];
  raisedBy?: string;
  ticketId?: string;
  askedAt: string;
  // `changedCourse`: the agent had built another option and changed course.
  // `source`: who recorded it ("panel" is the user's own click in Orca; logs
  // from before #47 read as the agent). `delivery` is how typing it into the
  // asking agent's terminal went: accepted is Orca taking the text, which says
  // nothing about the agent reading it. `acknowledgedAt` is when the agent
  // recorded the same answer with its own command (#47).
  answer?: {
    choice: string;
    words?: string;
    changedCourse?: boolean;
    at: string;
    source?: "panel" | "agent";
    delivery?: { state: "accepted" | "failed"; reason?: string; at: string };
    acknowledgedAt?: string;
  };
}

// The owner's verdict on what the agent produced (#53). Ready to review is the
// absence of one: a deliverable the owner has not looked at yet.
export interface DeliverableReview {
  state: ReviewState;
  // What should change, from a changes request. Optional only for a tolerant
  // reader: the panel writes one with Changes requested alone (#53, F5).
  comment?: string;
  at: string;
  // The agent session that recorded it, when one did; the panel's own review
  // (the owner's) carries none, so it is never attributed to an agent.
  by?: string;
}

export interface Deliverable {
  id: string;
  title: string;
  path?: string;
  url?: string;
  ticketId?: string;
  // The task's name, like "Task 03", when the ticket still exists.
  ticketLabel?: string;
  kind?: (typeof DELIVERABLE_KINDS)[number];
  addedAt: string;
  // Missing until the owner reviews it: Ready to review, the default.
  review?: DeliverableReview;
}

export interface Activity {
  id: string;
  text: string;
  ticketId?: string;
  at: string;
  editedAt?: string;
}

// One comma-separated part of the headline, e.g. "1 stuck" in the alert color.
export interface HeadlinePart {
  text: string;
  tone: "normal" | "danger";
}

// Something in the file the dashboard could not use. The panel lists these so
// one bad write is visible without hiding the rest.
export interface FileIssue {
  line: number;
  reason: string;
}

export interface ProgressSegment {
  id: string;
  points: PointSize;
  status: TicketStatus;
  waiting?: boolean;
}

export interface Dashboard {
  run: {
    title: string;
    subtitle?: string;
    itemLabel: string;
    startedAt: string;
    // Set by `finish`: the run is over and the next work starts a new one.
    finished?: { at: string; outcome: string };
  } | null;
  updatedAt: string | null;
  // Nothing recorded for STALE_AFTER_MIN while tickets remain: the work may have stopped.
  stale: boolean;
  headline: HeadlinePart[];
  // Working tickets with no Progress update for QUIET_AFTER_MIN. Uncertainty,
  // not a blocker: `stuck` is only for real blockers.
  reporting: ReportingGap[];
  stuck: StuckItem[];
  // Open questions in ask order; answered ones, most recently answered first.
  questions: { open: Question[]; answered: Question[] };
  // Newest first.
  deliverables: Deliverable[];
  // Newest first.
  activity: Activity[];
  // `by` is the Paseo agent that set it, when set from Paseo.
  ticker: { text: string; since: string; by?: string } | null;
  // Share of story points in done tickets. Skipped tickets are left out.
  // `tookMin`: once every counted ticket is done, the active time they took,
  // summed from the whole minutes their rows show as Took.
  // `forecastLeftMin`: about how much work time is left, from this run's own pace (#230):
  // null until three tickets are done. It is work time, not wall-clock: parallel workers
  // finish sooner than it says.
  progress: { percent: number; donePoints: number; totalPoints: number; tookMin?: number; forecastLeftMin: number | null; segments: ProgressSegment[] };
  tickets: Ticket[];
  issues: FileIssue[];
}

// The id the next add of each kind gets. Ids are never reused, even after a
// remove. Question ids stay unique across runs, so an answer like "Q7 A" can't
// land on a question from an earlier run; the rest restart with each run.
export interface NextIds {
  ticket: string;
  question: string;
  deliverable: string;
  activity: string;
  stuck: string;
}

export interface ParsedLine {
  line: number;
  event: ProgressEvent;
}

// Reads the JSONL text. A last line without a newline may be half written by
// a command that is still running, so it is skipped without an issue.
export function parseProgress(text: string): { events: ParsedLine[]; issues: FileIssue[] } {
  const events: ParsedLine[] = [];
  const issues: FileIssue[] = [];
  // Whether or not the text ends in a newline, the last split piece is either
  // empty or unfinished.
  text
    .split("\n")
    .slice(0, -1)
    .forEach((raw, index) => {
      const line = index + 1;
      if (!raw.trim()) return;
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        issues.push({ line, reason: "not valid JSON" });
        return;
      }
      const parsed = eventSchema.safeParse(json);
      if (parsed.success) events.push({ line, event: parsed.data });
      else issues.push({ line, reason: describeInvalid(json) });
    });
  return { events, issues };
}

function describeInvalid(json: unknown): string {
  const version = typeof json === "object" && json !== null && "v" in json ? (json as { v: unknown }).v : undefined;
  if (typeof version === "number" && version !== EVENT_VERSION) return `written by a newer version of the plugin (v${version})`;
  const type = typeof json === "object" && json !== null && "type" in json ? String((json as { type: unknown }).type) : null;
  return type ? `invalid ${type} event` : "not a progress event";
}

export const STALE_AFTER_MIN = 15;

// #229: a pause longer than this, with no event of any kind recorded in the run, is
// not work. Exactly this long is still counted.
export const QUIET_GAP_MIN = 60;

export interface TicketTime {
  // Every minute the ticket was in the working status: a quiet worker is still
  // working (owner request).
  activeMin: number;
}

// How a ticket spent its time (#85). Working periods come from the recorded status
// changes, so a reopened ticket counts each period and a block counts for nothing.
// A period counts from its start to its end, or to now while it is still open, so a
// worker that goes quiet while still working keeps counting.
// A finished task counts at least one minute (#227), because nothing is finished in
// 0 minutes: a ticket claimed and done in seconds, or marked done without ever being
// worked (a decision ticket), reads 1m. The floor applies to the total of a reopened
// ticket's periods, and it is the only place the rule lives. Skipped and open tickets
// are not raised.
export function ticketTime(ticket: Ticket, nowMs: number): TicketTime {
  let elapsed = 0;
  // #229: a run-wide pause (nothing recorded anywhere in the run for over QUIET_GAP_MIN)
  // is left out of every working span that overlaps it, including the open tail.
  for (const span of workingSpans(ticket, nowMs)) elapsed += span.to - span.from - quietOverlap(ticket, span, nowMs);
  const minutes = elapsed / 60_000;
  return { activeMin: ticket.status === "done" ? Math.max(1, minutes) : minutes };
}

// What the run's started tickets have taken so far, in the whole minutes their rows
// show: running ones count up to `nowMs`, skipped ones are left out.
export function workedMinutes(tickets: Ticket[], nowMs: number): number {
  return tickets.filter((ticket) => ticket.status !== "skipped").reduce((sum, ticket) => sum + Math.floor(ticketTime(ticket, nowMs).activeMin), 0);
}

// When a ticket first started working: the first working change in its history, else the
// clock it last started working. The task dialog's Started fact and the progress bar's
// tooltip both read it, so they cannot disagree (#237).
export function startedAt(ticket: Ticket): string | undefined {
  return ticket.history.find((change) => change.status === "working")?.at ?? ticket.workingSince;
}

interface WorkingSpan {
  from: number;
  to: number;
  // Still going at `nowMs`, so an owner can keep it counting.
  open: boolean;
}

// The part of a working span that falls in the ticket's quiet gaps (#229): its closed
// gaps, and the open tail from the run's last event to `nowMs` once that is over
// QUIET_GAP_MIN old. The closed gaps end at or before the last event, so none overlaps
// the tail and nothing is subtracted twice.
function quietOverlap(ticket: Ticket, span: WorkingSpan, nowMs: number): number {
  let quiet = 0;
  for (const [start, end] of ticket.quietGaps ?? []) quiet += overlapMs(span.from, span.to, Date.parse(start), Date.parse(end));
  if (ticket.runLastEventAt !== undefined) {
    const last = Date.parse(ticket.runLastEventAt);
    if (nowMs - last > QUIET_GAP_MIN * 60_000) quiet += overlapMs(span.from, span.to, last, nowMs);
  }
  return quiet;
}

function overlapMs(from: number, to: number, otherFrom: number, otherTo: number): number {
  return Math.max(0, Math.min(to, otherTo) - Math.max(from, otherFrom));
}

// The closed quiet gaps of a run's events: each stretch between two consecutive event
// times that is longer than QUIET_GAP_MIN. Times are sorted first, so the file's order
// does not matter; events whose time doesn't parse are ignored.
function quietGapsOf(events: ParsedLine[]): [string, string][] {
  const times = events.map(({ event }) => Date.parse(event.ts)).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps: [string, string][] = [];
  for (let index = 1; index < times.length; index++) {
    if (times[index]! - times[index - 1]! > QUIET_GAP_MIN * 60_000) gaps.push([new Date(times[index - 1]!).toISOString(), new Date(times[index]!).toISOString()]);
  }
  return gaps;
}

function workingSpans(ticket: Ticket, nowMs: number): WorkingSpan[] {
  const spans: WorkingSpan[] = [];
  let open: number | null = null;
  let status: TicketStatus = "not_started";
  for (const change of ticket.history) {
    const at = Date.parse(change.at);
    if (change.status !== undefined) status = change.status;
    if (status === "working") {
      if (open === null) open = at;
    } else if (open !== null) {
      spans.push({ from: open, to: Math.max(open, at), open: false });
      open = null;
    }
  }
  if (open !== null) {
    // A done or skipped ticket's last period ends where it stopped; a working
    // one runs to now.
    const end = ticket.status === "working" ? nowMs : Date.parse(ticket.statusSince);
    spans.push({ from: open, to: Math.max(open, end), open: ticket.status === "working" });
  }
  // A ticket built without history still knows when it started working.
  if (!spans.length && ticket.workingSince) {
    const from = Date.parse(ticket.workingSince);
    const end = ticket.status === "working" ? nowMs : Date.parse(ticket.statusSince);
    spans.push({ from, to: Math.max(from, end), open: ticket.status === "working" });
  }
  return spans;
}

// #230: how many finished tickets make a forecast. Fewer, and the pace is one ticket's luck.
export const FORECAST_MIN_DONE = 3;

// About how much work time is left (#230): the points still to do, times the median
// minutes per point of the finished tickets. A finished ticket's minutes are its
// `ticketTime`, so the quiet-gap rule and the one-minute floor apply. Null until
// FORECAST_MIN_DONE tickets are done. Skipped tickets are left out.
export function forecastLeftMin(tickets: Ticket[], nowMs: number): number | null {
  const done = tickets.filter((ticket) => ticket.status === "done");
  if (done.length < FORECAST_MIN_DONE) return null;
  const perPoint = done.map((ticket) => ticketTime(ticket, nowMs).activeMin / ticket.points).sort((a, b) => a - b);
  const middle = Math.floor(perPoint.length / 2);
  const median = perPoint.length % 2 ? perPoint[middle]! : (perPoint[middle - 1]! + perPoint[middle]!) / 2;
  const remaining = tickets.filter((ticket) => !isSettled(ticket)).reduce((sum, ticket) => sum + ticket.points, 0);
  return Math.round(remaining * median);
}

// Every time-dependent rule asks `reached(at)` instead of comparing with `now`
// itself. Each answer also records the moment it would flip, so `validUntil`
// is the first millisecond at which the same events can produce a different
// dashboard, and a new rule can't forget to tell the cache.
function clock(now: Date) {
  let validUntil = Infinity;
  return {
    reached(at: number): boolean {
      if (now.getTime() >= at) return true;
      validUntil = Math.min(validUntil, at);
      return false;
    },
    get validUntil() {
      return validUntil;
    },
  };
}

export function isSettled(ticket: Ticket): boolean {
  return ticket.status === "done" || ticket.status === "skipped";
}

export function hasTicketsAndAllSettled(tickets: Ticket[]): boolean {
  return tickets.length > 0 && tickets.every(isSettled);
}

export type Liveness = "running" | "paused" | "stalled";

export function livenessOf(dashboard: Pick<Dashboard, "stale">, ownerRunning: boolean, ownerPending = false): Liveness {
  // `ownerRunning` is whether an agent recorded on a working ticket is running,
  // not whether any agent runs in the workspace: a stale run whose owner is
  // still working is not stalled, and another agent never keeps it alive (#48).
  if (ownerRunning) return "running";
  // An unanswered first poll is no more evidence of a stall than of work, so the
  // run holds still until the ticket agents answer.
  if (ownerPending) return "paused";
  return dashboard.stale ? "stalled" : "paused";
}

export type StatusLineState = "finished" | "settled" | Liveness;

export function statusLineState(dashboard: Pick<Dashboard, "run" | "tickets">, liveness: Liveness): StatusLineState {
  if (dashboard.run?.finished) return "finished";
  if (hasTicketsAndAllSettled(dashboard.tickets)) return "settled";
  return liveness;
}

// The events from the last `run.start` on; earlier runs are ignored.
export function latestRun(events: ParsedLine[]): ParsedLine[] {
  const start = events.findLastIndex(({ event }) => event.type === "run.start");
  return events.slice(Math.max(start, 0));
}

// Folds the events of the latest run into what the panel shows at `now`, how
// long that stays true while the events don't change, and the ids new items get.
// Everything before the last `run.start` belongs to earlier runs and is ignored.
export function reduceProgress(
  parsed: { events: ParsedLine[]; issues: FileIssue[] },
  now: Date,
): { dashboard: Dashboard; validUntil: number; nextIds: NextIds } {
  const time = clock(now);
  const events = latestRun(parsed.events);
  const issues = [...parsed.issues];
  let run: Dashboard["run"] = null;
  const tickets = new Map<string, Ticket>();
  // The tickets sized in points by an event (#230). A later estimate can only size a
  // ticket that was never given points, so the latest points always win.
  const pointed = new Set<string>();
  const questions = new Map<string, Question>();
  const deliverables = new Map<string, Deliverable>();
  const activity = new Map<string, Activity>();
  let ticker: Dashboard["ticker"] = null;
  // The now line describes what is current. Once a later ticket change or
  // activity entry is recorded it no longer does, so it stops showing instead
  // of aging in place (#48). A later `ticker.set` shows again.
  const movedOn = (at: string) => {
    if (ticker && at > ticker.since) ticker = null;
  };
  const manualStuck = new Map<string, { id: string; reason: string; ticket?: string; since: string }>();
  // Who is working each ticket (#74): an explicit claim, and the last session
  // that set it working, which is the fallback for agents that never claim.
  const claims = new Map<string, Omit<TicketOwner, "claimed">>();
  const workingBy = new Map<string, string>();
  let updatedAt: string | null = null;

  for (const { line, event } of events) {
    // #285: an owner repair is bookkeeping, not work, so it is no activity: it moves
    // neither the run's last update nor any quiet gap (see `timed` below).
    if (event.type !== "ticket.owner") updatedAt = event.ts;
    switch (event.type) {
      case "run.start":
        run = { title: event.title, subtitle: event.subtitle, itemLabel: ITEM_LABEL, startedAt: event.ts };
        break;
      case "run.update":
        // #90: a coordinator can fix a stale subtitle or title without
        // replacing the run. An empty subtitle clears it.
        if (run) {
          if (event.title !== undefined) run.title = event.title;
          if (event.subtitle !== undefined) run.subtitle = event.subtitle || undefined;
        }
        break;
      case "run.finish":
        if (run) run.finished = { at: event.ts, outcome: event.outcome };
        ticker = null;
        break;
      case "ticket.add":
        movedOn(event.ts);
        if (event.points !== undefined) pointed.add(event.id);
        tickets.set(event.id, {
          id: event.id,
          title: event.title,
          points: sizeOf(event.points, event.estimateMin),
          status: event.status ?? "not_started",
          statusSince: event.ts,
          workingSince: event.status === "working" ? event.ts : undefined,
          stage: event.stage,
          stageSince: event.stage ? event.ts : undefined,
          lastUpdateAt: event.ts,
          history: [{ at: event.ts, status: event.status ?? "not_started", ...(event.stage ? { stage: event.stage } : {}) }],
          waitsFor: event.waitsFor,
          source: event.source,
          agentId: event.by,
        });
        if (event.by && (event.status ?? "not_started") === "working") workingBy.set(event.id, event.by);
        break;
      case "ticket.update": {
        const ticket = tickets.get(event.id);
        if (!ticket) {
          issues.push({ line, reason: `unknown ticket ${event.id}` });
          break;
        }
        movedOn(event.ts);
        // Any update mentioning the ticket counts as an update, even one that sets
        // the same status and stage again: agents resume with a heartbeat (#48).
        ticket.lastUpdateAt = event.ts;
        if (event.title !== undefined) ticket.title = event.title;
        // #230: the latest points win. An estimate in minutes sizes a ticket only until it has points.
        if (event.points !== undefined) {
          ticket.points = event.points;
          pointed.add(ticket.id);
        } else if (event.estimateMin !== undefined && !pointed.has(ticket.id)) {
          ticket.points = pointsForMinutes(event.estimateMin);
        }
        const change: TicketChange = { at: event.ts };
        if (event.status !== undefined && event.status !== ticket.status) change.status = event.status;
        if (event.stage !== undefined && event.stage !== (ticket.stage ?? "")) change.stage = event.stage;
        if (event.note) change.note = event.note;
        if (Object.keys(change).length > 1) ticket.history.push(change);
        if (event.status !== undefined && event.status !== ticket.status) {
          ticket.status = event.status;
          ticket.statusSince = event.ts;
          if (event.status === "working") {
            ticket.workingSince = event.ts;
            if (event.by) workingBy.set(ticket.id, event.by);
          }
        }
        if (event.stage !== undefined && event.stage !== (ticket.stage ?? "")) {
          ticket.stage = event.stage || undefined;
          ticket.stageSince = event.stage ? event.ts : undefined;
        }
        if (event.note !== undefined) ticket.note = event.note || undefined;
        if (event.waitsFor !== undefined) ticket.waitsFor = event.waitsFor || undefined;
        if (event.source !== undefined) ticket.source = event.source || undefined;
        if (event.by) ticket.agentId = event.by;
        break;
      }
      // Only the session that works the ticket claims it, and its claim stands
      // until someone claims it again (#74).
      case "ticket.claim": {
        const ticket = tickets.get(event.id);
        if (!ticket) {
          issues.push({ line, reason: `unknown ticket ${event.id}` });
          break;
        }
        // A claim names its owner by session, or by terminal when it has no session (#168).
        if (!event.by && !event.terminalId) {
          issues.push({ line, reason: `ticket ${event.id} was claimed without an agent session or terminal` });
          break;
        }
        claims.set(ticket.id, {
          ...(event.by ? { agentId: event.by } : {}),
          ...(event.terminalId ? { terminalId: event.terminalId } : {}),
          workspaceId: event.workspaceId,
          path: event.path,
          // Only a claim that recorded them carries these, so an older log's
          // owner keeps exactly the shape it had (#96).
          ...(event.agentKind ? { agentKind: event.agentKind } : {}),
          ...(event.nativeAgentId ? { nativeAgentId: event.nativeAgentId } : {}),
        });
        ticket.lastUpdateAt = event.ts;
        break;
      }
      // #285: fills the owner fields a claim recorded without, and only for the
      // session that made that claim. Nothing else moves: not the status, stage,
      // time or history, so the ticket is exactly as it was apart from its owner.
      case "ticket.owner": {
        const claim = claims.get(event.id);
        if (!claim || !event.by || claim.agentId !== event.by) break;
        claims.set(event.id, {
          ...claim,
          ...(claim.workspaceId === undefined && event.workspaceId ? { workspaceId: event.workspaceId } : {}),
          ...(claim.path === undefined && event.path ? { path: event.path } : {}),
          ...(claim.agentKind === undefined && event.agentKind ? { agentKind: event.agentKind } : {}),
          ...(claim.nativeAgentId === undefined && event.nativeAgentId ? { nativeAgentId: event.nativeAgentId } : {}),
        });
        break;
      }
      case "ticket.remove":
        movedOn(event.ts);
        if (!tickets.delete(event.id)) issues.push({ line, reason: `unknown ticket ${event.id}` });
        // The id is gone, and its claim with it: a ticket later added under the
        // same id is a different piece of work (#74, M2).
        claims.delete(event.id);
        workingBy.delete(event.id);
        break;
      case "question.ask":
        questions.set(event.id, {
          id: event.id,
          title: event.title,
          question: event.question,
          options: event.options ?? [],
          recommended: event.recommend ?? event.default ?? "",
          state: event.mode ? QUESTION_MODE_RULES[event.mode].state(Boolean(event.big)) : event.default !== undefined && !event.waits ? "building" : "waiting",
          big: event.big,
          background: event.background,
          files: event.files ?? [],
          raisedBy: event.raisedBy,
          ticketId: event.ticket,
          askedAt: event.ts,
        });
        break;
      case "question.answer": {
        const question = questions.get(event.id);
        if (!question) {
          issues.push({ line, reason: `unknown question ${event.id}` });
          break;
        }
        const source = event.source ?? "agent";
        const recorded = question.answer;
        if (!recorded) {
          question.answer = { choice: event.choice, words: event.words, changedCourse: event.changedCourse, at: event.ts, source };
          break;
        }
        // The same answer again: the agent confirming what the user recorded
        // with its own command. The user's recording keeps its time and words.
        if (recorded.choice.trim().toLowerCase() === event.choice.trim().toLowerCase()) {
          if (source === "agent" && recorded.source === "panel") recorded.acknowledgedAt = event.ts;
          break;
        }
        // A different answer. The agent's own answer may be corrected, as
        // before; the user's recorded answer is never overwritten silently, and
        // the panel only replaces it after a second, deliberate click (#47).
        if (source === "panel" || recorded.source !== "panel") {
          question.answer = { choice: event.choice, words: event.words, changedCourse: event.changedCourse, at: event.ts, source };
          break;
        }
        issues.push({ line, reason: `question ${question.id} was answered ${recorded.choice} and then ${event.choice}; keeping ${recorded.choice}` });
        break;
      }
      case "question.update": {
        const question = questions.get(event.id);
        if (!question) {
          issues.push({ line, reason: `unknown question ${event.id}` });
          break;
        }
        if (event.question !== undefined) question.question = event.question;
        if (event.background !== undefined) question.background = event.background;
        if (event.files !== undefined) question.files = [...question.files, ...event.files];
        if (event.recommend !== undefined) question.recommended = event.recommend;
        // How typing the recorded answer went, once the panel has delivered it.
        if (event.delivery && question.answer) question.answer.delivery = { ...event.delivery, at: event.ts };
        break;
      }
      case "question.remove":
        if (!questions.delete(event.id)) issues.push({ line, reason: `unknown question ${event.id}` });
        break;
      case "deliverable.add":
        deliverables.set(event.id, {
          id: event.id,
          title: event.title,
          path: event.path,
          url: event.url,
          ticketId: event.ticket,
          kind: event.kind,
          addedAt: event.ts,
        });
        break;
      case "deliverable.review": {
        const deliverable = deliverables.get(event.id);
        if (!deliverable) {
          issues.push({ line, reason: `unknown deliverable ${event.id}` });
          break;
        }
        // The latest review of a deliverable is the one that counts; the earlier
        // lines stay in the file as the record of how it went.
        deliverable.review = { state: event.state, ...(event.comment ? { comment: event.comment } : {}), at: event.ts, ...(event.by ? { by: event.by } : {}) };
        break;
      }
      case "deliverable.update": {
        const deliverable = deliverables.get(event.id);
        if (!deliverable) {
          issues.push({ line, reason: `unknown deliverable ${event.id}` });
          break;
        }
        // Only where the file is: a copy made for the panel keeps the
        // title, the ticket and the owner's review.
        if (event.path !== undefined) deliverable.path = event.path;
        if (event.title !== undefined) deliverable.title = event.title;
        break;
      }
      case "deliverable.remove":
        if (!deliverables.delete(event.id)) issues.push({ line, reason: `unknown deliverable ${event.id}` });
        break;
      case "activity.add":
        movedOn(event.ts);
        activity.set(event.id, { id: event.id, text: event.text, ticketId: event.ticket, at: event.ts });
        // Activity recorded against a ticket reports on it, so it restarts the
        // freshness clock the same way an update does (#48).
        if (event.ticket) {
          const ticket = tickets.get(event.ticket);
          if (ticket) {
            ticket.lastUpdateAt = event.ts;
          }
        }
        break;
      case "activity.update": {
        movedOn(event.ts);
        const entry = activity.get(event.id);
        if (!entry) issues.push({ line, reason: `unknown activity ${event.id}` });
        else Object.assign(entry, { text: event.text, editedAt: event.ts });
        break;
      }
      case "activity.remove":
        movedOn(event.ts);
        if (!activity.delete(event.id)) issues.push({ line, reason: `unknown activity ${event.id}` });
        break;
      case "ticker.set":
        ticker = { text: event.text, since: event.ts, ...(event.by ? { by: event.by } : {}) };
        break;
      case "ticker.clear":
        ticker = null;
        break;
      case "stuck.set":
        manualStuck.set(event.id, { id: event.id, reason: event.reason, ticket: event.ticket, since: event.ts });
        break;
      case "stuck.clear":
        if (!manualStuck.delete(event.id)) issues.push({ line, reason: `unknown stuck item ${event.id}` });
        break;
    }
  }

  const list = [...tickets.values()];
  for (const ticket of list) {
    const other = ticket.waitsFor ? tickets.get(ticket.waitsFor) : undefined;
    ticket.waitingFor = other && !isSettled(other) && !isSettled(ticket) ? { id: other.id, title: other.title } : undefined;
    // A finished ticket is nobody's work any more, so it names no owner.
    if (isSettled(ticket)) continue;
    const claim = claims.get(ticket.id);
    const setWorking = workingBy.get(ticket.id);
    if (claim) ticket.owner = { ...claim, claimed: true };
    else if (setWorking) ticket.owner = { agentId: setWorking, claimed: false };
  }
  const itemLabel = ITEM_LABEL;
  // A finished run has nothing left to stall or report on, so it never goes
  // stale and never lists a reporting gap.
  const finished = Boolean(run?.finished) || hasTicketsAndAllSettled(list);
  const stuck = stuckItems(list, [...manualStuck.values()]);
  // #229: each ticket carries the run's closed quiet gaps; the open tail needs the last
  // event, and only while the run is not finished.
  // #285: owner repairs are left out of the run's timing, as the loop above leaves them out of `updatedAt`.
  const timed = events.filter(({ event }) => event.type !== "ticket.owner");
  const quietGaps = quietGapsOf(timed);
  const lastEventAt = timed.map(({ event }) => Date.parse(event.ts)).filter(Number.isFinite).reduce<number | undefined>((max, at) => (max === undefined || at > max ? at : max), undefined);
  for (const ticket of list) {
    if (quietGaps.length) ticket.quietGaps = quietGaps;
    if (!finished && lastEventAt !== undefined) ticket.runLastEventAt = new Date(lastEventAt).toISOString();
  }
  const reporting = finished ? [] : reportingGaps(list, time.reached);
  const allQuestions = [...questions.values()];
  const open = allQuestions.filter((question) => !question.answer);
  const answered = allQuestions.filter((question) => question.answer).sort((a, b) => Date.parse(b.answer!.at) - Date.parse(a.answer!.at));
  const dashboard: Dashboard = {
    run,
    updatedAt,
    stale: !finished && updatedAt !== null && time.reached(Date.parse(updatedAt) + STALE_AFTER_MIN * 60_000),
    headline: headline(list, itemLabel, open.length, stuck.length),
    reporting,
    stuck,
    questions: { open, answered },
    activity: [...activity.values()].reverse(),
    ticker,
    deliverables: [...deliverables.values()].reverse().map((deliverable) => {
      const ticket = deliverable.ticketId ? tickets.get(deliverable.ticketId) : undefined;
      return ticket ? { ...deliverable, ticketLabel: taskLabel(ticket.id) } : deliverable;
    }),
    progress: progress(list, now.getTime()),
    tickets: list,
    issues: issues.sort((a, b) => a.line - b.line),
  };
  return {
    dashboard,
    validUntil: time.validUntil,
    nextIds: nextIds(
      parsed.events.map(({ event }) => event),
      events.map(({ event }) => event),
    ),
  };
}

function idsOf(events: ProgressEvent[], type: ProgressEvent["type"]): string[] {
  return events.flatMap((event) => (event.type === type && "id" in event ? [event.id] : []));
}

function nextIds(all: ProgressEvent[], inRun: ProgressEvent[]): NextIds {
  return {
    ticket: nextId("T", idsOf(inRun, "ticket.add")),
    question: nextId("Q", idsOf(all, "question.ask"), 1),
    deliverable: nextId("D", idsOf(inRun, "deliverable.add"), 1),
    activity: nextId("A", idsOf(inRun, "activity.add"), 1),
    stuck: nextId("S", idsOf(inRun, "stuck.set"), 1),
  };
}

// A ticket's size from its points, else from an old `--estimate` in minutes, else the default (#230).
function sizeOf(points: PointSize | undefined, estimateMin: number | undefined): PointSize {
  if (points !== undefined) return points;
  return estimateMin === undefined ? DEFAULT_POINTS : pointsForMinutes(estimateMin);
}

function progress(tickets: Ticket[], nowMs: number): Dashboard["progress"] {
  const counted = tickets.filter((ticket) => ticket.status !== "skipped");
  const totalPoints = counted.reduce((sum, ticket) => sum + ticket.points, 0);
  const donePoints = counted.filter((ticket) => ticket.status === "done").reduce((sum, ticket) => sum + ticket.points, 0);
  // All done: the last ticket to settle, done or skipped, ended the work.
  const allDone = counted.length > 0 && counted.every((ticket) => ticket.status === "done") && tickets.every(isSettled);
  const endedAt = Math.max(...tickets.map((ticket) => Date.parse(ticket.statusSince)));
  return {
    percent: totalPoints ? Math.round((donePoints / totalPoints) * 100) : 0,
    donePoints,
    totalPoints,
    // Done tickets' working periods are closed, so the clock they are read at does not matter.
    // Each ticket in the whole minutes its row says (rounded down), so the figure adds up what the rows read.
    tookMin: allDone ? workedMinutes(counted, endedAt) : undefined,
    forecastLeftMin: forecastLeftMin(tickets, nowMs),
    segments: counted.map(({ id, points, status, waitingFor }) => ({ id, points, status, waiting: Boolean(waitingFor) })),
  };
}

function stuckItems(tickets: Ticket[], manual: Array<{ id: string; reason: string; ticket?: string; since: string }>): StuckItem[] {
  const items: StuckItem[] = [];
  for (const ticket of tickets) {
    // Blocked only on another ticket in the run is waiting, not stuck.
    if (ticket.status === "blocked" && !ticket.waitingFor) {
      items.push({ kind: "blocked", key: `blocked:${ticket.id}`, ticketId: ticket.id, title: taskTitle(ticket), since: ticket.statusSince, note: ticket.note });
    }
  }
  for (const item of manual) {
    const ticket = item.ticket ? tickets.find((candidate) => candidate.id === item.ticket) : undefined;
    items.push({
      kind: "manual",
      key: `manual:${item.id}`,
      id: item.id,
      ticketId: item.ticket,
      title: ticket ? taskTitle(ticket) : item.reason,
      reason: item.reason,
      since: item.since,
    });
  }
  return items;
}

// A working ticket goes quiet once more than QUIET_AFTER_MIN has passed since the
// last Progress event that reported on it, so a millisecond after it. That is
// uncertainty about the reporting, not a claim that the work stopped (#48, #230).
function reportingGaps(tickets: Ticket[], reached: (at: number) => boolean): ReportingGap[] {
  const gaps: ReportingGap[] = [];
  for (const ticket of tickets) {
    if (ticket.status !== "working") continue;
    const lastUpdate = Date.parse(ticket.lastUpdateAt ?? ticket.statusSince);
    if (reached(lastUpdate + QUIET_AFTER_MIN * 60_000 + 1)) {
      gaps.push({ ticketId: ticket.id, title: taskTitle(ticket), since: new Date(lastUpdate).toISOString() });
    }
  }
  return gaps;
}

// The finished tickets (done or skipped) the panel folds into one row at the
// top, in plan order, so the work still ahead sits near the top. A ticket
// finished out of order folds too. A single one isn't worth a fold row. Once
// every ticket is finished nothing is ahead, and the whole list is the record
// of the run, so nothing folds.
export function finishedToFold(tickets: Ticket[]): Ticket[] {
  const finished = tickets.filter(isFinished);
  return finished.length >= 2 && finished.length < tickets.length ? finished : [];
}

export function isFinished(ticket: Ticket): boolean {
  return ticket.status === "done" || ticket.status === "skipped";
}

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function headline(tickets: Ticket[], itemLabel: string, waiting: number, stuck: number): HeadlinePart[] {
  const counted = tickets.filter((ticket) => ticket.status !== "skipped");
  const done = counted.filter((ticket) => ticket.status === "done").length;
  const parts: HeadlinePart[] = [{ text: `${done} of ${plural(counted.length, itemLabel.toLowerCase())} done`, tone: "normal" }];
  if (waiting) parts.push({ text: `${plural(waiting, "question")} waiting for you`, tone: "normal" });
  if (stuck) parts.push({ text: `${stuck} stuck`, tone: "danger" });
  return parts;
}

export function headlineText(dashboard: Dashboard): string {
  return dashboard.headline.map((part) => part.text).join(", ");
}

function nextId(prefix: string, used: Iterable<string>, width = 2): string {
  let max = 0;
  for (const id of used) {
    const match = new RegExp(`^${prefix}(\\d+)$`).exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
}

export const EMPTY_DASHBOARD: Dashboard = {
  run: null,
  updatedAt: null,
  stale: false,
  headline: [],
  reporting: [],
  stuck: [],
  questions: { open: [], answered: [] },
  deliverables: [],
  activity: [],
  ticker: null,
  progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
  tickets: [],
  issues: [],
};
