// Orca stand-in for `@getpaseo/plugin/server`: runs upstream's index.server.ts
// inside an Orca plugin worker. RPC handlers become `orca.panels.handle`
// handlers, and registered settings read Orca's plugin settings.
//
// No `defineAgentTool` export: upstream's server/tool.ts checks for it and
// leaves the Progress agent tools off, because Orca plugins can't contribute
// tools to agents. Agents use the `orca-progress` command instead.
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import { findRoot, outside } from "../server/paths.ts";
import { appendProgress, readLatestRun, readProgress, type EventDraft } from "../server/progress-file.ts";
import { findStore, saveRunCopy } from "../server/store.ts";
import { planAnswer } from "../server/cli.ts";
import type { Question } from "../shared/dashboard.ts";
import { planReview, reviewRequest, type ReviewReply } from "../shared/rpc.ts";
import type { output as ZodOutput, ZodType } from "zod";
import type { PluginRpcContract, SettingsDefinition } from "./plugin.ts";
import { agentSnapshot, workspaceSnapshot, type OrcaWorkspaceRow } from "./client-core.ts";

type Disposable = { dispose(): void };

// The slice of Orca's worker API (`orca` in `activate(orca)`) the adapter calls.
export interface OrcaServerApi {
  panels: { handle(name: string, handler: (input: unknown, context: unknown) => unknown): Disposable };
  host: { call(method: string, params?: unknown): Promise<unknown> };
  settings: { get(key: string): Promise<unknown>; onDidChange(listener: (change: { key: string }) => void): Disposable };
  log(message: string): void;
}

export type PluginCleanup = () => void | Promise<void>;
// Upstream reads `paseo` only to ask whether Paseo's agent tools are on. There
// is no Paseo in Orca, so it is always undefined.
export interface PluginHandlerContext {
  paseo?: any;
}
export type PluginSettingsState<Schema extends ZodType> =
  | { status: "ready"; revision: string; values: ZodOutput<Schema> }
  | { status: "invalid"; revision: string; error: string };
export interface PluginSettings<Schema extends ZodType> {
  read(): Promise<PluginSettingsState<Schema>>;
  subscribe(listener: (state: PluginSettingsState<Schema>) => void | Promise<void>): PluginCleanup;
}
export interface PluginServerContext {
  handle<InputSchema extends ZodType, OutputSchema extends ZodType>(
    contract: PluginRpcContract<InputSchema, OutputSchema>,
    handler: (input: ZodOutput<InputSchema>, context: PluginHandlerContext) => unknown,
  ): void;
  registerSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): PluginSettings<Schema>;
  // Paseo's agent lifecycle hooks. Orca has no Paseo agent sessions, so nothing
  // ever fires them: upstream's tool.ts registers one, and it simply never runs.
  before(name: string, handler: (input: any) => unknown): PluginCleanup;
  after(name: string, handler: (input: any) => unknown): PluginCleanup;
}
export type PluginServerContribution = (server: PluginServerContext) => PluginCleanup | void;
// Types upstream's tool files name; nothing in Orca produces them.
export type AgentToolContext = any;
export interface AgentToolDefinition {
  name: string;
  title?: string;
  description: string;
  input: any;
  execute(input: any, context: AgentToolContext): AgentToolResult | Promise<AgentToolResult>;
}
export type AgentToolResult = any;
export type PluginSessionOpenRequest = { tools: AgentToolDefinition[]; [key: string]: unknown };

// Orca hands a thrown error's `code` to the panel when it is a host error code.
export class RequestError extends Error {
  readonly code: "invalid_params" | "unavailable";
  constructor(code: "invalid_params" | "unavailable", message: string) {
    super(message);
    this.code = code;
  }
}

type WorkspaceRow = { id: string; path: string; hostId: string | null };

// The directory of a workspace Orca lists on this computer. A panel names a
// workspace by id, and the worker never reads a path the panel sends.
export async function resolveWorkspace(orca: OrcaServerApi, workspaceId: string): Promise<{ directory: string } | { unavailable: "remote" | "unknown" }> {
  const list = (await orca.host.call("workspace.list", {})) as { workspaces?: WorkspaceRow[] } | undefined;
  const row = list?.workspaces?.find((workspace) => workspace.id === workspaceId);
  if (!row) return { unavailable: "unknown" };
  if (row.hostId !== null && row.hostId !== "local") return { unavailable: "remote" };
  return { directory: row.path };
}

const UNAVAILABLE = {
  unknown: "This isn't a workspace Orca knows on this computer.",
  remote: "Progress isn't available for remote workspaces yet.",
};

