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
import { readLatestRun, readProgress } from "../server/progress-file.ts";
import { findStore } from "../server/store.ts";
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
  // Paseo opens the agent's chat; Orca shows the agent's terminal.
  orca.panels.handle("adapter.open-agent", async (input) => {
    const { agentId } = (input ?? {}) as { agentId?: string };
    const live = (await orca.host.call("agents.list", {}).catch(() => null)) as { agents?: { terminalId: string | null; sessionId?: string | null }[] } | null;
    const terminalId = live?.agents?.find((agent) => agent.sessionId === agentId)?.terminalId;
    if (!agentId || !terminalId) return { opened: false };
    await orca.host.call("terminal.focus", { terminalId });
    return { opened: true };
  });
  // Orca's improvement on Copy: Send types the reply into the terminal of the
  // agent that asked. The log records who asked (each event's `by`, the
  // agent's Orca session); Send shows only while that agent is live.
  const answerTarget = async (workspaceId: unknown, questionId: unknown) => {
    if (typeof workspaceId !== "string" || typeof questionId !== "string") return null;
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    const store = findStore(findRoot(workspace.directory)).directory;
    const asked = (await readLatestRun(store)).findLast((event) => event.type === "question.ask" && event.id === questionId);
    const open = (await readProgress(store)).dashboard.questions.open.find((question) => question.id === questionId);
    if (!asked?.by || !open) return null;
    const live = (await orca.host.call("agents.list", { workspaceId }).catch(() => null)) as {
      agents?: { terminalId: string | null; title: string | null; sessionId?: string | null }[];
    } | null;
    const agent = live?.agents?.find((each) => each.sessionId === asked.by && each.terminalId);
    return agent ? { terminalId: agent.terminalId!, title: agent.title, question: open } : null;
  };
  orca.panels.handle("adapter.answer-target", async (input) => {
    const { workspaceId, questionId } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown };
    const target = await answerTarget(workspaceId, questionId);
    return target ? { terminalId: target.terminalId, title: target.title } : null;
  });
  orca.panels.handle("adapter.send-answer", async (input) => {
    const { workspaceId, questionId, letter } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown; letter?: unknown };
    const target = await answerTarget(workspaceId, questionId);
    if (!target || typeof letter !== "string" || !target.question.options.some((option) => option.letter === letter)) return { sent: false };
    // Upstream's reply (client/questions.tsx, replyWithChoice), on one line,
    // with nothing that a terminal would read as a key.
    const title = target.question.title.replace(/[\u0000-\u001f\u007f]+/g, (run) => (/[\r\n\t]/.test(run) ? " " : "")).replace(/ +/g, " ").trim();
    const reply = `${target.question.id} (${title}): ${letter}`;
    const result = (await orca.host.call("terminal.sendText", { terminalId: target.terminalId, text: reply, enter: true })) as { accepted?: boolean } | null;
    return { sent: Boolean(result?.accepted) };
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
      agents?: { terminalId: string | null; title: string | null; state: "working" | "blocked" | "waiting" | "done"; sessionId?: string | null }[];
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
