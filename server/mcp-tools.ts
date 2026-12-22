import * as z from "zod";
import { DELIVERABLE_KINDS, POINT_SIZES, TICKET_STATUSES } from "../shared/events.ts";

type Flags = Record<string, string | number | string[] | undefined>;
type Tool = { name: string; description: string; inputSchema: z.ZodObject; toArgs(input: unknown): string[] };

const dashboard = z.string().min(1).optional().describe("Coordinator's worktree path when recording from another worktree");
const ticket = z.string().describe("Ticket id, such as T03");
const ticketFields = {
  points: z.literal(POINT_SIZES).optional(),
  estimateMinutes: z.number().int().optional().describe("Legacy estimate. Prefer points and supply only one size."),
  status: z.enum(TICKET_STATUSES).optional(),
  stage: z.string().optional(),
  waitsFor: ticket.optional(),
  source: z.string().optional().describe("Spec file or issue URL"),
};

function fields<S extends z.ZodRawShape>(shape: S) {
  return z.strictObject({ ...shape, dashboard });
}

function tool<T extends z.ZodObject>(name: string, description: string, inputSchema: T, args: (value: z.output<T>) => string[]): Tool {
  return { name, description, inputSchema, toArgs: (input) => args(inputSchema.parse(input)) };
}

// Keep flag values attached and positionals after --. A title like "--replace"
// must never change how a command runs.
function argv(command: string, positionals: string[], flags: Flags): string[] {
  const options = Object.entries(flags).flatMap(([name, value]) =>
    value === undefined ? [] : [value].flat().map((entry) => `--${name}=${entry}`),
  );
  return [...command.split(" "), ...options, "--", ...positionals];
}

const ticketOptions = fields(ticketFields);
function ticketFlags({ waitsFor, estimateMinutes, ...rest }: z.output<typeof ticketOptions>) {
  return { ...rest, estimate: estimateMinutes, "waits-for": waitsFor };
}

// Require a known command first. Leading global flags could otherwise hide
// install-launcher, uninstall or a recursive mcp invocation from the check.
const dashboardCommands = new Set([
  "start", "finish", "show", "recap", "ticket", "question", "deliverable", "activity", "ticker", "stuck", "run",
  "help", "--help", "-h", "version", "--version", "-V",
]);

export const progressTools: readonly Tool[] = [
  tool("progress_show", "Read the current run before starting or resuming work.", fields({}),
    ({ dashboard }) => argv("show", [], { dashboard })),
  tool("progress_start", "Start a new run after the previous run has finished.", fields({ title: z.string() }),
    ({ title, dashboard }) => argv("start", [title], { dashboard })),
  tool("progress_ticket_add", "Add an unnumbered task with its points, source and optional dependency.",
    ticketOptions.extend({ title: z.string() }),
    ({ title, ...rest }) => argv("ticket add", [title], ticketFlags(rest))),
  tool("progress_ticket_claim", "Claim work as the current agent. Reviewers use stage Review.",
    fields({
      id: ticket, stage: z.string().optional(),
      orcaSessionId: z.string().optional().describe("Pass your own ORCA_AGENT_SESSION_ID from your shell or your Orca dispatch when MCP lacks session identity. Never guess another agent's ID."),
    }),
    ({ id, orcaSessionId, ...flags }) => argv("ticket claim", [id], { ...flags, "orca-session-id": orcaSessionId })),
  tool("progress_ticket_update", "Change a task's stage, status, size, dependency or other details.",
    ticketOptions.extend({ id: ticket, title: z.string().optional(), note: z.string().optional() }),
    ({ id, title, note, ...rest }) => argv("ticket update", [id], { ...ticketFlags(rest), title, note })),
  tool("progress_question_ask", "Ask a question and follow the returned question mode. Record the reply with progress_question_answer.",
    fields({
      title: z.string(), question: z.string(), recommend: z.string(), ticket: ticket.optional(),
      options: z.array(z.strictObject({ letter: z.string(), label: z.string(), consequence: z.string() })).optional(),
      big: z.string().optional().describe("For a big question, the reason it qualifies"),
      background: z.string().optional(), raisedBy: z.string().optional(),
      files: z.array(z.strictObject({ target: z.string(), label: z.string().optional() })).optional(),
    }),
    ({ title, question, options, files, raisedBy, ...rest }) => argv("question ask", [title, question], {
      ...rest, "raised-by": raisedBy,
      option: options?.map(({ letter, label, consequence }) => `${letter}=${label} | ${consequence}`),
      file: files?.map(({ target, label }) => label ? `${target}=${label}` : target),
    })),
  tool("progress_question_answer", "Record the user's answer or confirm an answer already recorded in the panel.",
    fields({ id: z.string().describe("Question id, such as Q1"), choice: z.string(), words: z.string().optional() }),
    ({ id, choice, ...flags }) => argv("question answer", [id, choice], flags)),
  tool("progress_deliverable_add", "Attach a file, folder or link for review on a task.",
    fields({ title: z.string(), target: z.string(), ticket: ticket.optional(), kind: z.enum(DELIVERABLE_KINDS).optional() }),
    ({ title, target, ...flags }) => argv("deliverable add", [title, target], flags)),
  tool("progress_activity_add", "Record a milestone on a task.", fields({ text: z.string(), ticket: ticket.optional() }),
    ({ text, ...flags }) => argv("activity add", [text], flags)),
  tool("progress_ticker", "Display a temporary status until the next activity or update.", fields({ text: z.string() }),
    ({ text, ...flags }) => argv("ticker set", [text], flags)),
  tool("progress_finish", "Finish the run when tasks and questions are settled and blockers are clear.", fields({ outcome: z.string() }),
    ({ outcome, ...flags }) => argv("finish", [outcome], flags)),
  tool("fishbone_progress", "Run other dashboard commands, such as recap or stuck clear. Pass one argument per item and use dashboard for the worktree.",
    fields({ args: z.array(z.string()).min(1) }),
    ({ args, dashboard }) => {
      if (!dashboardCommands.has(args[0]!)) throw new Error("Expected a dashboard command, help or version.");
      for (const arg of args) {
        if (arg === "--") break;
        if (arg === "--dashboard" || arg.startsWith("--dashboard=")) throw new Error("Use the dashboard field for the worktree.");
      }
      return dashboard === undefined ? args : [`--dashboard=${dashboard}`, ...args];
    }),
];
