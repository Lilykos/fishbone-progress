// The parts of the client adapter that need no React: settings and focus
// stores over an Orca panel's global `orca`, and the mappings from Orca's
// workspace and agent rows to the snapshots upstream's client reads.
import type { output as ZodOutput, ZodType } from "zod";
import type { SettingsDefinition } from "./plugin.ts";
import { oneLine } from "../shared/format.ts";
import { messageOf } from "../client/errors.ts";

type Disposable = { dispose(): void };

// The slice of an Orca HTML panel's global `orca` the adapter calls.
// Exported for tests.
export interface OrcaFrame {
  plugin: { request(name: string, input?: unknown, options?: { timeoutMs?: number }): Promise<unknown> };
  settings: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    onDidChange(listener: (change: { key: string }) => void): Disposable;
  };
  host: { call(method: string, params?: unknown): Promise<unknown> };
  on(event: string, handler: (payload: unknown) => void): Disposable | void;
}

export function orcaFrame(): OrcaFrame {
  const frame = (globalThis as { orca?: OrcaFrame }).orca;
  if (!frame) throw new Error("Orca's panel API is missing: this page must run in an Orca panel.");
  return frame;
}

type Store<T> = { get(): T; subscribe(listener: () => void): () => void };

function emitter() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit() {
      for (const listener of [...listeners]) listener();
    },
  };
}

// Upstream's SettingsState, over Orca's plugin settings, one key per field:
// `<definition id>.<field>`, as orca-plugin.json declares them.
export type SettingsState<Schema extends ZodType> = (
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "invalid"; error: string; revision: string }
  | { status: "ready"; values: ZodOutput<Schema>; revision: string }
) & {
  saving: boolean;
  saveError: string | null;
  save(values: ZodOutput<Schema>, revision: string): Promise<boolean>;
  reset(): Promise<boolean>;
  reload(): Promise<void>;
};

export function createSettingsStore<Schema extends ZodType>(frame: OrcaFrame, definition: SettingsDefinition<Schema>) {
  const fields = Object.keys((definition.schema as unknown as { shape?: object }).shape ?? {});
  const prefix = `${definition.id}.`;
  const changes = emitter();
  type Base = { status: "loading" } | { status: "error"; error: string } | { status: "invalid"; error: string; revision: string } | { status: "ready"; values: ZodOutput<Schema>; revision: string };
  let base: Base = { status: "loading" };
  let saving = false;
  let saveError: string | null = null;
  let state: SettingsState<Schema>;

  const publish = () => {
    state = { ...base, saving, saveError, save, reset, reload } as SettingsState<Schema>;
    changes.emit();
  };

  const read = async (): Promise<Base> => {
    const stored: Record<string, unknown> = {};
    for (const field of fields) {
      const value = await frame.settings.get(prefix + field);
      if (value !== undefined) stored[field] = value;
    }
    const parsed = definition.schema.safeParse(stored);
    if (!parsed.success) return { status: "invalid", error: parsed.error.issues.map((issue) => issue.message).join("; "), revision: JSON.stringify(stored) };
    return { status: "ready", values: parsed.data, revision: JSON.stringify(parsed.data) };
  };

  async function reload() {
    try {
      base = await read();
    } catch (error) {
      base = { status: "error", error: messageOf(error) };
    }
    publish();
  }

  async function write(values: Record<string, unknown>): Promise<boolean> {
    saving = true;
    publish();
    try {
      for (const field of fields) await frame.settings.set(prefix + field, values[field]);
      saveError = null;
      return true;
    } catch (error) {
      saveError = messageOf(error);
      return false;
    } finally {
      saving = false;
      await reload();
    }
  }

  async function save(values: ZodOutput<Schema>, revision: string): Promise<boolean> {
    const current = await read().catch(() => null);
    if (!current || !("revision" in current) || current.revision !== revision) {
      saveError = "These settings changed somewhere else. Check them and try again.";
      if (current) base = current;
      publish();
      return false;
    }
    return write(values as Record<string, unknown>);
  }

  async function reset(): Promise<boolean> {
    return write(definition.schema.parse({}) as Record<string, unknown>);
  }

  frame.settings.onDidChange(({ key }) => {
    if (key.startsWith(prefix)) void reload();
  });
  publish();
  return { get: () => state, subscribe: changes.subscribe, load: reload };
}

