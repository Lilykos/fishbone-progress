import { EVENT_VERSION, eventSchema, type DELIVERABLE_KINDS, type FileLink, type ProgressEvent, type QuestionOption, type ReviewState, type TicketStatus } from "./events.ts";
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
  estimateMin: number;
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
  // The stretches during which Progress heard from the ticket (its add, any
  // update, a claim, activity tagged to it), as [from, to] pairs of the first
  // and last sign of life no more than ACTIVE_GAP_MIN apart. The active clock
  // counts from these (#85). Derived in the reducer and never written to the
  // file, and absent only on a ticket built by hand rather than read from a
  // log. Intervals, not one point per event: the panel reply is capped at 1 MiB
  // and a heartbeat-per-minute run has far more events than silences (#85 fix
  // round 1, finding 1).
  awake?: [string, string][];
  // Every status, stage and note change, starting with when it was added.
  history: TicketChange[];
}

export type StuckItem =
  | { kind: "blocked"; key: string; ticketId: string; title: string; since: string; note?: string }
  | { kind: "manual"; key: string; id: string; ticketId?: string; title: string; reason: string; since: string };

// A working ticket whose last recorded Progress update is older than its own
// estimate. That is uncertainty, not a blocker: the agent may be working
// without recording, or the work may be paused, so the panel says when it last
// heard about the ticket instead of claiming it is stuck (#48).
export interface ReportingGap {
  ticketId: string;
  title: string;
  // The last recorded Progress update about the ticket.
  since: string;
  estimateMin: number;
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
  estimateMin: number;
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
  // Working tickets that went quiet for longer than their estimate. Uncertainty,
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
  // Share of estimated minutes in done tickets. Skipped tickets are left out.
  // `tookMin`: once every counted ticket is done, the active time they took,
  // summed from the whole minutes their rows show as Took.
  progress: { percent: number; doneMin: number; totalMin: number; tookMin?: number; segments: ProgressSegment[] };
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

// A working ticket's clock runs only while Progress hears from it: at most
// this many minutes after the last sign of life, and no further, so an
// overnight pause never reads as hours of effort (#85).
export const ACTIVE_GAP_MIN = 30;

export interface TicketTime {
  // Working minutes with a sign of life within ACTIVE_GAP_MIN of the last one:
  // the real time the panel shows.
  activeMin: number;
  // Every working minute, from the first `working` to the last, pauses and all.
  elapsedMin: number;
}

// How a ticket spent its time (#85). Working periods come from the recorded
// status changes, so a reopened ticket counts each one. Inside a period the
// clock runs through each awake interval (whose internal gaps are all shorter
// than the limit) and across each silence between them for at most the limit,
// as it does from the last sign of life to now.
// `live` says the ticket's owner agent is running now: that is one more sign of
// life at `now`, so it can only explain the open tail, never the silence before
// it (#85 fix round 1, finding 2).
export function ticketTime(ticket: Ticket, nowMs: number, options: { live?: boolean } = {}): TicketTime {
  const limit = ACTIVE_GAP_MIN * 60_000;
  const awake = (ticket.awake ?? []).map(([from, to]) => [Date.parse(from), Date.parse(to)] as const);
  let active = 0;
  let elapsed = 0;
  for (const span of workingSpans(ticket, nowMs)) {
    elapsed += span.to - span.from;
    const marks = span.open && options.live ? [...awake, [nowMs, nowMs] as const] : awake;
    // Only the stretches inside this working period count: a silence between a
    // blocked hour and a resumed one is not work, however awake the log was.
    const pieces = marks.map(([from, to]) => [Math.max(from, span.from), Math.min(to, span.to)] as const).filter(([from, to]) => to >= from);
    if (!pieces.length) {
      active += Math.min(span.to - span.from, limit);
      continue;
    }
    // The gap before the first sign of life, the awake stretches themselves,
    // and each capped silence between them, then the tail to the period's end.
    active += Math.min(pieces[0][0] - span.from, limit);
    pieces.forEach(([from, to], index) => {
      active += to - from;
      if (index) active += Math.min(from - pieces[index - 1][1], limit);
    });
    active += Math.min(span.to - pieces[pieces.length - 1][1], limit);
  }
  return { activeMin: active / 60_000, elapsedMin: elapsed / 60_000 };
}

// Records one sign of life on a ticket, extending the last awake interval when
// it is less than the limit away, so the payload grows with the silences, not
// with every event (#85 fix round 1). The log is append-only and its timestamps
// are not, so an older stamp can't move an interval backwards: it is already
// covered by the one it falls in, or it would need a re-sort the dashboard
// never has to do.
function markAwake(ticket: Ticket, ts: string) {
  const awake = (ticket.awake ??= []);
  const last = awake[awake.length - 1];
  const at = Date.parse(ts);
  if (!last) awake.push([ts, ts]);
  else if (at > Date.parse(last[1])) {
    if (at - Date.parse(last[1]) <= ACTIVE_GAP_MIN * 60_000) last[1] = ts;
    else awake.push([ts, ts]);
  }
}

interface WorkingSpan {
  from: number;
  to: number;
  // Still going at `nowMs`, so an owner can keep it counting.
  open: boolean;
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

export interface EstimateSuggestion {
  minutes: number;
  // How many finished tickets the median came from.
  sample: number;
}

// What the run's finished tickets actually took, as a median: an estimate worth
// offering for the next one (#85). Two finished tickets are the least that
// makes a median, and nothing applies the answer: `show` prints it and the
// agent decides, with `ticket add --estimate` or `ticket update --estimate`.
export function suggestedEstimate(tickets: Ticket[], nowMs: number): EstimateSuggestion | null {
  const sample = tickets
    .filter((ticket) => ticket.status === "done")
    .map((ticket) => ticketTime(ticket, nowMs).activeMin)
    .filter((minutes) => minutes >= 1)
    .sort((a, b) => a - b);
  if (sample.length < 2) return null;
  const middle = Math.floor(sample.length / 2);
  const median = sample.length % 2 ? sample[middle] : (sample[middle - 1] + sample[middle]) / 2;
  return { minutes: Math.round(median), sample: sample.length };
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
    updatedAt = event.ts;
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
        tickets.set(event.id, {
          id: event.id,
          title: event.title,
          estimateMin: event.estimateMin,
          status: event.status ?? "not_started",
          statusSince: event.ts,
          workingSince: event.status === "working" ? event.ts : undefined,
          stage: event.stage,
          stageSince: event.stage ? event.ts : undefined,
          lastUpdateAt: event.ts,
          awake: [[event.ts, event.ts]],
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
        // Any update mentioning the ticket is a sign of life, even one that sets
        // the same status and stage again: agents resume with a heartbeat (#48).
        ticket.lastUpdateAt = event.ts;
        markAwake(ticket, event.ts);
        if (event.title !== undefined) ticket.title = event.title;
        if (event.estimateMin !== undefined) ticket.estimateMin = event.estimateMin;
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
        markAwake(ticket, event.ts);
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
            markAwake(ticket, event.ts);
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
    progress: progress(list),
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

function progress(tickets: Ticket[]): Dashboard["progress"] {
  const counted = tickets.filter((ticket) => ticket.status !== "skipped");
  const totalMin = counted.reduce((sum, ticket) => sum + ticket.estimateMin, 0);
  const doneMin = counted.filter((ticket) => ticket.status === "done").reduce((sum, ticket) => sum + ticket.estimateMin, 0);
  // All done: the last ticket to settle, done or skipped, ended the work.
  const allDone = counted.length > 0 && counted.every((ticket) => ticket.status === "done") && tickets.every(isSettled);
  const endedAt = Math.max(...tickets.map((ticket) => Date.parse(ticket.statusSince)));
  return {
    percent: totalMin ? Math.round((doneMin / totalMin) * 100) : 0,
    doneMin,
    totalMin,
    // Done tickets' working periods are closed, so the clock they are read at does not matter.
    // Each ticket in the whole minutes its row says (rounded down), so the figure adds up what the rows read.
    tookMin: allDone ? counted.reduce((sum, ticket) => sum + Math.floor(ticketTime(ticket, endedAt).activeMin), 0) : undefined,
    segments: counted.map(({ id, estimateMin, status, waitingFor }) => ({ id, estimateMin, status, waiting: Boolean(waitingFor) })),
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

// A working ticket goes quiet once more than its estimate has passed since the
// last Progress event that reported on it, so a millisecond after it. That is
// uncertainty about the reporting, not a claim that the work stopped (#48).
function reportingGaps(tickets: Ticket[], reached: (at: number) => boolean): ReportingGap[] {
  const gaps: ReportingGap[] = [];
  for (const ticket of tickets) {
    if (ticket.status !== "working") continue;
    const lastUpdate = Date.parse(ticket.lastUpdateAt ?? ticket.statusSince);
    if (reached(lastUpdate + ticket.estimateMin * 60_000 + 1)) {
      gaps.push({ ticketId: ticket.id, title: taskTitle(ticket), since: new Date(lastUpdate).toISOString(), estimateMin: ticket.estimateMin });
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
  progress: { percent: 0, doneMin: 0, totalMin: 0, segments: [] },
  tickets: [],
  issues: [],
};
