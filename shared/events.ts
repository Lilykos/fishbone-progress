import * as z from "zod";
import { QUESTION_MODES } from "./question-modes.ts";

// One line of `progress.jsonl`. The command-line tool writes these; the
// dashboard reducer reads them. `v` lets later versions change a shape without
// misreading old files. Which folder holds it is set up per repo.
export const PROGRESS_FILE_NAME = "progress.jsonl";
// Present once someone has opened the Progress panel for this worktree.
export const PANEL_OPENED_NAME = "progress-panel-opened";
export const EVENT_VERSION = 1;

// The most an answer's own words may add (#47): enough for a sentence, short
// enough that the log and the agent's terminal stay readable.
export const MAX_ANSWER_CHARS = 500;

// The most a review's comment may add (#53): a sentence or two the agent can act
// on, short enough to read on the deliverable's own row.
export const MAX_REVIEW_COMMENT_CHARS = 500;

// What the owner thinks of a deliverable (#53). A deliverable with no review
// line at all is Ready to review: the default, and what logs written before this
// event already mean.
export const REVIEW_STATES = ["reviewed", "changes_requested"] as const;
export const reviewStateSchema = z.enum(REVIEW_STATES);
export type ReviewState = z.infer<typeof reviewStateSchema>;

export const TICKET_STATUSES = ["not_started", "working", "blocked", "done", "skipped"] as const;
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

const text = z.string().trim().min(1);
const minutes = z.number().int().positive().max(100_000);

// A ticket's size in story points (#230): relative size, not hours. The rubric is
// in docs/workflow.md. Minutes that older agents typed convert by the buckets below.
export const POINT_SIZES = [1, 2, 3, 5, 8] as const;
export type PointSize = (typeof POINT_SIZES)[number];
const points = z.literal(POINT_SIZES);
// The default size of a ticket that has none, and of a ticket whose minutes are unknown.
export const DEFAULT_POINTS: PointSize = 2;

// An old `--estimate` in minutes, sized by the buckets: at most 15m is 1 point, 45m 2,
// 90m 3, 180m 5, more is 8. An edge belongs to the smaller size.
export function pointsForMinutes(minutes: number): PointSize {
  if (minutes <= 15) return 1;
  if (minutes <= 45) return 2;
  if (minutes <= 90) return 3;
  if (minutes <= 180) return 5;
  return 8;
}
// `by` is the Orca agent that wrote the event, absent when run outside Orca.
const base = { v: z.literal(EVENT_VERSION), ts: z.iso.datetime(), by: text.optional() };

export const questionOptionSchema = z.object({
  letter: z.string().regex(/^[A-Z]$/),
  label: text,
  consequence: text.optional(),
});
export type QuestionOption = z.infer<typeof questionOptionSchema>;

