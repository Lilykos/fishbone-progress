// The command agents run to record progress. Each command appends one event
// to the worktree's progress file and prints what it recorded.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isSettled, type Dashboard, type Deliverable, type NextIds, type Question, type Ticket } from "../shared/dashboard.ts";
import { DEFAULT_POINTS, DELIVERABLE_KINDS, MAX_ANSWER_CHARS, POINT_SIZES, pointsForMinutes, TICKET_STATUSES, type FileLink, type PointSize, type ProgressEvent } from "../shared/events.ts";
import { QUESTION_MODE_RULES, type QuestionMode } from "../shared/question-modes.ts";
import { appendProgress, InvalidEvent, MAX_RUNS, readLatestRun, readProgress, readRun, readRuns, recordRepairUnavailable, repairUnavailable, type EventDraft } from "./progress-file.ts";
import { canonicalForCompare, dashboardRoot, expandHome, findRoot, hasGitEntry, isInside, outside, progressRoot, rootedPath, subagentCheckoutOf } from "./paths.ts";

export { dashboardRoot } from "./paths.ts";
import { installLauncher } from "./launcher.ts";
import { removeSetup } from "./remove.ts";
import { findStore, saveRunCopy } from "./store.ts";
import { runProgramResult } from "./system.ts";
import { copyIntoAttachments, type CopyResult, MAX_SNAPSHOT_BYTES, resolveRecordedFile, snapshotName, snapshotNameFor } from "./snapshot.ts";
import { type ExpectedFile } from "./safe-open.ts";
import { readQuestionMode } from "./question-mode.ts";
import { dashboardText, recapText } from "../shared/show.ts";
import { formatBytes, formatClock, formatPoints, oneLine } from "../shared/format.ts";
import { imageMimeType } from "../shared/attachments.ts";
import { ITEM_LABEL, stripSelfNumber } from "../shared/task.ts";
import { messageOf } from "../client/errors.ts";

// Where Orca's CLI says a session is (#96): the workspace id `agents.list`
// takes, the worktree path it encodes when it names one, and the agent kind.
export interface AgentPlacement {
  workspaceId?: string;
  path?: string;
  agentKind?: string;
}

// How long the claim's one lookup may take. A CLI that doesn't answer is no
// answer, exactly like one that isn't installed.
// #279: one lookup can race the agent's launch, when Orca has not listed the
// session yet, so a claim retries it. Each retry waits one of the pauses first
// (three retries, four lookups at most).
// #285: on a busy machine Orca answers later. With 22 agents running, `orca agent
// show` took 1.06 to 3.49 s and `orca status` 1.1 to 2.2 s, so the 2 s limit of
// #279 gave up on answers Orca still gave, and a claim recorded no agent. A lookup
// now gets 8 s, more than twice the slowest measured answer, and a claim gets a
// 17 s budget. A retry starts only if its pause and one more full lookup fit in
// the budget: a lookup that answers in 0.4 s and never finds the owner gets four
// lookups (3.55 s), and one that hangs gets two (8 s + 0.5 s pause + 8 s = 16.5 s);
// a third would end at 25.15 s, past the budget. The claim runs once per ticket, so
// seconds cost far less than the owner.
// #293: total claim latency is the sum of two independently bounded phases —
// this lookup budget, then the append lock's 10 s wait (LOCK_WAIT_MS in
// lock.ts), which starts only after the lookup ends: at most 27 s worst case,
// typically the one measured answer. The repair lookup below is a single
// bounded call, and a kind-less answer settles it for the session so later
// commands pay neither phase for a repair that can never land.
// Exported for tests.
export const AGENT_SHOW_TIMEOUT_MS = 8_000;
const AGENT_SHOW_RETRY_PAUSES_MS = [500, 650, 800];
// Exported for tests.
export const AGENT_SHOW_BUDGET_MS = 17_000;

// The environment each agent harness sets for its own resumable session id —
// the id Orca's plugin API reports as a live agent's session (#96). Pi publishes
// none: its session is a file only Pi knows, which is why a claim also records
// the workspace and kind.
const NATIVE_SESSION_ENV: Record<string, string> = {
  claude: "CLAUDE_CODE_SESSION_ID",
  codex: "CODEX_SESSION_ID",
  opencode: "OPENCODE_SESSION_ID",
};

// The agent's own session id, when this environment has one. Only a kind we know
// reads a variable: with no lookup answer the kind is unknown, and guessing among
// three variables could record another agent's id (#96 F5). Every Orca Claude
// chat also carries `CLAUDE_CODE_CHILD_SESSION=1` and its `CLAUDE_CODE_SESSION_ID`
// is exactly the session Orca's plugin API reports, so that flag suppresses
// nothing (#96 N2).
function nativeAgentIdOf(agentKind: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const name = agentKind ? NATIVE_SESSION_ENV[agentKind.trim().toLowerCase()] : undefined;
  if (!name) return undefined;
  return env[name]?.trim() || undefined;
}

// Who a session is, recorded the way both `ticket claim` (#96) and `question ask`
// (#54 fix 2) need it: Orca's workspace id and path, the agent kind, and the
// agent's own resumable session id when its environment publishes one. Orca's
// plugin API reports agents by that last id, never by the Orca session id, so
// this record is what lets the panel find the agent at all.
function ownerOf(input: {
  cwd: string;
  root: string;
  agentCwd?: string;
  workspace?: { id?: string; path?: string };
  agentPlace?: AgentPlacement | null;
}): { workspaceId?: string; path?: string; agentKind?: string; nativeAgentId?: string } {
  // The session's own workspace, which is not the checkout it ran the command in
  // when the log belongs to another worktree. When Orca names the workspace but
  // no path, the directory the command ran in counts only if it is inside that
  // workspace; outside Orca the log's own worktree is the honest answer.
  //
  // Orca's environment usually names no workspace at all for an agent chat, so
  // where its CLI answers, that answer is the workspace (#96). Its path counts
  // only for that same workspace: naming another worktree's path would be worse
  // than naming none.
  const workspaceId = input.workspace?.id ?? input.agentPlace?.workspaceId;
  const sameWorkspace = Boolean(input.agentPlace?.workspaceId) && input.agentPlace?.workspaceId === workspaceId;
  // #163: a Claude Code subagent inherits its coordinator's Orca environment, so
  // the workspace path and session below are the coordinator's. The checkout it
  // runs in is where the work is, so that is the path a claim records.
  const path =
    subagentCheckoutOf(input.cwd) ??
    input.workspace?.path ??
    sessionWorkspace(input.cwd, input.agentCwd) ??
    (sameWorkspace ? input.agentPlace?.path : undefined) ??
    // #90: with --dashboard, `root` is the coordinator's log, not where this
    // agent is, so the fallback path is the command's own worktree.
    (workspaceId ? undefined : findRoot(input.cwd));
  const agentKind = input.agentPlace?.agentKind;
  return { workspaceId, path, agentKind, nativeAgentId: nativeAgentIdOf(agentKind) };
}

// What `orca agent show <session> --json` says about a session, in the shape the
// claim records. A worktree's id carries its path after "::"; a folder's does
// not, and Orca's workspace list names its path instead.
// Exported for tests.
export function placementOf(shown: unknown): AgentPlacement | null {
  const places = (shown as { result?: { places?: unknown[] } } | null)?.result?.places;
  if (!Array.isArray(places) || !places.length) return null;
  // This computer's place is the one a fishbone Progress workspace runs on; a session only
  // on another host names a workspace id this plugin can't read, so it is no
  // answer at all (#96 F4).
  const local = places.filter((place) => {
    const host = (place as { hostId?: unknown } | null)?.hostId;
    return host === undefined || host === null || host === "local";
  });
  if (!local.length) return null;
  const place = local[0] as { worktreeId?: unknown; agent?: unknown };
  // The claim's schema refuses an empty string, so every field is either a real
  // value or left out.
  const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const worktreeId = textOf(place.worktreeId);
  const at = worktreeId ? worktreeId.indexOf("::") : -1;
  return {
    workspaceId: worktreeId,
    path: at >= 0 ? textOf(worktreeId!.slice(at + 2)) : undefined,
    agentKind: textOf(place.agent),
  };
}

// One bounded call to Orca's own CLI, the one every Orca agent has. Anything it
// can't answer is null: the claim then records what it recorded before (#96).
async function lookupAgentPlacement(sessionId: string): Promise<AgentPlacement | null> {
  const command = process.env.ORCA_CLI_COMMAND?.trim() || "orca";
  try {
    // #297: through the shared runner now; the bounds are unchanged (8 s,
    // 256 KiB) and anything but a clean JSON answer is still no answer.
    const { code, stdout } = await runProgramResult(command, ["agent", "show", sessionId, "--json"], {
      timeout: AGENT_SHOW_TIMEOUT_MS,
      maxBuffer: 256 * 1024,
    });
    if (code !== 0) return null;
    return placementOf(JSON.parse(stdout));
  } catch {
    return null;
  }
}

// #279: the claim's lookup, retried while Orca has not listed the session yet.
// A placement ends the retries; a null answer or a failure is retried. Time is
// read and waited through the options' seams, so a test never waits.
async function lookupAgentPlacementWithRetries(sessionId: string, options: CliOptions): Promise<AgentPlacement | null> {
  const lookup = options.agentShow!;
  const clock = options.monotonicMs ?? (() => performance.now());
  const pause = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const started = clock();
  for (let retry = 0; ; retry += 1) {
    try {
      const place = await lookup(sessionId);
      if (place) return place;
    } catch {
      // A lookup that throws is the same as one with no answer.
    }
    const wait = AGENT_SHOW_RETRY_PAUSES_MS[retry];
    if (wait === undefined || clock() - started + wait + AGENT_SHOW_TIMEOUT_MS > AGENT_SHOW_BUDGET_MS) return null;
    await pause(wait);
  }
}

// #285: a repair's one lookup. The launch race the claim's retries cover is over
// by the time a later command runs, so one answer is asked for, and a failed or
// missing answer is no answer.
async function lookupAgentPlacementOnce(sessionId: string, options: CliOptions): Promise<AgentPlacement | null> {
  try {
    return (await options.agentShow!(sessionId)) ?? null;
  } catch {
    return null;
  }
}

// #285: the tickets a claim made by this session left without an agent: this
// session claimed them, they are still open, and the claim came from a session
// rather than a terminal. Nothing else qualifies, so a normal command finds none
// and looks nothing up. A finished run records nothing more, so it has none either.
function unownedClaims(dashboard: Dashboard, session: string | undefined): Ticket[] {
  if (!session || dashboard.run?.finished) return [];
  return dashboard.tickets.filter((ticket) => {
    const owner = ticket.owner;
    return owner?.claimed === true && owner.agentId === session && !owner.agentKind && !owner.terminalId;
  });
}

// The `ticket.owner` events that fill what those claims lack, from the owner Orca
// gave this session. Only an answer that names the agent's kind repairs anything:
// without it the claim would stay unowned and be repaired again on every command.
// Each event carries only the fields its claim lacks, so a claim's own workspace or
// path is never rewritten.
function ownerRepairs(dashboard: Dashboard, session: string | undefined, owner: ReturnType<typeof ownerOf>): EventDraft[] {
  if (!owner.agentKind) return [];
  const found = { workspaceId: owner.workspaceId, path: owner.path, agentKind: owner.agentKind, nativeAgentId: owner.nativeAgentId };
  return unownedClaims(dashboard, session).flatMap((ticket) => {
    const missing = Object.fromEntries(
      Object.entries(found).filter(([key, value]) => value !== undefined && ticket.owner?.[key as keyof typeof found] === undefined),
    );
    return Object.keys(missing).length ? [{ type: "ticket.owner" as const, id: ticket.id, ...missing }] : [];
  });
}