// The workspace focused in Orca's window, by id, or null when none is.
export function createFocusStore(frame: OrcaFrame): Store<string | null> & { load(): Promise<void> } {
  const changes = emitter();
  let current: string | null | undefined;
  const set = (context: { workspaceId?: string } | null | undefined) => {
    const next = context?.workspaceId ?? null;
    if (next === current) return;
    current = next;
    changes.emit();
  };
  let heard = false;
  frame.on("workspace.changed", (payload: unknown) => {
    heard = true;
    // A null payload names no workspace change: ignore it rather than
    // clearing the focus the last real event set (#310 review).
    if (payload === null || payload === undefined) return;
    set((payload as { context: { workspaceId?: string } | null }).context);
  });
  return {
    get: () => current ?? null,
    subscribe: changes.subscribe,
    async load() {
      const workspaceId = await focusedWorkspaceId(frame).catch(() => null);
      // An event heard while reading is newer than the read.
      if (!heard) set(workspaceId ? { workspaceId } : null);
    },
  };
}

// Orca's workspace.list row, with includeStatus: the one workspace row type
// (#300). adapter/server.ts re-exports it on the worker surface beside
// listWorkspaces; the worker, the attention look and the panel snapshot below
// all read this shape, normalized by listWorkspaces (branch/hostId always
// present, null when Orca omits them).
export type OrcaWorkspaceRow = {
  id: string;
  kind?: "worktree" | "folder";
  name: string;
  project?: string | null;
  projectId?: string | null;
  path: string;
  branch?: string | null;
  hostId: string | null;
  status?: { state: "working" | "permission" | "done" | "active" | "inactive"; lastActivityAt?: number | null };
};

// Whether Orca runs this workspace on this computer: the one local-host
// predicate (#300), null host included.
export function isLocalWorkspace(row: { hostId?: string | null }): boolean {
  return row.hostId == null || row.hostId === "local";
}

// Orca's host calls have no timeout of their own, so one that never settles
// would leave its caller waiting for good (#300): the panel request behind
// resolveWorkspace, a Needs you look, the attention poll. A call races this
// bound — the agent scan's 2 s precedent — and the caller degrades instead
// of hanging. A refusal still throws, as it always did; only an unanswered
// call is HOST_TIMED_OUT. Defined here so the panel's focus store and the
// worker's readers share the one bound; adapter/server.ts re-exports it.
export const HOST_CALL_TIMEOUT_MS = 2_000;

export const HOST_TIMED_OUT = Symbol("host call timed out");
export async function timedHostCall<T>(call: Promise<T>): Promise<T | typeof HOST_TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof HOST_TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(HOST_TIMED_OUT), HOST_CALL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, late]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// The focused workspace's id, the one reader (#300): unanswered throws like a
// refusal, so callers keep their refused-focus handling; none focused is null.
export async function focusedWorkspaceId(orca: { host: { call(method: string, params?: unknown): Promise<unknown> } }): Promise<string | null> {
  const context = await timedHostCall(orca.host.call("workspace.readContext", {}) as Promise<{ workspaceId?: string } | null>);
  if (context === HOST_TIMED_OUT) throw new Error(`workspace.readContext timed out after ${HOST_CALL_TIMEOUT_MS} ms`);
  return context?.workspaceId ?? null;
}

// Paseo's workspace snapshot, as far as Orca can say. Upstream reads its
// `directory` and whether its `status` is "running".
export function workspaceSnapshot(row: OrcaWorkspaceRow) {
  const state = row.status?.state;
  return {
    id: row.id,
    local: isLocalWorkspace(row),
    projectId: row.projectId ?? "",
    projectDisplayName: row.project ?? row.name,
    projectRootPath: row.path,
    directory: row.path,
    projectKind: row.kind === "worktree" ? ("git" as const) : ("directory" as const),
    kind: row.kind === "worktree" ? ("worktree" as const) : ("directory" as const),
    name: row.name,
    // #55: the panel names the focused workspace's branch in its run header.
    branch: row.branch,
    title: null,
    status: state === "working" ? ("running" as const) : state === "permission" ? ("needs_input" as const) : ("done" as const),
  };
}
export type WorkspaceSnapshot = ReturnType<typeof workspaceSnapshot>;

// Paseo's agent snapshot, as far as Orca can say: its title, and whether it
// waits on the user. Orca shows an agent waiting for permission as blocked.
// `agent` is Orca's agent kind (`claude`, `codex`, `pi`, ...), which the ticket
// rows draw a mark for (#74); a session Orca only remembers from history has none.
export function agentSnapshot(agent: { title: string | null; state: "working" | "blocked" | "waiting" | "done" | null; agent?: string | null }) {
  const blocked = agent.state === "blocked";
  return {
    title: agent.title,
    agent: agent.agent ?? null,
    requiresAttention: blocked,
    attentionReason: blocked ? ("permission" as const) : null,
    status: (agent.state === "working" || blocked ? "running" : "idle") as "running" | "idle" | "error",
  };
}
// The workspace Orca found a session's live agent in (#89). A ticket's owner
// usually runs in its own worktree, not in the workspace the panel shows, so the
// worker looks for it and says where it found it.
export type AgentPlace = { id: string; name: string; path: string };