const httpUrl = z.url().refine((value) => /^https?:\/\//i.test(value), "Use an HTTP or HTTPS URL");

// Something attached to a question: a local path or a web link.
export const fileLinkSchema = z
  .object({ path: text.optional(), url: httpUrl.optional(), label: text.optional() })
  .refine((file) => Boolean(file.path) !== Boolean(file.url), "Give a path or a URL");
export type FileLink = z.infer<typeof fileLinkSchema>;

export const DELIVERABLE_KINDS = ["file", "folder", "report", "screenshot", "link"] as const;

export const eventSchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("run.start"),
    title: text,
    subtitle: text.optional(),
    itemLabel: text.optional(),
  }),
  // Fixes a run's title or subtitle without replacing the run (#90). Additive:
  // an older log has none, and a reader older than this reports one line it
  // can't use while loading the rest. An empty subtitle clears it.
  z.object({
    ...base,
    type: z.literal("run.update"),
    title: text.optional(),
    subtitle: z.string().trim().optional(),
  }),
  // Closes the run. Nothing more is recorded on it; new work needs `run.start`.
  z.object({ ...base, type: z.literal("run.finish"), outcome: text }),
  z.object({
    ...base,
    type: z.literal("ticket.add"),
    id: text,
    title: text,
    // Story points (#230). `estimateMin` is what older logs say and stays valid.
    points: points.optional(),
    estimateMin: minutes.optional(),
    status: ticketStatusSchema.optional(),
    stage: text.optional(),
    // Another ticket in the run this one can't start until it's done.
    waitsFor: text.optional(),
    // Where the ticket is written up: a spec file or an issue link.
    source: fileLinkSchema.optional(),
  }),
  z.object({
    ...base,
    type: z.literal("ticket.update"),
    id: text,
    title: text.optional(),
    points: points.optional(),
    estimateMin: minutes.optional(),
    status: ticketStatusSchema.optional(),
    // The step inside the ticket, like "Build" or "Fixes". Empty clears it.
    stage: z.string().trim().optional(),
    note: z.string().trim().optional(),
    // Empty clears it.
    waitsFor: z.string().trim().optional(),
    // Empty clears it.
    source: z.union([fileLinkSchema, z.literal("")]).optional(),
  }),
  // The session working on the ticket, recorded by that session itself (#74).
  // `workspaceId` is the Orca workspace it works in; `path` is its worktree,
  // for a session outside Orca or a workspace Orca no longer lists. Later
  // updates never move it; only another claim does.
  //
  // `agentKind` and `nativeAgentId` are the additive answer to #96: Orca's
  // plugin API reports a live agent by the id its own harness uses (Claude's
  // CLAUDE_CODE_SESSION_ID, Pi's session file), never by the Orca session id
  // `by` carries. A reader older than #96 drops the two fields and still reads
  // the claim, which is why they are fields and not a new event.
  z.object({
    ...base,
    type: z.literal("ticket.claim"),
    id: text,
    workspaceId: text.optional(),
    path: text.optional(),
    // Which agent works it: Orca's kind (`claude`, `codex`, `pi`, ...).
    agentKind: text.optional(),
    // The agent's own resumable session id, when its environment has one.
    nativeAgentId: text.optional(),
    // #168: Orca's terminal handle, for a claim made with no session id: a terminal
    // agent is started with its handle, but its session id only once it reports.
    // Additive and optional, so an older reader keeps the claim's other fields.
    terminalId: text.optional(),
  }),
  // #285: the owner fields a claim recorded without, filled in by the same session
  // through its next command when Orca answers late. It fills only what the claim
  // lacks, and moves nothing else: no status, stage, time or history. A reader
  // older than this one reports the line and keeps the rest of the log.
  z.object({
    ...base,
    type: z.literal("ticket.owner"),
    id: text,
    workspaceId: text.optional(),
    path: text.optional(),
    agentKind: text.optional(),
    nativeAgentId: text.optional(),
  }),
  z.object({ ...base, type: z.literal("ticket.remove"), id: text }),
  // A blocker that is not a ticket status, like a failing external service.
  z.object({ ...base, type: z.literal("stuck.set"), id: text, reason: text, ticket: text.optional() }),
  z.object({ ...base, type: z.literal("stuck.clear"), id: text }),
  // The agent asks and recommends an option. `mode` is the question mode when
  // asked; without it (0.3.0 to 1.3.x) the agent built nothing before the
  // answer, like "work-around". `big` says why the question holds even in
  // "keep-building" mode. Questions from before 0.3.0 carry `default`, the
  // option the agent carried on with unless it `waits`.
  z.object({
    ...base,
    type: z.literal("question.ask"),
    id: text,
    title: text,
    question: text,
    options: z.array(questionOptionSchema).max(26).optional(),
    // The agent's pick: an option letter, or a word such as "Looks right" when there are no options.
    recommend: text.optional(),
    mode: z.enum(QUESTION_MODES).optional(),
    big: text.optional(),
    default: text.optional(),
    waits: z.boolean().optional(),
    background: text.optional(),
    files: z.array(fileLinkSchema).optional(),
    raisedBy: text.optional(),
    // The ticket this question came up on.
    ticket: text.optional(),
    // #54 fix 2: who asked, recorded the way `ticket claim` records an owner
    // (#96) — Orca's workspace id and its path, the agent kind, and the agent's
    // own resumable session id when its environment publishes one. `by` alone is
    // Orca's session id, which `agents.list` never reports, so a question written
    // before these fields has no way to find its asker. Additive and optional:
    // an older Progress loads a newer log, and the panel reads a question without
    // them as one it can't place rather than guessing another agent.
    byWorkspaceId: text.optional(),
    byPath: text.optional(),
    byAgentKind: text.optional(),
    byNativeAgentId: text.optional(),
    // Orca's terminal handle, for an asker that has no session id of its own: a
    // terminal agent is given its session id only once it reports, which is after
    // the process started, so ORCA_AGENT_SESSION_ID is not in its environment
    // (#155). The handle is set there from the start, and `agents.list` reports it
    // as the row's terminal, which is the id an answer is typed into.
    byTerminalId: text.optional(),
  }),
  z.object({
    ...base,
    type: z.literal("question.answer"),
    id: text,
    choice: text,
    // The user's own words, quoted under the answer.
    words: text.optional(),
    // True when the agent had to undo work built on another option.
    changedCourse: z.boolean().optional(),
    // Who recorded it: "panel" is the user's own click in Orca (#47). The
    // agent's command, and every log written before #47, leaves it out; the
    // reader takes that as the agent. An optional field, not a new event, so
    // a 1.0.0 reader keeps loading the file instead of reporting a bad line.
    source: z.enum(["panel", "agent"]).optional(),
  }),
  z.object({
    ...base,
    type: z.literal("question.update"),
    id: text,
    question: text.optional(),
    background: text.optional(),
    files: z.array(fileLinkSchema).optional(),
    recommend: text.optional(),
    // How typing the recorded answer into the asking agent's terminal went
    // (#47). "accepted" is Orca taking the text, never the agent acting on it.
    // An optional field, not a new event, so older readers ignore it.
    delivery: z.object({ state: z.enum(["accepted", "failed"]), reason: text.optional() }).optional(),
  }),
  z.object({ ...base, type: z.literal("question.remove"), id: text }),
  // `path` is relative to the worktree root, or absolute: a file recorded from
  // outside that worktree is copied into the dashboard's own attachments and
  // recorded by the copy's path.
  z
    .object({
      ...base,
      type: z.literal("deliverable.add"),
      id: text,
      title: text,
      path: text.optional(),
      url: httpUrl.optional(),
      ticket: text.optional(),
      kind: z.enum(DELIVERABLE_KINDS).optional(),
    })
    .refine((event) => Boolean(event.path) !== Boolean(event.url), "A deliverable has a path or a URL"),
  // The owner's review of a deliverable (#53). Additive: an older log has none,
  // and a reader older than this reports one line it can't use while loading the
  // rest. `by` is left out when the panel records it, which is the owner's own
  // review; a session names itself only if it writes the line itself.
  z.object({
    ...base,
    type: z.literal("deliverable.review"),
    id: text,
    state: reviewStateSchema,
    // What should change, from a changes request. The field is optional so the
    // saved format stays tolerant, but the panel only ever writes one with
    // Changes requested (#53 fix round 1, F5).
    comment: z.string().trim().min(1).max(MAX_REVIEW_COMMENT_CHARS).optional(),
  }),
  // Where a recorded deliverable lives now: a report recorded from
  // another worktree is copied into the dashboard's own attachments, and a log
  // written before that keeps its own path until `deliverable import` copies
  // it. Additive: an older reader reports one line it can't use while loading
  // the rest, and nothing else in the run changes.
  z
    .object({ ...base, type: z.literal("deliverable.update"), id: text, path: text.optional(), title: text.optional() })
    .refine((event) => event.path !== undefined || event.title !== undefined, "A deliverable update changes its path or title"),
  z.object({ ...base, type: z.literal("deliverable.remove"), id: text }),
  z.object({ ...base, type: z.literal("activity.add"), id: text, text, ticket: text.optional() }),
  z.object({ ...base, type: z.literal("activity.update"), id: text, text }),
  z.object({ ...base, type: z.literal("activity.remove"), id: text }),
  // One line at the top saying what the agent is doing right now.
  z.object({ ...base, type: z.literal("ticker.set"), text }),
  z.object({ ...base, type: z.literal("ticker.clear") }),
]);

export type ProgressEvent = z.infer<typeof eventSchema>;