// Exported for tests.
export interface CliOptions {
  cwd: string;
  now?: () => Date;
  out?: (line: string) => void;
  // Where usage errors go: stderr in the built command. Left out, an explicit
  // `out` sink also receives them (a caller's single capture, as the tests
  // use); with neither, `runCli` sends them to console.error.
  err?: (line: string) => void;
  // The Orca agent running the command, recorded on each event it writes.
  agentId?: string;
  // The terminal it runs in, when Orca names one: the only identity a terminal
  // agent has before it reports, and what `question ask` records as its asker
  // (#155).
  terminalHandle?: string;
  agentCwd?: string;
  // The dashboard to record on (#90), from --dashboard or
  // FISHBONE_PROGRESS_DASHBOARD: a worker can record on the coordinator's
  // dashboard from its own worktree, and its claim still records its own path.
  dashboard?: string;
  // The Orca workspace that session works in, for `ticket claim` (#74): its id
  // and, when Orca names it, its path.
  workspace?: { id?: string; path?: string };
  // Where Orca says the session is, for `ticket claim` (#96). Left out, nothing
  // is looked up; the command's own entry point passes Orca's CLI.
  agentShow?: (sessionId: string) => Promise<AgentPlacement | null>;
  // #279: the clock and pause the lookup's retries use. The defaults are the
  // real time and a real timer; a test passes a fake pair and never waits.
  monotonicMs?: () => number;
  sleep?: (ms: number) => Promise<void>;
  // The command's name, which usage lines and suggested commands show.
  program?: ProgramName;
  // Who is answering, for the panel's worker (#47). An agent's command leaves
  // this out, and its answer is the agent's.
  answerFrom?: AnswerFrom;
}

class UsageError extends Error {}

interface State {
  dashboard: Dashboard;
  nextIds: NextIds;
}

interface Command {
  usage: string;
  summary: string;
  // #285: false for a command that can return no event (an unchanged answer, a
  // copy-only import). Whether it returns one is known only after it runs, and
  // the owner lookup must come before the lock, so these never repair.
  repairsOwner?: false;
  options?: Record<string, { type: "string" | "boolean"; multiple?: boolean }>;
  run(args: {
    positionals: string[];
    values: Record<string, string | boolean | Array<string | boolean> | undefined>;
    state: State;
    cwd: string;
    root: string;
    mode: QuestionMode;
    // "panel" only from the panel's worker; an agent's command is "agent".
    from: AnswerFrom;
    // The Orca session running the command, when one is (#74).
    session?: string;
    // The terminal it runs in, when Orca names one (#155).
    terminalHandle?: string;
    // The workspace directory Orca started that session in, when it is known.
    agentCwd?: string;
    // The workspace that session works in, when Orca names it (#74).
    workspace?: { id?: string; path?: string };
    // Where Orca's CLI says that session is (#96), when it answered.
    agentPlace?: AgentPlacement | null;
  }): { event: EventDraft | EventDraft[] | null; message: string } | Promise<{ event: EventDraft | EventDraft[] | null; message: string }>;
}

// A command that repairs what a finished run recorded still works: it changes
// no run's history, so it is not new work in a closed run.
interface RecordCommand extends Command {
  allowedWhenFinished?: boolean;
}

// The command is `fishbone-progress`, its only name.
export const PROGRAM_NAMES = ["fishbone-progress"] as const;
export type ProgramName = (typeof PROGRAM_NAMES)[number];
let USAGE_NAME: ProgramName = "fishbone-progress";

export function programName(): ProgramName {
  return "fishbone-progress";
}

// The dashboard the coordinator passed in the environment (#90), when it did.
// Exported for tests.
export function dashboardFromEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.FISHBONE_PROGRESS_DASHBOARD?.trim() || undefined;
}

// The one global flag: --dashboard <path>, before or after the command. It is
// taken out here so every command takes it without declaring it again.
const COMMAND_WORDS = new Set([
  "start",
  "finish",
  "show",
  "recap",
  "mcp",
  "ticket",
  "question",
  "deliverable",
  "activity",
  "ticker",
  "stuck",
  "run",
  "install-launcher",
  "uninstall",
  "help",
  "version",
  "--help",
  "-h",
  "--version",
  "-V",
]);

function takeDashboard(argv: string[]): { argv: string[]; dashboard?: string } {
  const rest: string[] = [];
  let dashboard: string | undefined;
  let seenCommandWord = false;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;
    if (argument === "--dashboard") {
      const value = argv[++index];
      // Before any command word, a bare command word as the value is the
      // command with its path forgotten (`--dashboard ticket claim T01`):
      // say so instead of swallowing the command and reporting the rest as
      // unknown. The `--dashboard=<path>` form always names a path.
      if (!value?.trim() || (!seenCommandWord && COMMAND_WORDS.has(value.trim())))
        throw new UsageError("--dashboard needs a worktree path (or use FISHBONE_PROGRESS_DASHBOARD).");
      dashboard = value;
    } else if (argument.startsWith("--dashboard=")) {
      dashboard = argument.slice("--dashboard=".length);
      if (!dashboard.trim()) throw new UsageError("--dashboard needs a worktree path (or use FISHBONE_PROGRESS_DASHBOARD).");
    } else if (argument === "--") {
      // After --, nothing is a flag; the command's own parser decides.
      rest.push(...argv.slice(index));
      break;
    } else {
      seenCommandWord = true;
      rest.push(argument);
    }
  }
  return { argv: rest, dashboard };
}

// The named dashboard has to be somewhere the fishbone Progress panel could ever
// look: an existing folder with a git root or a fishbone Progress log already. A typo is a
// refused command, not a brand-new dashboard nobody sees (#90 fix round 1).
function dashboardTarget(options: CliOptions, dashboard: string, fromEnv: boolean): string {
  const source = fromEnv ? "FISHBONE_PROGRESS_DASHBOARD" : "--dashboard";
  const hint = fromEnv
    ? " Unset FISHBONE_PROGRESS_DASHBOARD or pass --dashboard to choose another."
    : ' Pass the coordinator\'s worktree path as --dashboard "<path>".';
  let root: string;
  try {
    root = dashboardRoot(options.cwd, dashboard)!;
  } catch (error) {
    throw new UsageError(`${messageOf(error)}${hint}`);
  }
  const store = findStore(root);
  if (!hasGitEntry(root) && !existsSync(store.directory)) {
    throw new UsageError(
      `Refusing ${source} "${dashboard}": there is no worktree or fishbone Progress dashboard at "${root}". A log there would be written to ${store.shown}, where the fishbone Progress panel never looks. Give the coordinator's Orca worktree path.${hint}`,
    );
  }
  return root;
}

function modeLine(mode: QuestionMode): string {
  return `Question mode: ${QUESTION_MODE_RULES[mode].label}, set by the user in Orca's Settings. For each question, do what "question ask" prints.`;
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new UsageError(`Missing ${name}.`);
  return value.trim();
}

function minutesOption(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new UsageError(`--${name} must be a whole number of minutes, like 90.`);
  return number;
}

// A ticket's size in story points (#230). Anything else is refused with the sizes listed.
function pointsOption(value: unknown): PointSize | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!(POINT_SIZES as readonly number[]).includes(number)) {
    throw new UsageError(`--points must be one of ${POINT_SIZES.join(", ")}, the story points for a ticket's size (got ${String(value)}).`);
  }
  return number as PointSize;
}

// The size a ticket gets from the flags of `ticket add` or `ticket update` (#230):
// `--points` as given, `--estimate` in minutes by the buckets, or nothing. Both at once is refused.
function sizeOptions(values: { points?: unknown; estimate?: unknown }): { points?: PointSize; estimateMin?: number } {
  const points = pointsOption(values.points);
  const estimateMin = minutesOption(values.estimate, "estimate");
  if (points !== undefined && estimateMin !== undefined) throw new UsageError("Pass --points or --estimate, not both.");
  return { points, estimateMin };
}

// What `--estimate` said and what it became, so the user sees the conversion (#230).
function estimateNote(estimateMin: number | undefined): string {
  if (estimateMin === undefined) return "";
  const points = pointsForMinutes(estimateMin);
  return `. Note: --estimate is the old way; sized ${formatPoints(points)} (from ${estimateMin}m)`;
}

function statusOption(value: unknown) {
  if (value === undefined) return undefined;
  const status = String(value).replace(/-/g, "_");
  if (!(TICKET_STATUSES as readonly string[]).includes(status)) {
    throw new UsageError(`--status must be one of: ${TICKET_STATUSES.join(", ")}.`);
  }
  return status as (typeof TICKET_STATUSES)[number];
}