export type AgentSnapshot = ReturnType<typeof agentSnapshot> & {
  workspace?: AgentPlace | null;
};

// What the agent recorded on a ticket is doing, as far as Orca can say (#48).
// "unavailable" is a ticket whose recorded agent Orca no longer lists: a live
// or archived session should exist for one it does.
export type AgentActivity = "working" | "permission" | "idle" | "unavailable";

// What a panel tells the worker about a ticket's owner (#96): the Orca session
// id the claim recorded, and where and how it recorded the work. Orca's plugin
// API reports a live agent by the agent's own session id, never by the Orca one,
// so a claim with no workspace and kind is unknown to the panel.
export type AgentOwnerLookup = {
  // Absent for a terminal claim with no session id (#168), which names its terminal.
  agentId?: string;
  terminalId?: string;
  workspaceId?: string;
  agentKind?: string;
  nativeAgentId?: string;
};

// The one key an owner is remembered by: its session id, else its terminal
// (#168). Empty when the owner names neither, which asks nothing.
export function ownerKey(owner: AgentOwnerLookup | string): string {
  if (typeof owner === "string") return owner;
  return owner.agentId || (owner.terminalId ? `terminal:${owner.terminalId}` : "");
}

// What a panel can honestly say about a recorded session (#74). Orca answers
// null for a session it never knew, such as a structured chat with no agent
// terminal, as much as for one that ended, so "unavailable" is kept for a
// session this panel has already seen and which has since gone. `seen` is the
// panel's own memory of the sessions it has seen; anything else is "unknown",
// which shows nothing about the agent.
export type AgentPresence = AgentActivity | "unknown";

// What the worker answered about an owner (#96): its snapshot, or "a claim whose
// workspace has several agents of its kind, so which one is this ticket's can't be
// told". Ambiguity is not absence: a session this panel saw live must not read as
// gone just because a second agent of that kind turned up (#96 N1).
export type AgentLookupQuery = { pending: boolean; snapshot: AgentSnapshot | null; ambiguous?: boolean };

export function presenceOf(agentId: string, query: AgentLookupQuery, seen: Set<string>): AgentPresence {
  // Nothing is recorded as seen for an uncertain answer: the panel still doesn't
  // know this session, so a later absence is its first.
  if (query.ambiguous) return "unknown";
  if (!query.snapshot) return !query.pending && seen.has(agentId) ? "unavailable" : "unknown";
  seen.add(agentId);
  return agentActivityOf(query.snapshot);
}

// Exported for tests.
export function agentActivityOf(snapshot: AgentSnapshot | null): AgentActivity {
  if (!snapshot) return "unavailable";
  if (snapshot.requiresAttention && snapshot.attentionReason === "permission") return "permission";
  // Error and idle both mean the agent is not working on it right now.
  return snapshot.status === "running" ? "working" : "idle";
}

// Why an answer can't be typed into the terminal of the agent that asked (#47),
// as both the worker and the panel name it. #54 added the last two: Orca's
// plugin host API has no method that puts text in a native chat, and an Orca
// older than the route it needs can't be asked at all.
export type AnswerUnavailable =
  | "unknown"
  | "not_open"
  | "no_session"
  | "asker_gone"
  | "not_answered"
  | "not_panel"
  | "chat_unsupported"
  | "no_host_route"
  // #54 fix 2: the question records a workspace and kind, and several live
  // agents of that kind are there, so which one asked can't be told (#96 N1).
  | "ambiguous"
  // #54 fix 3: the agent was found only by that workspace and kind, which is not
  // proof it is the one that asked, so nothing is typed into it.
  | "unconfirmed"
  // #164: Orca refused to type into a terminal outside the focused workspace. The
  // answer stays saved; the user opens that agent's workspace and presses again.
  | "outside_focus";

// An answer as one line for an agent: `Q1 (Visibility): A`, with control
// characters dropped so nothing in it is a key press. The worker types this into
// a terminal (#47); the panel copies the very same line for a native chat, which
// no supported route can type into (#54). One definition, so they never differ.
export function answerReply(question: { id: string; title: string }, choice: string): string {
  return `${question.id} (${oneLine(question.title)}): ${oneLine(choice)}`;
}

// Whether any agent recorded on the run's working tickets is running now. This
// is what the run-level "possibly stalled" check reads: another agent in the
// workspace, or an unanswered first poll, is no evidence either way (#48).
// Exported for tests.
export function anyOwnerRunning(owners: Array<AgentSnapshot | null>): boolean {
  return owners.some((owner) => owner?.status === "running");
}