export function createServerContext(orca: OrcaServerApi): PluginServerContext {
  return {
    before: () => () => {},
    after: () => () => {},
    handle(contract, handler) {
      orca.panels.handle(contract.name, async (raw) => {
        const parsed = await contract.input.safeParseAsync(raw ?? {});
        if (!parsed.success) throw new RequestError("invalid_params", parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; "));
        const input = parsed.data as Record<string, unknown>;
        if (typeof input.workspaceId === "string") {
          const workspace = await resolveWorkspace(orca, input.workspaceId);
          if ("unavailable" in workspace) throw new RequestError("unavailable", UNAVAILABLE[workspace.unavailable]);
          input.workspaceDirectory = workspace.directory;
        }
        // Paseo sends answers over a JSON transport; Orca accepts only plain
        // JSON, so an answer is sent as that JSON (dates as text, no undefined).
        const output = await handler(input as never, {});
        return output === undefined ? null : JSON.parse(JSON.stringify(output));
      });
    },
    registerSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): PluginSettings<Schema> {
      const fields = Object.keys((definition.schema as unknown as { shape?: object }).shape ?? {});
      const prefix = `${definition.id}.`;
      const read = async (): Promise<PluginSettingsState<Schema>> => {
        const stored: Record<string, unknown> = {};
        for (const field of fields) {
          const value = await orca.settings.get(prefix + field);
          if (value !== undefined) stored[field] = value;
        }
        const revision = JSON.stringify(stored);
        const parsed = definition.schema.safeParse(stored);
        if (!parsed.success) return { status: "invalid", revision, error: parsed.error.message };
        return { status: "ready", revision: JSON.stringify(parsed.data), values: parsed.data };
      };
      return {
        read,
        subscribe(listener) {
          const subscription = orca.settings.onDidChange(({ key }) => {
            if (key.startsWith(prefix)) void read().then(listener);
          });
          return () => subscription.dispose();
        },
      };
    },
  };
}

// Orca answers a request with at most 1 MiB. A page reply is budgeted in UTF-8
// bytes of the complete JSON, with headroom for the transport's envelope.
const MAX_PAGE_BYTES = 900 * 1024;

// An answer's reply, as upstream's Copy button writes it (replyWithChoice),
// on one line, with nothing that a terminal would take as a key: C0 controls,
// DEL and the C1 controls (8-bit escapes such as U+009B) go.
function answerReply(question: { id: string; title: string }, choice: string): string {
  const oneLine = (value: string) =>
    value
      .replace(/[\u0000-\u001f\u007f-\u009f]+/g, (run) => (/[\r\n\t]/.test(run) ? " " : ""))
      .replace(/ +/g, " ")
      .trim();
  return `${question.id} (${oneLine(question.title)}): ${oneLine(choice)}`;
}