function stringOption(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function listOption(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

// "A=Even out the spacing | Cards look balanced" → letter, label, consequence.
function parseOption(raw: string) {
  const match = /^\s*([A-Za-z])\s*=\s*(.+)$/.exec(raw);
  if (!match) throw new UsageError(`--option must look like "A=<label> | <consequence>", got "${raw}".`);
  const [label, ...rest] = match[2]!.split("|").map((part) => part.trim());
  if (!label) throw new UsageError(`--option ${match[1]!.toUpperCase()} needs a label.`);
  return { letter: match[1]!.toUpperCase(), label, consequence: rest.join(" | ") || undefined };
}

const URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;

// "path/to/file.png=Before and after" → root-relative path and optional label.
// "https://example.com/?q=1=Preview" → URL and label: an "=" right after a
// query key belongs to the URL.
// The worktree the command ran in, when it sits inside the workspace Orca says
// the session works in: a session whose pane names no path still records where
// the work happens, and a command run elsewhere records nothing rather than
// naming someone else's checkout (#74, M7).
function sessionWorkspace(cwd: string, agentCwd: string | undefined): string | undefined {
  if (!agentCwd) return undefined;
  const workspace = findRoot(agentCwd);
  return isInside(workspace, resolve(cwd)) ? workspace : undefined;
}

function parseFile(raw: string, cwd: string, root: string) {
  const isUrl = URL_PATTERN.test(raw);
  let index = isUrl ? raw.lastIndexOf("=") : raw.indexOf("=");
  if (isUrl) while (index !== -1 && /[?&][^=&#]*$/.test(raw.slice(0, index))) index = raw.lastIndexOf("=", index - 1);
  const target = (index === -1 ? raw : raw.slice(0, index)).trim();
  const label = index === -1 ? undefined : raw.slice(index + 1).trim() || undefined;
  if (!target) throw new UsageError(`--file needs a path or URL, got "${raw}".`);
  if (!isUrl) return { path: rootRelative(target, cwd, root), label };
  if (!/^https?:\/\//i.test(target)) throw new UsageError("Only http(s) URLs are supported; give local files as a path.");
  return { url: target, label };
}

// The one find-by-id-or-refuse behind the activity, question and ticket
// lookups: the wanted id uppercased, the known ids listed when it is absent.
function existingById<T extends { id: string }>(collection: readonly T[], id: string | undefined, label: string, listLabel: string): T {
  const wanted = required(id, `${label} id`).toUpperCase();
  const entry = collection.find((candidate) => candidate.id.toUpperCase() === wanted);
  if (!entry) {
    const known = collection.map((candidate) => candidate.id).join(", ") || "none";
    throw new UsageError(`No ${label} ${wanted} in this run. ${listLabel}: ${known}.`);
  }
  return entry;
}

function existingActivity(state: State, id: string | undefined) {
  return existingById(state.dashboard.activity, id, "activity", "Activity");
}

function existingQuestion(state: State, id: string | undefined) {
  const { open, answered } = state.dashboard.questions;
  return existingById([...open, ...answered], id, "question", "Questions");
}

// Who recorded an answer: the user's own click in the panel, or the agent's
// command (#47).
export type AnswerFrom = "panel" | "agent";

// What recording an answer would do, decided once for both callers: the
// panel's worker and the agent's command. Nothing is appended for a repeat or a
// conflict; only "record" and "acknowledge" carry an event.
export type AnswerPlan =
  | { kind: "record"; source: AnswerFrom; choice: string; words?: string; changedCourse?: boolean; message: string }
  // The agent confirming the answer the user recorded in the panel.
  | { kind: "acknowledge"; choice: string; message: string }
  | { kind: "unchanged"; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "invalid"; message: string };

// `replace` is the panel's second, deliberate click after a conflict: it may
// replace the answer the user recorded there, never one the agent recorded.
export function planAnswer(question: Question, rawChoice: string, rawWords: string | undefined, from: AnswerFrom, options: { replace?: boolean } = {}): AnswerPlan {
  let choice = rawChoice.trim();
  if (!choice) return { kind: "invalid", message: `Missing choice: an option letter or the user's own answer.` };
  const letters = question.options.map((option) => option.letter);
  if (/^[A-Za-z]$/.test(choice)) {
    choice = choice.toUpperCase();
    if (letters.length && !letters.includes(choice)) return { kind: "invalid", message: `${question.id} has options ${letters.join(", ")}, not ${choice}.` };
  } else if (choice.length > MAX_ANSWER_CHARS) {
    return { kind: "invalid", message: `An answer is at most ${MAX_ANSWER_CHARS} characters; this one has ${choice.length}. Summarize it instead.` };
  }
  const words = rawWords?.trim() || undefined;
  if (words && words.length > MAX_ANSWER_CHARS) {
    return { kind: "invalid", message: `--words is at most ${MAX_ANSWER_CHARS} characters; this one has ${words.length}.` };
  }
  const asRecommended = choice.toLowerCase() === question.recommended.toLowerCase();
  const built = question.state === "building";
  const next = !built ? "Build it now." : asRecommended ? "Carry on with it." : `Undo the work built on your recommendation and build ${choice} before anything else.`;
  const recorded = question.answer;
  if (recorded && recorded.choice.trim().toLowerCase() === choice.trim().toLowerCase()) {
    return recorded.source === "panel" && from === "agent"
      ? { kind: "acknowledge", choice, message: `Acknowledged ${question.id}: ${choice}, which the user recorded in the panel. ${next}` }
      : { kind: "unchanged", message: `${question.id} is already answered ${recorded.choice}. Nothing new to record. ${next}` };
  }
  // A different answer never silently replaces a recorded one (#47). The panel
  // replaces its own answer only after a second, deliberate click, which its
  // worker records; an agent's command refuses and asks.
  if (recorded && (recorded.source === "panel" || from === "panel")) {
    if (from === "panel" && options.replace && recorded.source === "panel") {
      return {
        kind: "record",
        source: from,
        choice,
        words,
        changedCourse: built && !asRecommended ? true : undefined,
        message: `Replaced ${question.id}'s answer with ${choice}. ${next}`,
      };
    }
    const by = recorded.source === "panel" ? " in the panel" : "";
    return {
      kind: "conflict",
      message: `${question.id} was already answered ${recorded.choice}${by}. Recording ${choice} would contradict it, so nothing was recorded. ${from === "panel" ? "Confirm the replacement to record it." : "Ask the user which one they meant."}`,
    };
  }
  return {
    kind: "record",
    source: from,
    choice,
    words,
    changedCourse: built && !asRecommended ? true : undefined,
    message: `Answered ${question.id}: ${choice}${asRecommended ? " (as you recommended)" : ` (not your recommendation, ${question.recommended})`}. ${next}`,
  };
}

function recommendOption(recommend: string, letters: string[]): string {
  if (!letters.length) return recommend;
  if (!/^[A-Za-z]$/.test(recommend) || !letters.includes(recommend.toUpperCase())) {
    throw new UsageError(`--recommend must be one of the option letters: ${letters.join(", ")}.`);
  }
  return recommend.toUpperCase();
}

// #172: a title is stored without a leading self-number ("Ticket 03:", "T03 -"), as ticket add stores it.
function titleOption(value: unknown): string | undefined {
  const title = stringOption(value);
  return title === undefined ? undefined : stripSelfNumber(oneLine(title));
}

function existingTicket(state: State, id: string | undefined) {
  return existingById(state.dashboard.tickets, id, "ticket", "Tickets");
}

// What still has to be settled before a run can finish.
function unfinishedWork(dashboard: Dashboard): string[] {
  const label = ITEM_LABEL.toLowerCase();
  const tickets = dashboard.tickets.filter((ticket) => !isSettled(ticket));
  const flagged = dashboard.stuck.filter((item) => item.kind === "manual");
  return [
    dashboard.questions.open.length
      ? `open questions ${dashboard.questions.open.map((question) => question.id).join(", ")} (record the answer with "question answer", or withdraw with "question remove")`
      : "",
    tickets.length ? `${label}s not done or skipped: ${tickets.map((ticket) => ticket.id).join(", ")}` : "",
    flagged.length ? `flagged blockers ${flagged.map((item) => item.id).join(", ")} (clear with "stuck clear")` : "",
  ].filter(Boolean);
}

// A second agent's ordinary start must not hide work that is still in progress.
// --replace is the explicit opt-in for leaving that run; its events stay in the
// file either way. The check runs inside the append lock, so two starts at once
// cannot both pass it.
function startRefusal(dashboard: Dashboard, title: string): UsageError {
  const details = unfinishedWork(dashboard);
  const opening = details.length ? `unfinished, with ${details.join("; ")}` : "still open, but it has nothing left to do";
  const next = details.length
    ? `See what is left with "${USAGE_NAME} show", or keep working on that run and close it with "${USAGE_NAME} finish".`
    : `It only needs ${USAGE_NAME} finish "<outcome>" before you start a new run.`;
  return new UsageError(
    [
      `Can't start "${title}": the run "${dashboard.run!.title}" is ${opening}.`,
      next,
      `Only if the user wants to abandon the open run, replace it with: ${USAGE_NAME} start "${title}" --replace`,
    ].join("\n"),
  );
}

// Tickets another session added since this agent last wrote to the run, still
// to do. Nothing until the agent has written to the run: it reads `show` first.
function addedByOthers(events: ProgressEvent[], dashboard: Dashboard, agentId: string | undefined): Ticket[] {
  if (!agentId) return [];
  const since = events.findLastIndex((event) => event.by === agentId);
  if (since === -1) return [];
  const added = new Set(events.slice(since + 1).flatMap((event) => (event.type === "ticket.add" && event.by !== agentId ? [event.id] : [])));
  return dashboard.tickets.filter((ticket) => added.has(ticket.id) && !isSettled(ticket));
}

function addedByOthersText(tickets: Ticket[]): string {
  if (!tickets.length) return "";
  const label = ITEM_LABEL.toLowerCase();
  const one = tickets.length === 1;
  // Starts with a blank line, to follow the command's own output.
  return [
    "",
    "",
    `Another session added ${one ? `a ${label}` : `${tickets.length} ${label}s`} since your last update:`,
    ...tickets.map((ticket) => `  ${ticket.id}  ${stripSelfNumber(ticket.title)}`),
    `${one ? "It is" : "They are"} part of this run: work ${one ? "it" : "them"} in order after your current ${label}.`,
  ].join("\n");
}

function shown(value: unknown) {
  return typeof value === "object" ? ((value as FileLink).path ?? (value as FileLink).url) : value;
}

function clearTicker() {
  return { event: { type: "ticker.clear" as const }, message: "Ticker cleared" };
}

const commands: Record<string, RecordCommand> = {
  start: {
    usage: `start "<title>" [--replace]`,
    summary:
      "Start a new run. Earlier runs stay in the file but leave the dashboard. Refuses while a run is unfinished; pass --replace to leave that run and start over. --item-label is still accepted so old commands keep working, but it no longer changes the word: the panel and show always say Task. --subtitle is still accepted so old commands keep working, but it is ignored: a run has no subtitle.",
    // --subtitle is accepted and ignored: older instructions still pass it.
    options: { subtitle: { type: "string" }, "item-label": { type: "string" }, replace: { type: "boolean" } },
    run({ positionals, values, state, mode }) {
      const title = oneLine(required(positionals[0], "run title"));
      if (state.dashboard.run && !state.dashboard.run.finished && values.replace !== true) throw startRefusal(state.dashboard, title);
      return {
        event: { type: "run.start", title, itemLabel: stringOption(values["item-label"]) },
        message: `Started run: ${title}\n${modeLine(mode)}`,
      };
    },
  },
  "run update": {
    usage: `run update --title <text>`,
    summary: "Fix the run's title without replacing it. An empty --title is refused. The run, its tickets and their history stay exactly as they were.",
    options: { title: { type: "string" } },
    run({ values, state }) {
      if (!state.dashboard.run) throw new UsageError(`No run to update. Start one with: ${USAGE_NAME} start "<title>"`);
      if (values.title === undefined) throw new UsageError("Nothing to change. Pass --title.");
      const title = oneLine(required(stringOption(values.title), "run title"));
      return { event: { type: "run.update", title }, message: `Updated the run: title ${title}` };
    },
  },
  finish: {
    usage: `finish "<outcome>"`,
    summary:
      "Close the run with a one-line outcome. Every ticket must be done or skipped, no question open, nothing flagged stuck. New work after this needs start.",
    run({ positionals, state }) {
      const outcome = required(positionals[0], "outcome");
      if (!state.dashboard.run) throw new UsageError("No run to finish.");
      const left = unfinishedWork(state.dashboard);
      if (left.length) throw new UsageError(`Can't finish yet. Still open: ${left.join("; ")}.`);
      return { event: { type: "run.finish", outcome }, message: `Finished run: ${state.dashboard.run.title}` };
    },
  },
  "ticket add": {
    usage: `ticket add "<title>" [--points <1|2|3|5|8>] [--estimate <minutes>] [--status <status>] [--stage <name>] [--waits-for <id>] [--source <path or http(s) URL>[=<label>]]`,
    summary:
      "Add a ticket. Prints its id (T01, T02, ...). Titles carry no numbering: the panel shows each task as Task NN from its id, so \"Login screen\", not \"Ticket 03: Login screen\" (a leading self-number is dropped). --points sizes it in story points: 1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big, split it before you start. Points are relative size, not hours. Without --points the ticket is 2 points, and the output says so. --estimate <minutes> is the old way: it still works and converts to points (up to 15m is 1, 45m 2, 90m 3, 180m 5, more 8), with a note. The dashboard counts the time each ticket is worked. --stage names the step in progress when it starts as working, like Build. --waits-for names a ticket it can't start before; that is the order of work, not a blocker. --source is where the ticket is written up, like its spec file or issue link. The dashboard shows the time worked on each ticket: every minute it is working.",
    options: {
      points: { type: "string" },
      estimate: { type: "string" },
      status: { type: "string" },
      stage: { type: "string" },
      "waits-for": { type: "string" },
      source: { type: "string" },
    },
    run({ positionals, values, state, cwd, root }) {
      const waitsFor = values["waits-for"] === undefined ? undefined : existingTicket(state, stringOption(values["waits-for"])).id;
      const title = stripSelfNumber(oneLine(required(positionals[0], "ticket title")));
      const { points, estimateMin } = sizeOptions(values);
      const size = points ?? (estimateMin === undefined ? DEFAULT_POINTS : pointsForMinutes(estimateMin));
      const sized = points === undefined && estimateMin === undefined ? `${formatPoints(size)}, the default; pass --points to size it` : formatPoints(size);
      const source = values.source === undefined ? undefined : parseFile(String(values.source), cwd, root);
      const stage = stringOption(values.stage)?.trim() || undefined;
      const id = state.nextIds.ticket;
      return {
        event: { type: "ticket.add", id, title, points: size, status: statusOption(values.status), stage, waitsFor, source },
        message: `Added ${id}: ${title} (${sized})${estimateNote(estimateMin)}${stage ? `, stage ${stage}` : ""}${waitsFor ? `, waits for ${waitsFor}` : ""}${source ? `, source ${source.path ?? source.url}` : ""}`,
      };
    },
  },
  "ticket update": {
    usage: `ticket update <id> [--status <status>] [--stage <name>] [--title <text>] [--points <1|2|3|5|8>] [--estimate <minutes>] [--note <text>] [--waits-for <id>] [--source <path or http(s) URL>[=<label>]]`,
    summary: `Change a ticket. Titles carry no numbering: the panel shows each task as Task NN from its id, so --title takes "Login screen", not "Ticket 03: Login screen" (a leading self-number is dropped). Statuses: ${TICKET_STATUSES.join(", ")}. --points re-sizes it when you learn more (1, 2, 3, 5 or 8: the rubric is on ticket add); it is never rewritten for you. --estimate <minutes> is the old way and converts to points, with a note. The dashboard shows the time worked on each ticket: every minute it is working. --stage names the step in progress, like Build or Fixes ("" clears it). --waits-for names a ticket it can't start before ("" clears it); waiting is not stuck, so don't mark it blocked for that. --source is where the ticket is written up ("" clears it).`,
    options: {
      status: { type: "string" },
      stage: { type: "string" },
      title: { type: "string" },
      points: { type: "string" },
      estimate: { type: "string" },
      note: { type: "string" },
      "waits-for": { type: "string" },
      source: { type: "string" },
    },
    run({ positionals, values, state, cwd, root }) {
      const ticket = existingTicket(state, positionals[0]);
      const rawWaitsFor = values["waits-for"] === undefined ? undefined : String(values["waits-for"]).trim();
      const waitsFor = rawWaitsFor === undefined || rawWaitsFor === "" ? rawWaitsFor : existingTicket(state, rawWaitsFor).id;
      if (waitsFor && waitsFor === ticket.id) throw new UsageError(`${ticket.id} can't wait for itself.`);
      // Refuse a loop (T01 waits for T02 waits for T01): neither could ever start.
      for (let next = waitsFor ? state.dashboard.tickets.find((entry) => entry.id === waitsFor) : undefined, seen = 0; next?.waitsFor && seen < 1000; seen++) {
        if (next.waitsFor === ticket.id)
          throw new UsageError(`${ticket.id} can't wait for ${waitsFor}: ${next.id} already waits for ${ticket.id}, so neither could start.`);
        next = state.dashboard.tickets.find((entry) => entry.id === next!.waitsFor);
      }
      const { points, estimateMin } = sizeOptions(values);
      const event = {
        type: "ticket.update" as const,
        id: ticket.id,
        title: titleOption(values.title),
        points: points ?? (estimateMin === undefined ? undefined : pointsForMinutes(estimateMin)),
        status: statusOption(values.status),
        stage: stringOption(values.stage),
        note: stringOption(values.note),
        waitsFor,
        source: values.source === undefined ? undefined : String(values.source).trim() === "" ? ("" as const) : parseFile(String(values.source), cwd, root),
      };
      const changes = Object.entries(event).filter(([key, value]) => key !== "type" && key !== "id" && value !== undefined);
      if (!changes.length) throw new UsageError("Nothing to change. Pass --status, --stage, --title, --points, --note, --waits-for, or --source.");
      return { event, message: `Updated ${ticket.id}: ${changes.map(([key, value]) => `${key} ${shown(value)}`).join(", ")}${estimateNote(estimateMin)}` };
    },
  },
  // #74: the session that works a ticket says so, so the dashboard can show
  // which agent and workspace are on it, and a coordinator's bookkeeping stops
  // taking the ticket over.
  "ticket claim": {
    usage: `ticket claim <id> [--stage <stage>] [--orca-session-id <id>]`,
    summary:
      "Claim the ticket as yours: the panel shows your agent and your workspace on it while it isn't finished, and the claim is how the dashboard knows who is working it — another session's notes, stage or status changes can still move the ticket. Claiming a ticket that hasn't started also sets it to working, so the dashboard counts it as work in progress; a blocked ticket stays blocked. Claiming a done ticket reopens it as working, at stage Fixes or the --stage given: a review that sends work back is claimed this way. --stage also sets the stage of an open ticket; a reviewer claims with --stage Review. Claim when you start working on a ticket, not while coordinating. If the command lacks session and terminal identity, --orca-session-id accepts your own Orca session in this worktree. --dashboard \"<the dashboard's path>\" (or FISHBONE_PROGRESS_DASHBOARD) records the claim on the coordinator's dashboard from your own worktree.",
    options: { stage: { type: "string" }, "orca-session-id": { type: "string" } },
    run({ positionals, values, state, root, session, terminalHandle, workspace, agentCwd, cwd, agentPlace }) {
      const ticket = existingTicket(state, positionals[0]);
      // #168: a terminal agent has no session id until it reports, but Orca gives
      // its terminal a handle from the start, which names the agent just as #155's
      // questions do. Only a claim with neither is refused.
      if (!session && !terminalHandle)
        throw new UsageError("ticket claim needs an Orca agent session or terminal: in MCP, retry with your own ORCA_AGENT_SESSION_ID as orcaSessionId. In the CLI, run it from your agent or set FISHBONE_PROGRESS_AGENT_ID to your orcaSessionId from `orca agent list --json`.");
      // A skipped ticket is not work to pick up again; a done one is when a review
      // sends it back, so claiming it reopens it below.
      const reopened = ticket.status === "done";
      if (isSettled(ticket) && !reopened) throw new UsageError(`${ticket.id} is ${ticket.status}; there is nothing to claim.`);
      // Which agent and which of its own session ids work this ticket: the panel
      // asks Orca's plugin API by those, never by the Orca session id (#96).
      const { workspaceId, path, agentKind, nativeAgentId } = ownerOf({ cwd, root, agentCwd, workspace, agentPlace });
      // A session's claim is recorded by its session, as before; only a claim with
      // no session records the terminal it was made from.
      const terminalId = session ? undefined : terminalHandle;
      const claim = { type: "ticket.claim" as const, id: ticket.id, workspaceId, path, agentKind, nativeAgentId, terminalId };
      // Claiming says this session is working the ticket now, so a ticket that
      // hasn't started is started here (#89): the panel's working count follows
      // the workers that claimed one, without a second command to forget. A
      // blocked ticket stays blocked, and an already working one is unchanged.
      const started = ticket.status === "not_started";
      const given = typeof values.stage === "string" && values.stage.trim() ? values.stage.trim() : undefined;
      if (reopened) {
        const stage = given ?? "Fixes";
        return {
          event: [claim, { type: "ticket.update" as const, id: ticket.id, status: "working" as const, stage }],
          message: `Claimed ${ticket.id}: reopened as working, stage ${stage}`,
        };
      }
      // --stage moves an open ticket too, so a reviewer's `--stage Review` or a
      // worker's second claim at Fixes is never silently dropped.
      const update = started || given
        ? { type: "ticket.update" as const, id: ticket.id, ...(started ? { status: "working" as const } : {}), ...(given ? { stage: given } : {}) }
        : undefined;
      return {
        event: update ? [claim, update] : claim,
        message:
          ticket.status === "blocked"
            ? `Claimed ${ticket.id}: this session is working on it (it stays blocked)`
            : started
              ? `Claimed ${ticket.id}: this session is working on it, and it is now working`
              : `Claimed ${ticket.id}: this session is working on it`,
      };
    },
  },
  "ticket remove": {
    usage: `ticket remove <id>`,
    summary: "Remove a ticket from the dashboard.",
    run({ positionals, state }) {
      const ticket = existingTicket(state, positionals[0]);
      return { event: { type: "ticket.remove", id: ticket.id }, message: `Removed ${ticket.id}: ${stripSelfNumber(ticket.title)}` };
    },
  },
  "question ask": {
    usage: `question ask "<short title>" "<question>" [--option "A=<label> | <consequence>" ...] --recommend <letter or word> [--big "<why, in a few plain words>"] [--background <text>] [--file <path or http(s) URL>[=<label>] ...] [--raised-by <text>] [--ticket <id>]`,
    summary:
      "Ask the user a question. Prints its reference (Q1, Q2, ...) and what to do until the answer, which depends on the question mode the user picks in Orca's Settings: Stop (stop all work until an answer), Work around (build nothing the question affects, work on the rest), or Keep building (build your recommendation now, change course if the user picks another). --recommend is the option you would pick. Add --big with the reason when the question is big; it only changes what you do in Keep building, where a big question holds like Work around. A question is big when one of these holds, and only then: (1) building your recommendation before the answer would mean something leaves this computer: pushing, publishing, deploying, changing live data, sending messages, spending money; (2) the answer sets something people or programs outside this repo will rely on: a saved data format, a database schema, a public API, command or setting name, or removing or renaming something people already use; (3) most of the tickets or steps still ahead would be built on the answer. Every other question is small, large code changes included. When you can't name the test it meets, it's small. Name the test in the --big reason.",
    options: {
      option: { type: "string", multiple: true },
      recommend: { type: "string" },
      big: { type: "string" },
      background: { type: "string" },
      file: { type: "string", multiple: true },
      "raised-by": { type: "string" },
      ticket: { type: "string" },
    },
    run({ positionals, values, state, cwd, root, mode, session, terminalHandle, workspace, agentCwd, agentPlace }) {
      const title = oneLine(required(positionals[0], "short title"));
      const ticket = values.ticket === undefined ? undefined : existingTicket(state, stringOption(values.ticket));
      const question = required(positionals[1], "question");
      const options = listOption(values.option).map(parseOption);
      const letters = options.map((option) => option.letter);
      const duplicate = letters.find((letter, index) => letters.indexOf(letter) !== index);
      if (duplicate) throw new UsageError(`Option ${duplicate} is given twice.`);
      const recommend = recommendOption(required(stringOption(values.recommend), "--recommend (the option you would pick)"), letters);
      const id = state.nextIds.question;
      const big = values.big === undefined ? undefined : required(stringOption(values.big), "--big reason (why the question is big)");
      const rules = QUESTION_MODE_RULES[mode];
      const rule = `Mode: ${rules.label}. ${rules.askRule({ recommend, big: Boolean(big) })}`;
      // #54 fix 2: who asked, recorded the way a claim records its owner (#96).
      // `by` (added centrally) is Orca's session id, which `agents.list` never
      // reports, so without this the panel could never find the agent — and a
      // question asked outside Orca has no session to record at all, so it keeps
      // `by` alone and reads as one the panel can't place.
      const asked = session ? ownerOf({ cwd, root, agentCwd, workspace, agentPlace }) : null;
      return {
        event: {
          type: "question.ask",
          byWorkspaceId: asked?.workspaceId,
          byPath: asked?.path,
          byAgentKind: asked?.agentKind,
          byNativeAgentId: asked?.nativeAgentId,
          // A terminal agent may have no session id at all; the handle still names
          // a live row through `agents.list`, so the answer can be sent (#155).
          byTerminalId: terminalHandle,
          id,
          title,
          question,
          options: options.length ? options : undefined,
          recommend,
          mode,
          big,
          background: stringOption(values.background),
          files: listOption(values.file).length ? listOption(values.file).map((raw) => parseFile(raw, cwd, root)) : undefined,
          raisedBy: stringOption(values["raised-by"]),
          ticket: ticket?.id,
        },
        message: `Asked ${id} (${title}). You recommend ${recommend}. ${rule}`,
      };
    },
  },
  "question answer": {
    usage: `question answer <id> <choice> [--words "<what the user said>"]`,
    summary:
      "Record the user's answer. Choice is an option letter or the user's own short answer. An answer the user already recorded in the panel is never overwritten: the same choice records your acknowledgment, a different one asks you to check with them.",
    options: { words: { type: "string" } },
    repairsOwner: false,
    run({ positionals, values, state, from }) {
      const question = existingQuestion(state, positionals[0]);
      const plan = planAnswer(question, required(positionals[1], "choice"), stringOption(values.words), from);
      if (plan.kind === "conflict" || plan.kind === "invalid") throw new UsageError(plan.message);
      if (plan.kind === "unchanged") return { event: null, message: plan.message };
      return {
        event: {
          type: "question.answer",
          id: question.id,
          choice: plan.choice,
          words: plan.kind === "record" ? plan.words : undefined,
          changedCourse: plan.kind === "record" ? plan.changedCourse : undefined,
          source: plan.kind === "record" ? plan.source : "agent",
        },
        message: plan.message,
      };
    },
  },
  "question update": {
    usage: `question update <id> [--recommend <letter or word>] [--background <text>] [--question <text>] [--file <path or http(s) URL>[=<label>] ...]`,
    summary: "Add detail to a question: change your recommendation while it's open, replace its background or wording, or add files. Its reference stays.",
    options: { recommend: { type: "string" }, background: { type: "string" }, question: { type: "string" }, file: { type: "string", multiple: true } },
    run({ positionals, values, state, cwd, root, mode }) {
      const question = existingQuestion(state, positionals[0]);
      const files = listOption(values.file).map((raw) => parseFile(raw, cwd, root));
      let recommend: string | undefined;
      if (values.recommend !== undefined) {
        if (question.answer) throw new UsageError(`${question.id} was already answered, so its recommendation can't change.`);
        const letters = question.options.map((option) => option.letter);
        recommend = recommendOption(required(stringOption(values.recommend), "--recommend (the option you would pick)"), letters);
        if (recommend === question.recommended) throw new UsageError(`${question.id} already recommends ${recommend}.`);
      }
      const event = {
        type: "question.update" as const,
        id: question.id,
        question: stringOption(values.question),
        background: stringOption(values.background),
        files: files.length ? files : undefined,
        recommend,
      };
      if (!event.question && !event.background && !event.files && !recommend)
        throw new UsageError("Nothing to change. Pass --recommend, --background, --question, or --file.");
      if (!recommend) return { event, message: `Updated ${question.id} (${question.title})` };
      const rules = QUESTION_MODE_RULES[mode];
      const next =
        question.state === "building"
          ? `Undo the work built on ${question.recommended} and build ${recommend} instead.`
          : `Mode: ${rules.label}. ${rules.askRule({ recommend, big: Boolean(question.big) })}`;
      return { event, message: `${question.id} now recommends ${recommend} (was ${question.recommended}). ${next}` };
    },
  },
  "question remove": {
    usage: `question remove <id>`,
    summary: "Withdraw a question. Its reference is not reused.",
    run({ positionals, state }) {
      const question = existingQuestion(state, positionals[0]);
      return { event: { type: "question.remove", id: question.id }, message: `Removed ${question.id} (${question.title})` };
    },
  },
  "deliverable add": {
    usage: `deliverable add "<title>" <path or http(s) URL> [--ticket <id>] [--kind ${DELIVERABLE_KINDS.join("|")}]`,
    summary: `Add something the user can review. Pass --ticket: the panel lists deliverables in their ticket's dialog, and one without a ticket appears only in show and recap. Paths are relative to where you run the command. Prints its id (D1, D2, ...). A file outside this dashboard's worktree (your own checkout, a scratchpad) is copied into the dashboard's own attachments, so the panel can preview it and the copy outlives your worktree. An HTML deliverable opens in the fishbone Progress panel's preview as a static page: its markup, its inline CSS and its data: images are drawn, while scripts, refresh redirects, link targets and event handlers are removed and the frame carries a policy that allows nothing from the web — a report cannot reach the network from there, and an interactive page won't run. Keep the page self-contained and embed images as data URIs.`,
    options: { ticket: { type: "string" }, kind: { type: "string" } },
    async run({ positionals, values, state, cwd, root }) {
      const title = oneLine(required(positionals[0], "deliverable title"));
      const target = required(positionals[1], "path or URL");
      const ticket = values.ticket === undefined ? undefined : existingTicket(state, stringOption(values.ticket));
      const kind = stringOption(values.kind);
      if (kind !== undefined && !(DELIVERABLE_KINDS as readonly string[]).includes(kind)) {
        throw new UsageError(`--kind must be one of: ${DELIVERABLE_KINDS.join(", ")}.`);
      }
      const isUrl = URL_PATTERN.test(target);
      if (isUrl && !/^https?:\/\//i.test(target)) throw new UsageError("Only http(s) URLs are supported; give local files as a path.");
      const id = state.nextIds.deliverable;
      // The copy belongs to this run and deliverable, so another run recording
      // the same source gets a copy of its own.
      const { runs: liveRuns } = isUrl ? { runs: [] } : await readRuns(findStore(root).directory);
      const scope = liveRuns[0] ? { runId: liveRuns[0].id, deliverableId: id } : undefined;
      const recorded = isUrl ? { path: undefined, note: "" } : await recordPath(target, cwd, root, id, scope);
      return {
        event: {
          type: "deliverable.add",
          id,
          title,
          ...(isUrl ? { url: target } : { path: recorded.path }),
          ticket: ticket?.id,
          kind: (kind as (typeof DELIVERABLE_KINDS)[number] | undefined) ?? guessKind(target, isUrl, cwd),
        },
        message: `Added ${id}: ${title}${recorded.note}`,
      };
    },
  },
  // a report recorded from another worktree (or before recording copied
  // one) is repaired by copying the file it names into the dashboard's own
  // attachments, which the panel reads — in this run or by looking it up by
  // name in an earlier one, whose record is left exactly as written. The
  // deliverable itself stays: its title, ticket and the owner's review are
  // untouched.
  "deliverable import": {
    usage: `deliverable import <id> --source <the path it recorded> [--run <title, number, latest or #id>]`,
    summary:
      "Copy a deliverable's file into this dashboard's attachments, so the panel can preview it. Use it for a deliverable recorded before fishbone Progress copied files from outside the dashboard's worktree (its row says it points outside this worktree). --source must be the path the run recorded, so the file being copied is one you saw and named, never one a log talked the command into: the log alone never picks a file. The file has to still be there, and only the file is copied, never a link. --run names an earlier run when the same id exists in the run the panel shows (1 is the newest run, as in recap; #<id> names one by its own id, the only unambiguous way when titles repeat). Its title, ticket and review stay. In the run the panel is showing, its path becomes the copy; a finished or earlier run keeps the path it recorded, and the panel reads the copy recorded for that run and deliverable. Every suggested command it prints is quoted so a shell runs it literally, and names the run by its own #<id> — never an ordinal or a title, which a new run or a repeated title would point elsewhere.",
    options: { source: { type: "string" }, run: { type: "string" } },
    allowedWhenFinished: true,
    repairsOwner: false,
    async run({ positionals, values, state, root }) {
      const wanted = required(positionals[0], "deliverable id").toUpperCase();
      const { directory } = findStore(root);
      const { runs } = await readRuns(directory);
      const named = stringOption(values.run)?.trim();
      let deliverable: Deliverable | undefined;
      // Which run's deliverable this is. A reused id (D1 in every run) is why
      // --run exists: the live run wins only when it has the id and no run was
      // named.
      let from: (typeof runs)[number] | undefined;
      if (named !== undefined) {
        from = pickRun(runs, named);
        if (!from) throw new UsageError(`No run matches "${named}". Runs: ${runs.map((run) => `"${run.title}"`).join(", ") || "none"}. Use --run <title>, --run latest, --run <number> (1 is the newest) or --run <#id> (the run's own id).`);
        const found = await readRun(directory, from.id);
        deliverable = found?.dashboard.deliverables.find((entry) => entry.id === wanted);
        if (!deliverable)
          throw new UsageError(`The run "${from.title}" has no deliverable ${wanted}. Its deliverables: ${found?.dashboard.deliverables.map((entry) => entry.id).join(", ") || "none"}.`);
      } else {
        deliverable = state.dashboard.deliverables.find((candidate) => candidate.id === wanted);
        if (deliverable) from = runs[0];
      }
      if (!deliverable) {
        // An earlier run's deliverable is still worth repairing: the panel reads
        // the copy by its recorded name, and the report stops living in a
        // scratchpad that gets cleaned up.
        for (const summary of runs.slice(1)) {
          const found = await readRun(directory, summary.id);
          const candidate = found?.dashboard.deliverables.find((entry) => entry.id === wanted);
          if (!candidate) continue;
          deliverable = candidate;
          from = summary;
          break;
        }
      }
      if (!deliverable) {
        const known = state.dashboard.deliverables.map((candidate) => candidate.id).join(", ") || "none";
        throw new UsageError(`No deliverable ${wanted} in this run or an earlier one. This run's deliverables: ${known}.`);
      }
      // A record written before any run belongs to no run: there is no run's copy
      // to make, and its id is reused by the first run, so any command suggested
      // here could repair that run's D1 instead (#112 recheck). Say so plainly,
      // with nothing runnable: `add` before a run would just make another record
      // that belongs to no run.
      if (!from)
        throw new UsageError(
          `${deliverable.id} (${deliverable.title}) was recorded before any run was started, so there is no run to copy it for. Start a run first: ${USAGE_NAME} start "<title>", then add it again once the file exists.`,
        );
      const earlier = from.id !== runs[0]?.id ? from.title : "";
      if (!deliverable.path) throw new UsageError(`${deliverable.id} is a link, so it has no file to copy.`);
      // The copy belongs to this run and deliverable, so a second run recording
      // the same source never reads this one's repaired report.
      const scope = { runId: from.id, deliverableId: deliverable.id };
      const found = resolveRecordedFile(root, deliverable.path, scope);
      if (found.state === "present" && !found.repaired) {
        throw new UsageError(
          found.copy
            ? `${deliverable.id} already points at its copy in this dashboard's attachments, so there is nothing to copy.`
            : `${deliverable.id} already points inside this worktree, so there is nothing to copy.`,
        );
      }
      // A progress log is a file any agent can write, so it never decides which
      // host file gets copied on its own: the operator names the path the run
      // recorded, and a different one is refused before anything is read.
      // A recorded path can be a link, or sit under a folder that is one: the
      // name says one thing and the bytes another. The confirmation is about the
      // file, so when the path resolves to somewhere else the operator has to
      // name that resolved path — the recorded spelling is refused, and both are
      // shown. (`sourceOf` prints what was read on success, too.)
      // The path the operator was shown (what `--source` has to name), and the
      // file it really is. The spelling is relative to the dashboard's worktree,
      // while this command runs somewhere inside it: stat and open use the
      // canonical absolute path, so the file confirmed is the file read whatever
      // the process cwd is.
      const absolute = resolve(root, deliverable.path);
      const canonical = sourceOfOrNull(absolute);
      const expected = canonical && canonical !== absolute ? canonical : deliverable.path;
      const source = stringOption(values.source);
      if (source === undefined)
        throw new UsageError(
          `${deliverable.id} was recorded at ${deliverable.path}${expected === deliverable.path ? "" : `, which is ${expected}`}. Copy it with: ${importHint(deliverable.id, expected, from.id)}`,
        );
      if (source.trim() !== expected)
        throw new UsageError(
          expected === deliverable.path
            ? `${deliverable.id} was recorded at ${deliverable.path}, not ${source.trim()}. Nothing was copied.`
            : `${deliverable.id} is recorded at ${deliverable.path}, which is ${expected}, not ${source.trim()}. Nothing was copied.`,
        );
      // The file the operator confirmed is the file the copy reads: its canonical
      // ABSOLUTE path and its identity (`dev`/`ino`) travel into the open, so a
      // name redirected between the confirmation and the read is refused instead
      // of copied. Without a confirmed regular file there is no import at all —
      // the rootless copy reader is never called on a name it would resolve
      // again. An explicit `deliverable add` promises nothing more than the path
      // the agent gave, which is why only an import carries this.
      const missing = (): never => {
        if (found.state === "present")
          throw new UsageError(`${deliverable.path} no longer exists, so it was not copied again; the dashboard already has the copy made of it.`);
        throw new UsageError(
          `${deliverable.path} no longer exists, so there is nothing to copy. Record it again with: ${USAGE_NAME} deliverable add ${quoteArg(deliverable.title)} ${quoteArg(deliverable.path!)}`,
        );
      };
      if (!canonical) return missing();
      const confirmed = statSync(canonical, { throwIfNoEntry: false });
      if (!confirmed) return missing();
      if (!confirmed.isFile())
        throw new UsageError(`${deliverable.path} isn't a regular file, so it can't be copied into this dashboard's attachments.`);
      const expect: ExpectedFile = { real: canonical, dev: confirmed.dev, ino: confirmed.ino };
      const copied = await copyOrExplain(root, canonical, {
        name: snapshotNameFor(deliverable.path, scope),
        expect,
      });
      if (copied.state === "missing") return missing();
      if (copied.state === "folder") throw new UsageError(`${deliverable.path} is a folder; only a file can be copied into this dashboard's attachments.`);
      if (copied.state === "special") throw new UsageError(`${deliverable.path} isn't a regular file, so it can't be copied into this dashboard's attachments.`);
      copyFailure(copied, deliverable.path);
      if (copied.state === "tooLarge")
        throw new UsageError(`${deliverable.path} is ${formatBytes(copied.bytes)}, too large to copy into this dashboard (the limit is ${formatBytes(MAX_SNAPSHOT_BYTES)}).`);
      const panelShowsThisRun = earlier === "" && !state.dashboard.run?.finished;
      if (!panelShowsThisRun)
        return {
          event: null,
          message: `Copied ${sourceOf(root, deliverable.path)} into this dashboard's attachments${earlier ? `, for the run "${earlier}"` : ""}. Its record keeps the path it was given, and the panel reads the copy by name.`,
        };
      return {
        event: { type: "deliverable.update" as const, id: deliverable.id, path: copied.path },
        message: `Imported ${deliverable.id}: ${deliverable.title} (copied ${sourceOf(root, deliverable.path)} into this dashboard's attachments)`,
      };
    },
  },
  "deliverable remove": {
    usage: `deliverable remove <id>`,
    summary: "Remove a deliverable from the dashboard.",
    run({ positionals, state }) {
      const wanted = required(positionals[0], "deliverable id").toUpperCase();
      const deliverable = state.dashboard.deliverables.find((candidate) => candidate.id === wanted);
      if (!deliverable) {
        const known = state.dashboard.deliverables.map((candidate) => candidate.id).join(", ") || "none";
        throw new UsageError(`No deliverable ${wanted} in this run. Deliverables: ${known}.`);
      }
      return { event: { type: "deliverable.remove", id: deliverable.id }, message: `Removed ${deliverable.id}: ${deliverable.title}` };
    },
  },
  "activity add": {
    usage: `activity add "<text>" [--ticket <id>]`,
    summary: "Log a short note under the ticket's current stage in its dialog. Pass --ticket: without it the note shows only under whichever ticket was working then. Prints its id (A1, A2, ...).",
    options: { ticket: { type: "string" } },
    run({ positionals, values, state }) {
      const text = required(positionals[0], "activity text");
      const ticket = values.ticket === undefined ? undefined : existingTicket(state, stringOption(values.ticket));
      const id = state.nextIds.activity;
      return { event: { type: "activity.add", id, text, ticket: ticket?.id }, message: `Logged ${id}${ticket ? ` on ${ticket.id}` : ""}: ${text}` };
    },
  },
  "activity update": {
    usage: `activity update <id> "<text>"`,
    summary: "Reword an activity note.",
    run({ positionals, state }) {
      const entry = existingActivity(state, positionals[0]);
      const text = required(positionals[1], "activity text");
      return { event: { type: "activity.update", id: entry.id, text }, message: `Updated ${entry.id}: ${text}` };
    },
  },
  "activity remove": {
    usage: `activity remove <id>`,
    summary: "Remove an activity note.",
    run({ positionals, state }) {
      const entry = existingActivity(state, positionals[0]);
      return { event: { type: "activity.remove", id: entry.id }, message: `Removed ${entry.id}: ${entry.text}` };
    },
  },
  "ticker set": {
    usage: `ticker set "<text>"`,
    summary: 'Show one line at the top saying what you are doing right now, until the next ticket update or activity. Pass "" to hide it.',
    run({ positionals }) {
      if (positionals[0]?.trim() === "") return clearTicker();
      const text = required(positionals[0], "ticker text");
      return { event: { type: "ticker.set", text }, message: `Ticker: ${text}` };
    },
  },
  "ticker clear": {
    usage: `ticker clear`,
    summary: "Hide the ticker line.",
    run: clearTicker,
  },
  "stuck set": {
    usage: `stuck set "<reason>" [--ticket <id>]`,
    summary: "Flag a blocker that is not a ticket status. Prints its id (S1, S2, ...).",
    options: { ticket: { type: "string" } },
    run({ positionals, values, state }) {
      const reason = required(positionals[0], "reason");
      const ticket = values.ticket === undefined ? undefined : existingTicket(state, stringOption(values.ticket));
      const id = state.nextIds.stuck;
      return { event: { type: "stuck.set", id, reason, ticket: ticket?.id }, message: `Flagged ${id}: ${reason}` };
    },
  },
  "stuck clear": {
    usage: `stuck clear <id>`,
    summary: "Clear a flagged blocker.",
    run({ positionals, state }) {
      const wanted = required(positionals[0], "stuck id").toUpperCase();
      const item = state.dashboard.stuck.find((candidate) => candidate.kind === "manual" && candidate.id === wanted);
      if (!item || item.kind !== "manual") {
        const known = state.dashboard.stuck.flatMap((candidate) => (candidate.kind === "manual" ? [candidate.id] : [])).join(", ") || "none";
        throw new UsageError(`No flagged blocker ${wanted}. Flagged: ${known}.`);
      }
      return { event: { type: "stuck.clear", id: item.id }, message: `Cleared ${item.id}: ${item.reason}` };
    },
  },
};

// The import command a refusal suggests: the id, the file the operator saw, and
// the run by its own stable id — never an ordinal or a title, which a run
// starting later would point elsewhere (#112 recheck). Every generated import
// command comes from here, and the run is required: an unscoped `--run`-less
// command would repair whichever run the id resolves to when it is finally run.
function importHint(id: string, source: string, runId: number): string {
  return `${USAGE_NAME} deliverable import ${quoteArg(id)} --source ${quoteArg(source)} --run ${quoteArg(`#${runId}`)}`;
}

// Stored relative to the worktree root so the panel can resolve it against
// the workspace directory; paths outside the worktree stay absolute.
function rootRelative(target: string, cwd: string, root: string): string {
  const absolute = resolve(cwd, target);
  const inside = relative(root, absolute);
  const suffix = target.endsWith("/") || statSync(absolute, { throwIfNoEntry: false })?.isDirectory() ? "/" : "";
  if (!inside) return "./";
  return outside(inside) ? absolute + suffix : inside + suffix;
}

// Where to record a deliverable's file. Inside the dashboard's worktree
// it is named the way the agent wrote it. Outside it, the file is copied into
// the dashboard's own attachments: the panel reads only there, and the copy
// outlives the worktree that wrote the report. A file that isn't there yet is
// recorded as given, with what to run once it is.
async function recordPath(
  target: string,
  cwd: string,
  root: string,
  id: string,
  scope?: { runId: number; deliverableId: string },
): Promise<{ path: string; note: string }> {
  const absolute = resolve(cwd, target);
  const canonicalRoot = realpathSync(root);
  const canonicalCwd = realpathSync(cwd);
  // The spelling of the worktree that contains cwd, even when an ancestor of
  // that spelling is a symlink (for example /tmp on macOS): `rootedPath` in
  // paths.ts, where the spelling loop lives with the other path rules (#296).
  const rooted = rootedPath(root, cwd, target);
  let canonical = rooted;
  try {
    canonical = realpathSync(absolute);
  } catch {
    // Pending in-worktree reports (and missing path components) have no
    // canonical location yet; retain their historical recordable behavior.
  }
  if (isInside(canonicalRoot, rooted) && isInside(canonicalRoot, canonical))
    return { path: rootRelative(target.endsWith("/") ? `${rooted}/` : rooted, canonicalCwd, canonicalRoot), note: "" };
  // The copy is named for this run and deliverable, so another run recording the
  // same source gets a copy of its own instead of overwriting this one.
  const copied = await copyOrExplain(root, absolute, { name: scope ? snapshotNameFor(absolute, scope) : snapshotName(absolute) });
  if (copied.state === "copied")
    return {
      path: copied.path,
      note: ` (copied into this dashboard's attachments, because ${absolute} is outside this worktree${copied.source === absolute ? "" : `; the file it names is ${copied.source}`})`,
    };
  if (copied.state === "inside") return { path: copied.path, note: " (already in this dashboard's attachments)" };
  copyFailure(copied, absolute);
  if (copied.state === "folder")
    throw new UsageError(`${absolute} is a folder outside this worktree, so this dashboard can't show it. Record the files instead, or record a folder inside this worktree.`);
  if (copied.state === "tooLarge")
    throw new UsageError(
      `${absolute} is ${formatBytes(copied.bytes)}, too large to copy into this dashboard (the limit is ${formatBytes(MAX_SNAPSHOT_BYTES)}). Record it as a link, or from inside this worktree.`,
    );
  // The file isn't there yet, so its own canonical path can't be asked for; the
  // folder it will be in can be. Naming that form now is what the import asks
  // the operator to confirm once the file exists, so the hint runs as printed.
  let willBe = absolute;
  try {
    willBe = join(realpathSync(dirname(absolute)), basename(absolute));
  } catch {
    willBe = absolute;
  }
  // A pending file recorded before any run has no run to name, and its id will
  // be reused by the first run: a runnable hint would repair that run's D1
  // instead (#112 recheck). So it is not printed; the note says how to get one.
  if (scope === undefined)
    return {
      path: rootRelative(target, cwd, root),
      note: ` (${absolute} doesn't exist yet, so nothing was copied, and no run has been started to record it in: start one with ${USAGE_NAME} start "<title>" and add it again once the file exists)`,
    };
  return {
    path: rootRelative(target, cwd, root),
    // The deferred hint names the run it was recorded in: the same pending path
    // added as D1 in two runs would otherwise repair whichever run the id
    // resolves to when the operator gets around to it.
    note: ` (${absolute} doesn't exist yet, so nothing was copied: this dashboard can't preview it until you run: ${importHint(id, willBe, scope.runId)})`,
  };
}

function copyFailure(copied: CopyResult, source: string): asserts copied is Exclude<CopyResult, { state: "changed" | "unavailable" }> {
  if (copied.state === "changed")
    throw new UsageError(`${source} changed into a link or another file while fishbone Progress read it, so nothing was copied. Run the command again.`);
  if (copied.state === "unavailable")
    throw new UsageError(`This dashboard's attachments folder isn't the plugin's own any more (a link where its store or its folder should be), so nothing was copied. Remove the link and run the command again.`);
}

// A copy that can't be made (a full disk, a folder this user can't write) is
// the command's own refusal, not a crash: the agent gets a sentence it can act
// on, like every other refused argument.
async function copyOrExplain(
  worktree: string,
  source: string,
  options: { name?: string; expect?: { real: string; dev: number; ino: number } } = {},
): Promise<CopyResult> {
  try {
    return await copyIntoAttachments(worktree, source, options);
  } catch (error) {
    throw new UsageError(`Could not copy ${source} into this dashboard's attachments: ${messageOf(error)}. Record it from inside this worktree instead.`);
  }
}

// A run named the way `recap --run` names one: a number counting back from the
// newest, `latest`, or part of its title.
function pickRun<T extends { id: number; title: string }>(runs: readonly T[], wanted: string): T | undefined {
  // `#12` is the run's own id, which no title, ordinal or `latest` can be
  // mistaken for: two runs can share a title, and a title can look like a number.
  const byId = /^#(\d+)$/.exec(wanted);
  if (byId) return runs.find((run) => run.id === Number(byId[1]));
  if (/^\d+$/.test(wanted)) return runs[Number(wanted) - 1];
  const folded = wanted.toLowerCase();
  if (folded === "latest") return runs[0];
  const matches = runs.filter((run) => run.title.toLowerCase().includes(folded));
  const exact = matches.filter((run) => run.title.toLowerCase() === folded);
  return exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : undefined;
}

// An argument a shell reads back as exactly this word, for a command the output
// suggests. Every argument is quoted, with no bare-word shortcut: a shell still
// expands things a "safe-looking" word can start with — `=cmd` (zsh), `~user`,
// history `!` — which a recorded path or title may begin with. Single quotes
// leave the shell nothing to expand; a quote inside the value closes the
// string, escapes itself and opens a new one.
function quoteArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// The file the copy actually reads: the recorded path, links resolved, so the
// command's own output names what a reader can check.
function sourceOf(root: string, recorded: string): string {
  return sourceOfOrNull(resolve(root, recorded)) ?? recorded;
}

// The file a path names with every link resolved, or null when it isn't there.
function sourceOfOrNull(absolute: string): string | null {
  try {
    return realpathSync(absolute);
  } catch {
    return null;
  }
}

function guessKind(target: string, isUrl: boolean, cwd: string): (typeof DELIVERABLE_KINDS)[number] {
  if (isUrl) return "link";
  if (target.endsWith("/") || statSync(resolve(cwd, target), { throwIfNoEntry: false })?.isDirectory()) return "folder";
  if (imageMimeType(target)) return "screenshot";
  return "file";
}

const SHOW_SUMMARY = "Print the dashboard as text: what the user sees in the fishbone Progress panel.";
const RECAP_USAGE = "recap [--run <title, number, latest or #id>]";
const RECAP_SUMMARY =
  `Print a plain-text recap of the run to hand the work to another agent: where it stands, every ticket with its status, stage, source and last note, the open questions with their options, the answers and how far each reached the agent, the blockers, the deliverables and what to do next. It reads only the progress log, so it is the same text every time and needs no model. --run recaps an earlier run of this worktree: a title (or part of one), latest, a number counting back from the newest (2 is the run before the newest), or #<id> for one run's own id, among the newest ${MAX_RUNS} runs.`;
const INSTALL_SUMMARY =
  "Write the fishbone-progress launcher (default ~/.local/bin/fishbone-progress). It runs this command from the copy of the plugin Orca runs.";
const DEFAULT_LAUNCHER = "~/.local/bin/fishbone-progress";
// #291: the removal path the directory's review asks for: what Install wrote,
// and nothing else. The plugin itself is Orca's to uninstall.
const UNINSTALL_SUMMARY =
  "Remove what Install wrote: the fishbone-progress launcher (default ~/.local/bin/fishbone-progress) and the agent skill links, or skillshare's copy of the skill. Only files this plugin wrote are removed; another tool's stay where they are. Progress history stays in ~/.local/state/fishbone-progress/. The plugin itself is removed in Orca: orca plugin uninstall lilykos.fishbone-progress.";
const VERSION_SUMMARY = "Print the fishbone-progress version.";

// #292: the most positional arguments each recorded command takes. parseArgs
// accepts any number, so without this cap a stray word was silently dropped
// (`ticket remove T01 T02` removed T01 and exited 0).
const MAX_POSITIONALS: Record<string, number> = {
  start: 1,
  "run update": 0,
  finish: 1,
  "ticket add": 1,
  "ticket update": 1,
  "ticket claim": 1,
  "ticket remove": 1,
  "question ask": 2,
  "question answer": 2,
  "question update": 1,
  "question remove": 1,
  "deliverable add": 2,
  "deliverable import": 1,
  "deliverable remove": 1,
  "activity add": 1,
  "activity update": 2,
  "activity remove": 1,
  "ticker set": 1,
  "ticker clear": 0,
  "stuck set": 1,
  "stuck clear": 1,
};

// The commands that record nothing, with the usage and summary their --help
// prints, including the stdio server and setup commands.
const SPECIAL_USAGE: Record<string, string> = {
  mcp: "mcp",
  show: "show",
  recap: RECAP_USAGE,
  "install-launcher": "install-launcher [path]",
  uninstall: "uninstall [path]",
  version: "--version",
};
const SPECIAL_SUMMARY: Record<string, string> = {
  mcp: "Serve the dashboard tools over MCP stdio for an agent. The connection closes when the agent closes stdin.",
  show: SHOW_SUMMARY,
  recap: RECAP_SUMMARY,
  "install-launcher": INSTALL_SUMMARY,
  uninstall: UNINSTALL_SUMMARY,
  version: VERSION_SUMMARY,
};

function specialHelp(name: string): string {
  return `Usage: ${USAGE_NAME} ${SPECIAL_USAGE[name]}\n\n${SPECIAL_SUMMARY[name]}`;
}

function leafHelp(name: string): string {
  const command = commands[name]!;
  return `Usage: ${USAGE_NAME} ${command.usage}\n\n${command.summary}`;
}

function groupLeaves(group: string): string[] {
  return Object.keys(commands).filter((name) => name.startsWith(`${group} `));
}

function isGroup(name: string | undefined): boolean {
  return Boolean(name) && groupLeaves(name!).length > 0;
}

function groupHelp(group: string): string {
  return [
    `Usage: ${USAGE_NAME} ${group} <command> [options]`,
    "",
    ...groupLeaves(group).flatMap((name) => [`  ${commands[name]!.usage}`, `      ${commands[name]!.summary}`]),
  ].join("\n");
}

// The package version for --version, read from the package.json above this
// file (one level up in source, two in the built bundle), never hardcoded.
function packageVersion(): string {
  let directory = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 4; depth++) {
    try {
      const parsed = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { name?: unknown; version?: unknown };
      if (parsed.name === "fishbone-progress" && typeof parsed.version === "string" && parsed.version) return parsed.version;
    } catch {
      // No package.json here; keep walking up.
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return "unknown";
}

function help(): string {
  return [
    `Usage: ${USAGE_NAME} <command> [--dashboard <path>]`,
    "",
    `Records progress for this worktree, shown by the fishbone Progress panel in Orca. The file lives outside the repo, so git never sees it.`,
    `Add --help after any command or group for its options.`,
    `--dashboard <path>, or FISHBONE_PROGRESS_DASHBOARD, records on that existing worktree's dashboard (a git worktree or one that already has a fishbone Progress log) instead: a worker can record on the coordinator's, and its claim still records its own workspace.`,
    "",
    `Working with fishbone Progress (docs/workflow.md):`,
    `  Coordinator: one ticket per unit of work, sized with --points 1, 2, 3, 5 or 8 (1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big: split it before you start) and --source; dispatch with the ticket id and the dashboard; never claim, and leave workers' status and stage to them; when a review sends work back, dispatch the worker again with the findings.`,
    `  Worker: ticket claim first (which also starts it), stages Build and Verify, then done; don't set Review yourself: a reviewer's claim sets it while a review is open. --ticket on every activity and deliverable, recorded at least every 10 minutes; re-size with ticket update <id> --points <n> --dashboard "<the dashboard's path>" when you learn more. A working ticket with no update for over 30 minutes shows as Quiet; after 15 minutes with nothing recorded the panel can show the run as possibly stale, and deliverables and ticker set don't count as updates. When a review sends work back, ticket claim <id> --stage Fixes reopens it; finish with ticket update <id> --status done again.`,
    `  Reviewer: ticket claim <id> --stage Review when review starts, record findings as activity or a deliverable on the ticket, and mark it done if the review passes.`,
    "",
    ...Object.values(commands).flatMap((command) => [`  ${command.usage}`, `      ${command.summary}`]),
    `  show`,
    `      ${SHOW_SUMMARY}`,
    `  ${RECAP_USAGE}`,
    `      ${RECAP_SUMMARY}`,
    `  mcp`,
    `      ${SPECIAL_SUMMARY.mcp}`,
    `  install-launcher [path]`,
    `      ${INSTALL_SUMMARY}`,
    `  uninstall [path]`,
    `      ${UNINSTALL_SUMMARY}`,
    `  --version`,
    `      ${VERSION_SUMMARY}`,
    `  version`,
    `      ${VERSION_SUMMARY}`,
  ].join("\n");
}

export async function runCli(argv: string[], options: CliOptions): Promise<number> {
  const out = options.out ?? ((line: string) => console.log(line));
  const err = options.err ?? (options.out ? out : (line: string) => console.error(line));
  const now = options.now ?? (() => new Date());
  USAGE_NAME = options.program ?? "fishbone-progress";
  let args = argv;
  let flag: string | undefined;
  try {
    ({ argv: args, dashboard: flag } = takeDashboard(argv));
  } catch (error) {
    if (error instanceof UsageError) {
      err(`${error.message}\nUsage: ${USAGE_NAME} <command> [--dashboard <path>]`);
      return 1;
    }
    throw error;
  }
  const dashboardPath = flag ?? options.dashboard;
  const fromEnv = !flag && Boolean(options.dashboard);
  // The target is resolved lazily: a stale env dashboard must not keep help (or
  // a command that never touches a dashboard) from working (#90 fix round 2).
  const targetRoot = () => (dashboardPath ? dashboardTarget(options, dashboardPath, fromEnv) : progressRoot(options.cwd, options.agentCwd));
  const printedRoot = (): string | null => {
    try {
      return targetRoot();
    } catch (error) {
      if (error instanceof UsageError) {
        err(error.message);
        return null;
      }
      throw error;
    }
  };
  const [first, second] = args;
  // #292: --version (and its word form) prints the package version.
  if (first === "--version" || first === "-V" || first === "version") {
    let parsedVersion;
    try {
      parsedVersion = parseArgs({
        args: args.slice(1),
        options: { help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true,
      });
    } catch (error) {
      err(`${messageOf(error)}\nUsage: ${USAGE_NAME} --version`);
      return 1;
    }
    if (parsedVersion.values.help) {
      out(specialHelp("version"));
      return 0;
    }
    if (parsedVersion.positionals.length) {
      err(`Too many arguments for "${first}".\nUsage: ${USAGE_NAME} --version`);
      return 1;
    }
    out(`${USAGE_NAME} ${packageVersion()}`);
    return 0;
  }
  if (!first) {
    err(help());
    return 1;
  }
  if (first === "mcp") {
    if (args.length === 2 && (args[1] === "--help" || args[1] === "-h")) {
      out(specialHelp(first));
      return 0;
    }
    if (args.length !== 1) {
      err(`Unexpected arguments for "mcp".\nUsage: ${USAGE_NAME} mcp`);
      return 1;
    }
    // Load the SDK only for this command. The source and built CLI each
    // have a sibling MCP entry point, so the Orca worker stays SDK-free.
    const entry = import.meta.url.endsWith(".ts") ? "./mcp.ts" : "./mcp.js";
    const { runMcp }: typeof import("./mcp.ts") = await import(entry);
    runMcp(packageVersion(), (argv, write) =>
      runCli(argv, { ...options, dashboard: dashboardPath, out: write, err: write }),
    );
    return 0;
  }
  if (first === "--help" || first === "-h" || first === "help") {
    // `help ticket claim` (and `--help ticket claim`) names the leaf whose
    // help to print; a trailing word past a leaf is an unknown command.
    const path = args.slice(1);
    while (path[0] === "--help" || path[0] === "-h") path.shift();
    if (!path.length) {
      out(help());
      return 0;
    }
    if (path.length === 1 && SPECIAL_USAGE[path[0]!]) {
      out(specialHelp(path[0]!));
      return 0;
    }
    if (path.length === 1 && isGroup(path[0]!)) {
      out(groupHelp(path[0]!));
      return 0;
    }
    if (path.length === 2 && commands[`${path[0]} ${path[1]}`]) {
      out(leafHelp(`${path[0]} ${path[1]}`));
      return 0;
    }
    if (path.length === 1 && commands[path[0]!]) {
      out(leafHelp(path[0]!));
      return 0;
    }
    err(`Unknown command: ${[first, ...path].join(" ")}\n\n${help()}`);
    return 1;
  }
  if (first === "show" || first === "install-launcher" || first === "uninstall" || first === "recap") {
    const requested = args.slice(1);
    // One parseArgs pass, as for every other command (#292): --help is a
    // parsed flag (so after `--` it is a positional, not help), an unknown
    // flag is an error, and stray positionals are refused below.
    const specialOptions: Record<string, { type: "string" | "boolean"; short?: string }> =
      first === "recap" ? { run: { type: "string" }, help: { type: "boolean", short: "h" } } : { help: { type: "boolean", short: "h" } };
    let parsedSpecial;
    try {
      parsedSpecial = parseArgs({ args: requested, options: specialOptions, allowPositionals: true, strict: true });
    } catch (error) {
      err(`${messageOf(error)}\nUsage: ${USAGE_NAME} ${SPECIAL_USAGE[first]}`);
      return 1;
    }
    if (parsedSpecial.values.help) {
      out(specialHelp(first));
      return 0;
    }
    const maxSpecial = first === "install-launcher" || first === "uninstall" ? 1 : 0;
    if (parsedSpecial.positionals.length > maxSpecial) {
      err(`Too many arguments for "${first}".\nUsage: ${USAGE_NAME} ${SPECIAL_USAGE[first]}`);
      return 1;
    }
    if (first === "recap") {
      // A title, not an internal id: the user reads run titles in the panel.
      const wanted = stringOption((parsedSpecial.values as Record<string, unknown>).run);
      const root = printedRoot();
      if (root === null) return 1;
      const store = await findStore(root);
      const recapAt = now();
      const { runs } = await readRuns(store.directory, recapAt);
      const title = wanted?.trim();
      if (!title) {
        const { dashboard } = await readProgress(store.directory, recapAt);
        out(recapText({ dashboard, nowMs: recapAt.getTime(), workspace: root, command: USAGE_NAME }));
        return 0;
      }
      // `latest` and a number counting back from the newest disambiguate runs
      // that share a title, without exposing the line-number id.
      const listed = (run: (typeof runs)[number]) => `"${run.title}" (started ${formatClock(run.startedAt)})`;
      // `#<id>` names one run by its own id: the unambiguous form a suggested
      // command uses, since a title can repeat or look like a number.
      const byId = /^#(\d+)$/.exec(title);
      const index = /^\d+$/.test(title) ? Number(title) : undefined;
      let match = pickRun(runs, title);
      if (byId && !match) {
        err(`No run #${byId[1]} among the newest ${MAX_RUNS} runs of this worktree.\nUsage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      if (index !== undefined && (!match || index < 1)) {
        const why = index < 1 ? `--run ${title} starts at 1 for the newest run.` : `This worktree has ${runs.length} run${runs.length === 1 ? "" : "s"} among the newest ${MAX_RUNS}.`;
        err(`${why}\nUsage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      // No `--run latest` and nothing matched exactly: the only answer left is the
      // title, and a run is read only when exactly one carries it.
      if (!match) {
        const folded = title.toLowerCase();
        const matches = runs.filter((run) => run.title.toLowerCase().includes(folded));
        const why =
          matches.length > 1
            ? `More than one run matches "${title}". Runs: ${matches.map(listed).join(", ")}. Use --run latest, --run <number> (1 is the newest), or a longer title.`
            : `No run matching "${title}" among the newest ${MAX_RUNS} runs of this worktree. Runs: ${runs.map(listed).join(", ") || "none yet"}. Use --run latest or --run <number> (1 is the newest).`;
        err(`${why}\nUsage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      const run = await readRun(store.directory, match.id, recapAt);
      if (!run) {
        err(`The run "${match.title}" is no longer in this worktree's progress file.\nUsage: ${USAGE_NAME} ${RECAP_USAGE}`);
        return 1;
      }
      out(recapText({ dashboard: run.dashboard, nowMs: recapAt.getTime(), workspace: root, historical: match.id !== runs[0]?.id, command: USAGE_NAME }));
      return 0;
    }
    if (first === "show") {
      const root = printedRoot();
      if (root === null) return 1;
      const store = await findStore(root);
      const { dashboard } = await readProgress(store.directory, now());
      const added = addedByOthersText(addedByOthers(await readLatestRun(store.directory), dashboard, options.agentId));
      out(`Worktree: ${root}\n${modeLine(await readQuestionMode())}\n\n${dashboardText(dashboard, now().getTime(), USAGE_NAME)}${added}`);
      return 0;
    }
    if (first === "uninstall") {
      const target = resolve(options.cwd, expandHome(parsedSpecial.positionals[0] ?? DEFAULT_LAUNCHER));
      const { launcher, skill } = await removeSetup({ launcherPath: target });
      const removed = [...launcher.removed, ...skill.removed];
      const kept = [...launcher.kept, ...skill.kept];
      if (!removed.length) out("Nothing to remove: neither the command nor the skill at these paths was written by this plugin.");
      for (const path of removed) out(`Removed ${path}`);
      if (kept.length) out(`Left alone, because this plugin didn't write ${kept.length === 1 ? "it" : "them"}: ${kept.join(", ")}`);
      out("Progress stays in ~/.local/state/fishbone-progress/. Remove the plugin itself in Orca: orca plugin uninstall lilykos.fishbone-progress");
      return 0;
    }
    const target = resolve(options.cwd, expandHome(parsedSpecial.positionals[0] ?? DEFAULT_LAUNCHER));
    out((await installLauncher(target)) ? `Installed the launcher at ${target}` : `The launcher at ${target} is already current`);
    return 0;
  }
  // A group on its own (`ticket`, `ticket --help`, `ticket bogus`) names no
  // command to record with: --help prints the group's commands, and anything
  // else is a usage error showing them (#292).
  if (isGroup(first) && !commands[`${first} ${second}`]) {
    let parsedGroup;
    try {
      parsedGroup = parseArgs({
        args: args.slice(1),
        options: { help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true,
      });
    } catch (error) {
      err(`${messageOf(error)}\nUsage: ${USAGE_NAME} ${first} <command> [options]`);
      return 1;
    }
    if (parsedGroup.values.help) {
      const [leaf] = parsedGroup.positionals;
      if (!leaf) {
        out(groupHelp(first));
        return 0;
      }
      if (parsedGroup.positionals.length === 1 && commands[`${first} ${leaf}`]) {
        out(leafHelp(`${first} ${leaf}`));
        return 0;
      }
      err(`Unknown command: ${first} ${parsedGroup.positionals.join(" ")}\n\n${groupHelp(first)}`);
      return 1;
    }
    if (!parsedGroup.positionals.length) {
      err(`No command given for "${first}".\n\n${groupHelp(first)}`);
      return 1;
    }
    err(`Unknown command: ${first} ${parsedGroup.positionals.join(" ")}\n\n${groupHelp(first)}`);
    return 1;
  }
  const twoWord = commands[`${first} ${second}`];
  const command = twoWord ?? commands[first];
  if (!command) {
    err(`Unknown command: ${[first, second].filter(Boolean).join(" ")}\n\n${help()}`);
    return 1;
  }
  const commandName = twoWord ? `${first} ${second}` : first;
  const rest = args.slice(twoWord ? 2 : 1);
  try {
    let parsed;
    try {
      // --help is a parsed boolean (#292), so it stops at `--` and is not
      // help when it is an option's value (`--note=--help`).
      parsed = parseArgs({
        args: rest,
        options: { ...(command.options ?? {}), help: { type: "boolean", short: "h" } },
        allowPositionals: true,
        strict: true,
      });
    } catch (error) {
      throw new UsageError(messageOf(error));
    }
    if (parsed.values.help) {
      out(leafHelp(commandName));
      return 0;
    }
    const maxPositionals = MAX_POSITIONALS[commandName];
    if (maxPositionals !== undefined && parsed.positionals.length > maxPositionals) {
      throw new UsageError(`Too many arguments for "${commandName}".`);
    }
    // Resolve ownership before taking the log lock. An inherited identity can
    // stand on its own if the lookup fails (#96), a supplied one cannot.
    let agentPlace: AgentPlacement | null = null;
    // Codex can strip the session environment from stdio servers. Verify a
    // fallback against the caller's checkout, never the coordinator's dashboard.
    // Keep it local to this invocation, even when the server handles many chats.
    const supplied = "orca-session-id" in parsed.values ? stringOption(parsed.values["orca-session-id"]) : undefined;
    if (supplied && !options.agentId && !options.terminalHandle) {
      const session = supplied.replace(/^orca_session_id:/, "");
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(session))
        throw new UsageError("Expected your Orca session UUID.");
      agentPlace = await lookupAgentPlacementOnce(session, options);
      if (!agentPlace?.path || canonicalForCompare(agentPlace.path) !== canonicalForCompare(findRoot(options.cwd)))
        throw new UsageError("Orca could not confirm that session in this worktree. Run ticket claim from your agent's shell.");
      options = { ...options, agentId: session };
    } else if ((command === commands["ticket claim"] || command === commands["question ask"]) && options.agentId && options.agentShow) {
      try {
        agentPlace = await lookupAgentPlacementWithRetries(options.agentId, options);
      } catch {
        agentPlace = null;
      }
    }
    const root = targetRoot();
    const store = await findStore(root);
    const mode = await readQuestionMode();
    const from: AnswerFrom = options.answerFrom ?? "agent";
    // #285: a claim this session made without its agent is repaired by this
    // command, with one lookup and no retries (the launch race is over by now). A
    // command that has no such claim looks nothing up. A claim writes its own owner,
    // so it never repairs, and neither does a command that can return no event.
    // #293: an answer that names no agent kind can never repair, so it is
    // recorded for the session and not asked again on later commands; an
    // answer of nothing records nothing and may still be retried next time.
    let repair: ReturnType<typeof ownerOf> | undefined;
    if (command !== commands["ticket claim"] && command.repairsOwner !== false && options.agentId && options.agentShow) {
      const session = options.agentId;
      const { dashboard } = await readProgress(store.directory, now());
      if (unownedClaims(dashboard, session).length && !(await repairUnavailable(store.directory, session))) {
        const place = agentPlace ?? (await lookupAgentPlacementOnce(options.agentId, options));
        if (place && !place.agentKind) await recordRepairUnavailable(store.directory, session);
        if (place) repair = ownerOf({ cwd: options.cwd, root, agentCwd: options.agentCwd, workspace: options.workspace, agentPlace: place });
      }
    }
    const message = await appendProgress(
      store.directory,
      now,
      async (state) => {
        // A record with no run would open an untitled run that the next start hides, so the
        // work would leave the dashboard. Only start makes a run.
        if (!state.dashboard.run && command !== commands.start) {
          throw new UsageError(`No run yet. Start one first: ${USAGE_NAME} start "<title>"`);
        }
        const finished = state.dashboard.run?.finished;
        if (finished && command !== commands.start && !command.allowedWhenFinished) {
          throw new UsageError(`The run "${state.dashboard.run!.title}" is finished. Start new work with: ${USAGE_NAME} start "<title>"`);
        }
        // The repairs come first, from the log as it is before this command, so a
        // command that removes the ticket still leaves its owner's repair valid.
        const repairs = repair ? ownerRepairs(state.dashboard, options.agentId, repair) : [];
        const { event, message: summary } = await command.run({
          positionals: parsed.positionals,
          values: parsed.values,
          state,
          cwd: options.cwd,
          root,
          mode,
          from,
          session: options.agentId,
          terminalHandle: options.terminalHandle,
          agentCwd: options.agentCwd,
          workspace: options.workspace,
          agentPlace,
        });
        const added = command === commands.start ? "" : addedByOthersText(addedByOthers(state.events, state.dashboard, options.agentId));
        const by = <T extends EventDraft>(draft: T) => ({ ...draft, by: options.agentId });
        const own = event === null ? [] : Array.isArray(event) ? event : [event];
        const drafted = repairs.length || own.length ? [...repairs, ...own].map(by) : null;
        return { event: drafted, result: `${summary}${added}` };
      },
      (text) => saveRunCopy(root, text),
    );
    out(message);
    return 0;
  } catch (error) {
    if (error instanceof UsageError || error instanceof InvalidEvent) {
      err(`${error.message}\nUsage: ${USAGE_NAME} ${command.usage}`);
      return 1;
    }
    throw error;
  }
}

function isMain(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  runCli(process.argv.slice(2), {
    cwd: process.cwd(),
    program: programName(),
    // Orca gives every agent session ORCA_AGENT_SESSION_ID; the plugin's
    // agent-launch hook sets the workspace for subagents in their own checkouts.
    agentId: process.env.FISHBONE_PROGRESS_AGENT_ID || process.env.ORCA_AGENT_SESSION_ID || undefined,
    terminalHandle: process.env.ORCA_TERMINAL_HANDLE || undefined,
    // PROGRESS_AGENT_CWD is what the launch hook sets (#162).
    agentCwd: process.env.PROGRESS_AGENT_CWD || undefined,
    // The dashboard the coordinator named (#90), when it did.
    dashboard: dashboardFromEnv(),
    // Where Orca's own CLI says this session is, which is what a ticket claim
    // needs for the panel to find its live agent (#96).
    agentShow: lookupAgentPlacement,
    // The workspace Orca opened the session's terminal in, which is where the
    // work happens even when the command runs in the coordinator's checkout.
    workspace: {
      id: process.env.ORCA_WORKSPACE_ID || undefined,
      path: process.env.ORCA_WORKSPACE_ROOT || process.env.ORCA_WORKTREE_PATH || undefined,
    },
  }).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(messageOf(error));
      console.error(`Usage: ${programName()} <command> [--dashboard <path>]`);
      process.exitCode = 1;
    },
  );
}
