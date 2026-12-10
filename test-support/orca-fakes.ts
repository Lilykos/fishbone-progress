// Realistic stand-ins for the parts of Orca the tests touch (#90). The old
// fakes were kinder than Orca, so bugs passed: `agents.list` ignored its
// workspace, theme fixtures used hex instead of the panel's CSS variables, and
// timer host calls succeeded where Orca refuses them. These are the defaults
// new tests should reach for; a test that needs a kinder fake configures it.
import type { PluginTheme } from "../adapter/client.tsx";
import type { OrcaWorkspaceRow } from "../adapter/client-core.ts";

// The real panel's theme arrives as CSS variables (adapter/client.tsx's
// orcaTheme), never resolved hex. A fixture that uses hex hides a fallback bug.
export const cssVariableTheme: PluginTheme = {
  colors: {
    surface0: "var(--orca-background)",
    surface1: "var(--orca-card, var(--orca-background))",
    surface2: "var(--orca-muted, var(--orca-card))",
    border: "var(--orca-border)",
    foreground: "var(--orca-foreground)",
    foregroundMuted: "var(--orca-muted-foreground)",
    accent: "var(--orca-primary)",
    accentForeground: "var(--orca-primary-foreground)",
    statusSuccess: "var(--fb-success, #30a46c)",
    statusWarning: "var(--fb-warning, #e2a336)",
    statusDanger: "var(--fb-danger, var(--orca-destructive, #e5484d))",
  },
};

// Orca's `agents.list` row (orca-host.d.ts, host API 1.10).
export type FakeAgent = {
  terminalId: string | null;
  title: string | null;
  agent: string | null;
  state: "working" | "blocked" | "waiting" | "done";
  stateStartedAt: number;
  // The agent's own resumable session id, which is what Orca publishes and what
  // a ticket's claim records as `nativeAgentId` (#96). Orca never publishes the
  // Orca session id here.
  sessionId?: string | null;
  task?: { title: string } | null;
};

// A fixture row: the one production row type (adapter/server.ts's surface,
// defined with client-core), with the fields a fixture may omit left optional.
export type FakeWorkspaceRow = Partial<OrcaWorkspaceRow> & Pick<OrcaWorkspaceRow, "id" | "name" | "path">;

// A rejected host call as Orca sends it: an Error that also carries a code.
export type HostCallError = Error & { code: string; retryable: boolean };

export function hostCallError(code: string, message: string): HostCallError {
  return Object.assign(new Error(message), { code, retryable: false });
}

// A row of Orca's Agent Session History, as `agent.listSessions` returns it.
export type FakeSession = { sessionId: string; title: string; workspaceId: string | null; running?: boolean };

export type FakeOrcaHostOptions = {
  workspaces: FakeWorkspaceRow[];
  // One entry per workspace id. An agent is listed only in its own workspace.
  agents?: Record<string, FakeAgent[]>;
  // The focused workspace, which is what a call without `workspaceId` reads.
  focused?: string | null;
  // #97: real Orca refuses a worker's timer calls. A test wraps the panel
  // request it is testing in `request`, as Orca does.
  allowWorkerCalls?: boolean;
  // `agent.listSessions` rows, for the archived-title fallback (#96). Each names
  // its workspace, and the call answers only for the workspace it names (#262).
  sessions?: FakeSession[];
  // Host methods whose call never settles (#300): Orca never answering, as an
  // unbounded await would wedge on. Opt-in per test; a worker-side call outside
  // a panel request is still refused first, as real Orca refuses it.
  hang?: string[];
  // `workspace.list` answers truncated: the list was cut, so a missing
  // workspace is unknown, not absent (#300).
  truncated?: boolean;
  // A host method the fake does not model (`statusBar.update`, `editor.open`,
  // `terminal.*`, `shell.openExternal`, …), or a modeled one whose answer a
  // test must script (a refused `workspace.readContext`, a `workspace.list`
  // that waits). Wins over the built-in answers below; may throw, reject or
  // never settle, as the real call would. Naming the method here is the
  // deliberate, grep-able way to need a kinder answer (#90, #304) — there is
  // no blanket return-undefined host.
  answers?: Record<string, (params?: unknown) => unknown>;
  // Observe every call attempt, refused ones included, without changing any
  // answer: the spy a test asserts on (method and params) instead of wrapping
  // `host.call` itself (#304).
  onCall?: (method: string, params?: unknown) => void;
  // `host.has`, Orca's feature detection (host API 1.2): the methods this host
  // offers, as a list or a predicate. Left out, the host has no `has` at all,
  // as an older Orca does.
  has?: string[] | ((method: string) => boolean);
};

export function fakeOrcaHost(options: FakeOrcaHostOptions) {
  const agents = options.agents ?? {};
  const calls: string[] = [];
  let inRequest = options.allowWorkerCalls ?? false;

  const call = async (method: string, params?: unknown): Promise<unknown> => {
    calls.push(method);
    options.onCall?.(method, params);
    if (!inRequest) throw hostCallError("not_permitted", `${method} is only available while serving a panel request`);
    if (options.hang?.includes(method)) return new Promise<never>(() => {});
    if (method in (options.answers ?? {})) return options.answers![method]!(params);
    if (method === "workspace.list") {
      return { workspaces: options.workspaces.map((row) => ({ hostId: "local", ...row })), ...(options.truncated ? { truncated: true } : {}) };
    }
    if (method === "workspace.readContext") {
      const workspace = options.workspaces.find((row) => row.id === options.focused);
      return workspace ? { workspaceId: workspace.id, branch: workspace.branch ?? "main", displayName: workspace.name, terminals: [] } : null;
    }
    if (method === "agent.listSessions") {
      // Real Orca's params are optional: `workspaceId` scopes the history to
      // that workspace, and without it the whole history is answered (#262).
      const workspaceId = (params as { workspaceId?: string } | undefined)?.workspaceId;
      // Orca's binding refuses a workspace it does not list (action_failed), it does not
      // answer an empty history for one: a removed worktree is an error, not no sessions.
      if (workspaceId !== undefined && !options.workspaces.some((row) => row.id === workspaceId)) {
        throw hostCallError("action_failed", "no workspace has this id");
      }
      const sessions = (options.sessions ?? []).filter((row) => workspaceId === undefined || row.workspaceId === workspaceId);
      return { sessions, truncated: false };
    }
    if (method === "agents.list") {
      const workspaceId = (params as { workspaceId?: string } | undefined)?.workspaceId ?? options.focused ?? undefined;
      if (!workspaceId) return { agents: [] };
      // Real Orca rejects an id no workspace has; it never returns everyone.
      if (!options.workspaces.some((row) => row.id === workspaceId)) throw hostCallError("invalid_params", `No workspace has ${workspaceId}`);
      return { agents: agents[workspaceId] ?? [] };
    }
    throw hostCallError("unknown_method", `No fake for ${method}`);
  };

  // The panel's own handler runs here, where Orca allows host calls.
  async function request<T>(work: () => Promise<T>): Promise<T> {
    const before = inRequest;
    inRequest = true;
    try {
      return await work();
    } finally {
      inRequest = before;
    }
  }

  const offers = typeof options.has === "function" ? options.has : options.has?.includes.bind(options.has);
  const host = { call, ...(offers ? { has: offers } : {}) };
  return { host, request, calls };
}