// What panels need from the worker for upstream's useWorkspace and useAgent:
// Orca lets only workers list workspaces and past agent sessions.
export function registerOrcaRequests(orca: OrcaServerApi): void {
  orca.panels.handle("adapter.workspace", async (input) => {
    const { workspaceId } = (input ?? {}) as { workspaceId?: string };
    const list = (await orca.host.call("workspace.list", { includeStatus: true })) as { workspaces?: OrcaWorkspaceRow[] } | undefined;
    const row = list?.workspaces?.find((workspace) => workspace.id === workspaceId);
    return row ? workspaceSnapshot(row) : null;
  });
  orca.panels.handle("adapter.workspaces", async () => {
    const list = (await orca.host.call("workspace.list", { includeStatus: true })) as { workspaces?: OrcaWorkspaceRow[] } | undefined;
    return (list?.workspaces ?? []).filter((row) => row.hostId === null || row.hostId === "local").map(workspaceSnapshot);
  });
  // Shows another workspace in Orca, as clicking it in the sidebar does (#74).
  // Only a deliberate press reaches this: nothing moves the owner's window by
  // itself, and a workspace Orca no longer lists is refused.
  orca.panels.handle("adapter.open-workspace", async (input) => {
    const { workspaceId } = (input ?? {}) as { workspaceId?: unknown };
    if (typeof workspaceId !== "string" || !workspaceId) return { opened: false };
    const list = (await orca.host.call("workspace.list", {}).catch(() => null)) as { workspaces?: { id: string }[] } | null;
    if (!list?.workspaces?.some((workspace) => workspace.id === workspaceId)) return { opened: false };
    await orca.host.call("workspace.open", { workspaceId });
    return { opened: true };
  });
  // Paseo opens the agent's chat; Orca shows the agent's terminal.
  orca.panels.handle("adapter.open-agent", async (input) => {
    const { agentId } = (input ?? {}) as { agentId?: string };
    const live = (await orca.host.call("agents.list", {}).catch(() => null)) as { agents?: { terminalId: string | null; sessionId?: string | null }[] } | null;
    const terminalId = live?.agents?.find((agent) => agent.sessionId === agentId)?.terminalId;
    if (!agentId || !terminalId) return { opened: false };
    await orca.host.call("terminal.focus", { terminalId });
    return { opened: true };
  });
  // Orca's improvement on Copy: the panel records the user's answer and types
  // it into the terminal of the agent that asked (#47). The log records who
  // asked (each event's `by`, the agent's Orca session). When no such terminal
  // is live the panel is told why, and never sends the answer elsewhere.
  type AnswerReason = "unknown" | "not_open" | "no_session" | "asker_gone" | "not_answered" | "not_panel";
  type AnswerRecordResult =
    | { state: "recorded"; answer: { choice: string; source: "panel" } }
    | { state: "unchanged" }
    | { state: "conflict"; recorded: { choice: string; source: "panel" | "agent" } }
    | { state: "invalid"; message: string };
  type AnswerTarget =
    | { available: true; terminalId: string; title: string | null; question: Question; root: string; store: string }
    | { available: false; reason: AnswerReason };
  // The deliveries running right now, by workspace and question. One worker
  // serves the panel and the status-bar popover, and both can ask at once;
  // without this, two host calls could type the same answer twice (#47 review).
  // Kept in memory, not on disk: the progress-file lock must not be held across
  // a host call, which would block the agent's own `question answer`.
  const delivering = new Set<string>();
  // Where a panel's question or review lives: the workspace's own worktree, and
  // the log the command writes. The panel's path is never used.
  const runStore = async (workspaceId: string) => {
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    const root = findRoot(workspace.directory);
    return { root, store: findStore(root).directory };
  };
  // The question a panel names, as the resolved workspace's latest run has it.
  const answerQuestion = async (workspaceId: string, questionId: string) => {
    const place = await runStore(workspaceId);
    if (!place) return null;
    const asked = (await readLatestRun(place.store)).findLast((event) => event.type === "question.ask" && event.id === questionId);
    const { dashboard } = await readProgress(place.store);
    // An answered question still needs its terminal, for a retried delivery.
    const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
    return { ...place, asked, question };
  };
  const answerTarget = async (workspaceId: unknown, questionId: unknown): Promise<AnswerTarget> => {
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { available: false, reason: "unknown" };
    const found = await answerQuestion(workspaceId, questionId);
    if (!found) return { available: false, reason: "unknown" };
    if (!found.question) return { available: false, reason: "not_open" };
    // Asked outside Orca, or by an agent whose session the log never learned.
    if (!found.asked?.by) return { available: false, reason: "no_session" };
    const live = (await orca.host.call("agents.list", { workspaceId }).catch(() => null)) as {
      agents?: { terminalId: string | null; title: string | null; sessionId?: string | null }[];
    } | null;
    const agent = live?.agents?.find((each) => each.sessionId === found.asked!.by && each.terminalId);
    if (!agent) return { available: false, reason: "asker_gone" };
    return { available: true, terminalId: agent.terminalId!, title: agent.title, question: found.question, root: found.root, store: found.store };
  };
  orca.panels.handle("adapter.answer-target", async (input) => {
    const { workspaceId, questionId } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown };
    const target = await answerTarget(workspaceId, questionId);
    return target.available ? { available: true, terminalId: target.terminalId, title: target.title } : { available: false, reason: target.reason };
  });
  // Records the user's answer before anything is typed anywhere (#47). The
  // panel names an option or its own words; the worker checks the question is
  // open in the workspace it resolved, and appends the event under the same
  // lock the agent's command uses, so a repeat records nothing and a different
  // answer is a conflict rather than a silent overwrite.
  orca.panels.handle("adapter.record-answer", async (input) => {
    const { workspaceId, questionId, option, text, replace } = (input ?? {}) as {
      workspaceId?: unknown;
      questionId?: unknown;
      option?: unknown;
      text?: unknown;
      replace?: unknown;
    };
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) {
      return { state: "invalid", message: "The panel needs a workspace and a question." };
    }
    // The option letter the panel shows, or the user's own words. Neither is
    // trusted until the question in the log agrees; an empty one is refused.
    const choice = typeof option === "string" && option ? option : typeof text === "string" ? text : "";
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown };
    const { root, store } = place;
    return appendProgress(
      store,
      () => new Date(),
      ({ dashboard }): { event: EventDraft | null; result: AnswerRecordResult } => {
        const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
        if (!question) return { event: null, result: { state: "invalid", message: `${questionId} isn't open in this run.` } };
        const plan = planAnswer(question, choice, undefined, "panel", { replace: replace === true });
        if (plan.kind === "invalid" || plan.kind === "acknowledge") return { event: null, result: { state: "invalid", message: plan.message } };
        if (plan.kind === "unchanged") return { event: null, result: { state: "unchanged" } };
        if (plan.kind === "conflict") {
          const recorded = question.answer!;
          return { event: null, result: { state: "conflict", recorded: { choice: recorded.choice, source: recorded.source ?? "agent" } } };
        }
        return {
          event: { type: "question.answer" as const, id: question.id, choice: plan.choice, words: plan.words, changedCourse: plan.changedCourse, source: "panel" as const },
          result: { state: "recorded", answer: { choice: plan.choice, source: "panel" } },
        };
      },
      (text) => saveRunCopy(root, text),
    );
  });
  // The owner's review of one deliverable (#53), recorded like an answer: the
  // panel names the deliverable and the verdict, and the worker proves the
  // deliverable is in the run it resolved before appending the event. It never
  // messages an agent, starts one, opens a file or settles a ticket: a review is
  // the owner's record, not work.
  orca.panels.handle("adapter.record-review", async (input) => {
    const parsed = reviewRequest.safeParse(input ?? {});
    if (!parsed.success) {
      return { state: "invalid", message: parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ") } satisfies ReviewReply;
    }
    const { workspaceId, deliverableId, state, expectAddedAt, comment } = parsed.data;
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown } satisfies ReviewReply;
    // One clock reading for the event and the reply, so the panel is told the
    // time its line actually carries.
    const at = new Date();
    return appendProgress(
      place.store,
      () => at,
      ({ dashboard }): { event: EventDraft | null; result: ReviewReply } => {
        const plan = planReview(
          dashboard.deliverables.find((deliverable) => deliverable.id === deliverableId),
          deliverableId,
          state,
          expectAddedAt,
          comment,
        );
        if (plan.kind === "invalid") return { event: null, result: { state: "invalid", message: plan.message } };
        return {
          // No `by`: the panel recorded it, so the log says the owner reviewed it.
          event: { type: "deliverable.review" as const, id: deliverableId, state, comment: plan.comment },
          result: { state: "recorded", review: { state, ...(plan.comment ? { comment: plan.comment } : {}), at: at.toISOString() } },
        };
      },
      (text) => saveRunCopy(place.root, text),
    );
  });
  // Types the answer the log holds into the asking agent's terminal. Nothing
  // the panel sends is typed: the reply is built from the log, on one line.
  // "accepted" is Orca taking the text, never the agent reading or acting on
  // it; the agent's own `question answer` is the acknowledgment (#47).
  orca.panels.handle("adapter.deliver-answer", async (input) => {
    const { workspaceId, questionId } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown };
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { state: "unavailable", reason: "unknown" };
    const key = `${workspaceId}:${questionId}`;
    if (delivering.has(key)) return { state: "in_progress" };
    delivering.add(key);
    try {
      const target = await answerTarget(workspaceId, questionId);
      if (!target.available) return { state: "unavailable", reason: target.reason };
      const answer = target.question.answer;
      if (!answer) return { state: "unavailable", reason: "not_answered" };
      // Only the user's own recorded answer is typed: an answer the agent wrote
      // with its command is the agent's, not something the panel repeats.
      if (answer.source !== "panel") return { state: "unavailable", reason: "not_panel" };
      if (answer.delivery?.state === "accepted") return { state: "already" };
      // Which telling of Q1 this is: a hand-edited or older log can reuse a
      // question id in a new run, and answer it the same way, while the text is
      // on its way.
      const askedAt = target.question.askedAt;
      const answeredAt = answer.at;
      const reply = answerReply(target.question, answer.choice);
      let reason: string | null = null;
      try {
        const result = (await orca.host.call("terminal.sendText", { terminalId: target.terminalId, text: reply, enter: true })) as { accepted?: boolean } | null;
        if (!result?.accepted) reason = "Orca didn't accept the text for the terminal.";
      } catch (error) {
        reason = (error instanceof Error ? error.message : String(error)).slice(0, 200);
      }
      const delivery = reason ? { state: "failed" as const, reason } : { state: "accepted" as const };
      await appendProgress(
        target.store,
        () => new Date(),
        ({ dashboard }) => {
          // The question or its answer changed while the text was on its way:
          // record nothing against a telling of Q1 that never got the text.
          const question = dashboard.questions.answered.find(
            (candidate) => candidate.id === questionId && candidate.askedAt === askedAt && candidate.answer?.at === answeredAt,
          );
          return question ? { event: { type: "question.update" as const, id: question.id, delivery }, result: null } : { event: null, result: null };
        },
        (text) => saveRunCopy(target.root, text),
      );
      return reason ? { state: "failed", reason } : { state: "accepted" };
    } finally {
      // A failure releases it too, so a retry can try again.
      delivering.delete(key);
    }
  });
  // A path a panel names, if it is inside the focused workspace on this
  // computer: the workspace and the path relative to it. Links are resolved,
  // so a symlink can't lead out. A panel pins the workspace it showed, so a
  // request that outlived a focus switch is refused instead of acting in the
  // workspace that replaced it (#46); the worker still resolves the workspace
  // itself, and a relative path is relative to it (#12).
  const insideFocused = async (path: unknown, pinned: unknown) => {
    if (typeof path !== "string" || !path) return null;
    const context = (await orca.host.call("workspace.readContext", {}).catch(() => null)) as { workspaceId?: string } | null;
    if (!context?.workspaceId) return null;
    if (typeof pinned === "string" && pinned && pinned !== context.workspaceId) return null;
    const workspace = await resolveWorkspace(orca, context.workspaceId);
    if ("unavailable" in workspace) return null;
    const [root, file] = await Promise.all([realpath(workspace.directory), realpath(resolve(workspace.directory, path)).catch(() => null)]);
    if (!file) return null;
    const inside = relative(root, file);
    if (!inside || outside(inside)) return null;
    return { workspaceId: context.workspaceId, file, inside };
  };
  // Paseo opens a local Markdown link in a tab; Orca opens it in an editor tab.
  orca.panels.handle("adapter.open-file", async (input) => {
    const { path, workspaceId } = (input ?? {}) as { path?: unknown; workspaceId?: unknown };
    const target = await insideFocused(path, workspaceId);
    if (!target) return { opened: false };
    // Orca takes the path relative to the workspace (checked in Orca, #5).
    await orca.host.call("editor.open", { workspaceId: target.workspaceId, path: target.inside });
    return { opened: true };
  });
  // An HTML deliverable, for the panel's sandboxed preview, or why it can't
  // be shown there (the panel then opens it in an Orca tab).
  orca.panels.handle("adapter.read-page", async (input) => {
    const { path, workspaceId } = (input ?? {}) as { path?: unknown; workspaceId?: unknown };
    const target = await insideFocused(path, workspaceId);
    if (!target) return { error: "outside" };
    // Web pages only, judged by the real file after links (#13).
    if (!/\.html?$/i.test(target.file)) return { error: "not_page" };
    const info = await stat(target.file).catch(() => null);
    if (!info?.isFile()) return { error: "missing" };
    // A file over the budget can't come back under it: JSON only adds bytes.
    if (info.size > MAX_PAGE_BYTES) return { error: "too_large" };
    const html = await readFile(target.file, "utf8");
    const reply = { html, name: basename(target.file) };
    // Orca carries the whole reply as UTF-8 JSON, where non-ASCII characters
    // and escaped quotes take more than one byte (#46).
    if (Buffer.byteLength(JSON.stringify(reply), "utf8") > MAX_PAGE_BYTES) return { error: "too_large" };
    return reply;
  });
  orca.panels.handle("adapter.agent", async (input) => {
    const { workspaceId, agentId } = (input ?? {}) as { workspaceId?: string; agentId?: string };
    if (!agentId) return null;
    const live = (await orca.host.call("agents.list", workspaceId ? { workspaceId } : {}).catch(() => null)) as {
      agents?: {
        terminalId: string | null;
        title: string | null;
        agent?: string | null;
        state: "working" | "blocked" | "waiting" | "done";
        sessionId?: string | null;
      }[];
    } | null;
    const agent = live?.agents?.find((each) => each.sessionId === agentId);
    if (agent) return { ...agentSnapshot(agent), terminalId: agent.terminalId };
    const history = (await orca.host.call("agent.listSessions", { ...(workspaceId ? { workspaceId } : {}), limit: 200 }).catch(() => null)) as {
      sessions?: { sessionId: string; title: string }[];
    } | null;
    const session = history?.sessions?.find((each) => each.sessionId === agentId);
    return session ? { ...agentSnapshot({ title: session.title, state: null }), terminalId: null } : null;
  });
}
