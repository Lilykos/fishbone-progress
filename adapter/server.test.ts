import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, readdir, realpath, symlink } from "node:fs/promises";
import { join, sep } from "node:path";
import test from "node:test";
import { tempFolder } from "../test-support/cleanup.ts";
import { throwawayFileHome, throwawayHome } from "../test-support/home.ts";
import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";
import { createServerContext, type OrcaServerApi } from "@getpaseo/plugin/server";
import { resolveWorkspace, type OrcaWorkspaceRow } from "./server.ts";
import { getDashboard } from "../shared/rpc.ts";
import { MAX_REVIEW_COMMENT_CHARS } from "../shared/events.ts";
import { handleGetDashboard } from "../server/dashboard.ts";
import { runCli } from "../server/cli.ts";
import { questionSettings } from "../shared/settings.ts";
import { findStore, stateRoot } from "../server/store.ts";
import { readProgress } from "../server/progress-file.ts";
import { orcaReply } from "../test-support/orca-transport.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { replyBytes } from "../shared/page.ts";

type Row = Pick<OrcaWorkspaceRow, "id" | "kind" | "path" | "hostId">;

// A stand-in for the slice of Orca's worker API the adapter calls.
function fakeOrca(workspaces: Row[], settings: Record<string, unknown> = {}) {
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const listeners: ((change: { key: string }) => void)[] = [];
  const orca: OrcaServerApi = {
    panels: { handle: (name, handler) => (handlers.set(name, handler), { dispose: () => handlers.delete(name) }) },
    // The realistic host (#90, #304): workspace.list answers the rows given.
    // allowWorkerCalls because `request` below invokes handlers directly, as
    // Orca does inside a panel request. (Row names are the ids: nothing reads
    // a listed row's name, and listWorkspaces normalizes a missing one so.)
    host: fakeOrcaHost({ workspaces: workspaces.map((row) => ({ ...row, name: row.id })), allowWorkerCalls: true }).host,
    settings: {
      get: async (key: string) => settings[key],
      onDidChange: (listener) => (listeners.push(listener), { dispose: () => listeners.splice(listeners.indexOf(listener), 1) }),
    },
    log: () => {},
  };
  const request = (name: string, input: unknown) => {
    const handler = handlers.get(name);
    if (!handler) throw new Error(`no handler ${name}`);
    return handler(input, { panel: "p" });
  };
  const change = (key: string, value: unknown) => {
    settings[key] = value;
    for (const listener of [...listeners]) listener({ key });
  };
  return { orca, request, change };
}

async function gitDir(t: test.TestContext) {
  const home = await throwawayHome(t, "fishbone-progress-home-");
  const root = await realpath(await tempFolder("fishbone-progress-wt-"));
  await mkdir(join(root, ".git"));
  return { home, root };
}

test("progress.get reads the dashboard of the workspace the id names", async (t) => {
  const { root } = await gitDir(t);
  assert.equal(await runCli(["start", "Port to Orca"], { cwd: root, out: () => {} }), 0);
  const { orca, request } = fakeOrca([{ id: "identity:wt2:local:a", kind: "worktree", path: root, hostId: "local" }]);
  createServerContext(orca).handle(getDashboard, handleGetDashboard);
  const result = (await request("progress.get", { workspaceId: "identity:wt2:local:a", workspaceDirectory: "/ignored" })) as {
    configured: boolean;
    root: string;
    dashboard: { run: { title: string } | null };
  };
  assert.equal(result.configured, true);
  assert.equal(result.dashboard.run?.title, "Port to Orca");
  assert.equal(result.root, root, "the worker's directory wins over the panel's");
});

test("a workspace Orca doesn't list is refused, and nothing is read or made", async (t) => {
  const { home } = await gitDir(t);
  const { orca, request } = fakeOrca([]);
  createServerContext(orca).handle(getDashboard, handleGetDashboard);
  await assert.rejects(async () => request("progress.get", { workspaceId: "identity:nope", workspaceDirectory: "/etc" }), (error: Error & { code?: string }) => {
    assert.equal(error.code, "unavailable");
    assert.match(error.message, /isn't a workspace Orca knows/);
    return true;
  });
  assert.equal(existsSync(stateRoot(home)) ? (await readdir(stateRoot(home))).length : 0, 0);
});

test("a workspace on another host is refused with a message saying so", async (t) => {
  await gitDir(t);
  const { orca, request } = fakeOrca([{ id: "identity:wt2:ssh:b", kind: "worktree", path: "/srv/repo", hostId: "ssh:box" }]);
  createServerContext(orca).handle(getDashboard, handleGetDashboard);
  await assert.rejects(async () => request("progress.get", { workspaceId: "identity:wt2:ssh:b", workspaceDirectory: "/srv/repo" }), /remote workspaces/);
});

// #162: an Orca launch event names a worktree `<repoId>::<path>`; workspace.list
// calls it `identity:…`. Only the event form resolves by its listed path, so a
// panel can't name a workspace by a form its own list never gave it.
test("a launch event's <repoId>::<path> resolves to the listed row, and a panel's request does not", async () => {
  const orca = {
    host: fakeOrcaHost({ workspaces: [{ id: "identity:wt2:local:1", kind: "worktree", name: "main", path: "/repo/main", hostId: "local" }], allowWorkerCalls: true }).host,
  } as unknown as OrcaServerApi;
  assert.deepEqual(await resolveWorkspace(orca, "identity:wt2:local:1"), { directory: "/repo/main" });
  assert.deepEqual(await resolveWorkspace(orca, "repo-1::/repo/main", { fromOrcaEvent: true }), { directory: "/repo/main" });
  assert.deepEqual(await resolveWorkspace(orca, "repo-1::/repo/main"), { unavailable: "unknown" }, "the panel's ids are the ones workspace.list names");
  assert.deepEqual(await resolveWorkspace(orca, "repo-1::/repo/other", { fromOrcaEvent: true }), { unavailable: "unknown" }, "an unlisted path stays unknown");
});

// #300: a truncated list is unknown, not proof of absence: a listed workspace
// still resolves, an unlisted one is the retry shape, and a listed remote one
// stays remote.
test("a truncated workspace list resolves a listed workspace and only unknowns an unlisted one (#300)", async () => {
  const orcaWith = (workspaces: { id: string; path: string; hostId: string | null }[], truncated: boolean) =>
    ({
      host: fakeOrcaHost({ workspaces: workspaces.map((row) => ({ ...row, kind: "worktree" as const, name: row.id })), truncated, allowWorkerCalls: true }).host,
    }) as unknown as OrcaServerApi;
  const local = { id: "w", path: "/repo/main", hostId: "local" };
  const remote = { id: "r", path: "/srv/repo", hostId: "ssh:box" };
  assert.deepEqual(await resolveWorkspace(orcaWith([local], true), "w"), { directory: "/repo/main" }, "a listed workspace resolves from a cut list");
  assert.deepEqual(await resolveWorkspace(orcaWith([local], true), "missing"), { unavailable: "unknown", truncated: true }, "an unlisted one is unknown, to retry");
  assert.deepEqual(await resolveWorkspace(orcaWith([local], false), "missing"), { unavailable: "unknown" }, "a complete list's absence is plain unknown");
  assert.deepEqual(await resolveWorkspace(orcaWith([remote], true), "r"), { unavailable: "remote" }, "a listed remote workspace stays remote");
});

test("a panel request a truncated list couldn't confirm is a retry, not an absence (#300)", async (t) => {
  await gitDir(t);
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const orca = {
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose: () => handlers.delete(name) }) },
    host: fakeOrcaHost({ workspaces: [], truncated: true, allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  } as unknown as OrcaServerApi;
  createServerContext(orca).handle(getDashboard, handleGetDashboard);
  const request = handlers.get("progress.get")!;
  await assert.rejects(async () => request({ workspaceId: "missing", workspaceDirectory: "/repo/main" }, { panel: "p" }), (error: Error & { code?: string }) => {
    assert.equal(error.code, "unavailable");
    assert.match(error.message, /cut short|try again/i, "the message asks for a retry");
    assert.doesNotMatch(error.message, /isn't a workspace Orca knows/, "it does not claim absence");
    return true;
  });
});

// #300: a workspace.list that never answers must settle degraded within the
// host timeout, and a retry must ask again rather than share the hung promise.
test("a workspace.list that never answers settles as unknown within the host timeout (#300)", async () => {
  const fake = fakeOrcaHost({
    workspaces: [{ id: "w", kind: "worktree", name: "w", path: "/repo/main" }],
    focused: "w",
    hang: ["workspace.list"],
  });
  const orca = { host: fake.host } as unknown as OrcaServerApi;
  const first = await fake.request(() => resolveWorkspace(orca, "w"));
  assert.deepEqual(first, { unavailable: "unknown", truncated: true }, "the hung list degrades to unknown, truncated");
  const again = await fake.request(() => resolveWorkspace(orca, "w"));
  assert.deepEqual(again, { unavailable: "unknown", truncated: true }, "a retry settles the same way");
  assert.deepEqual(fake.calls, ["workspace.list", "workspace.list"], "the retry asked again, not the hung promise");
});

test("input that breaks the contract is refused with the schema's message", async () => {
  const { orca, request } = fakeOrca([]);
  const echo = defineRpc({ name: "echo", input: z.object({ n: z.number() }), output: z.object({ n: z.number() }) });
  createServerContext(orca).handle(echo, (input) => input);
  await assert.rejects(async () => request("echo", { n: "x" }), (error: Error & { code?: string }) => {
    assert.equal(error.code, "invalid_params");
    assert.match(error.message, /n/);
    return true;
  });
  assert.deepEqual(await request("echo", { n: 1 }), { n: 1 });
});

test("registered settings read Orca's values, with the schema's defaults for unset ones", async () => {
  const { orca, change } = fakeOrca([]);
  const settings = createServerContext(orca).registerSettings(questionSettings);
  assert.deepEqual(await settings.read(), { status: "ready", revision: '{"mode":"work-around"}', values: { mode: "work-around" } });
  change("questions.mode", "stop");
  const state = await settings.read();
  assert.equal(state.status === "ready" && state.values.mode, "stop");
});

test("a settings subscriber hears its own settings change, not other ones", async () => {
  const { orca, change } = fakeOrca([]);
  const heard: unknown[] = [];
  const settings = createServerContext(orca).registerSettings(questionSettings);
  const stop = settings.subscribe((state) => void heard.push(state));
  change("display.language", "en");
  change("questions.mode", "keep-building");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(heard, [{ status: "ready", revision: '{"mode":"keep-building"}', values: { mode: "keep-building" } }]);
  await stop();
  change("questions.mode", "stop");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(heard.length, 1);
});

test("an invalid stored value reads as invalid, so upstream falls back to its default", async () => {
  const { orca } = fakeOrca([], { "questions.mode": "sometimes" });
  const state = await createServerContext(orca).registerSettings(questionSettings).read();
  assert.equal(state.status, "invalid");
});

// The worker side of useWorkspace and useAgent: panels can't list workspaces or sessions.
import { registerOrcaRequests } from "@getpaseo/plugin/server";

// One throwaway HOME for the whole file: a test that restores the real one in t.after
// could otherwise let a late write by the worker land in ~/.local/state (#187 review).
await throwawayFileHome("fishbone-progress-server-home-");

function fakeHost(calls: Record<string, (params: unknown) => unknown>, logs: string[] = [], has?: (method: string) => boolean) {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const orca = {
    panels: { handle: (name: string, handler: (input: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    // #54: `has` is Orca's own feature detection, host API 1.2. A host without it
    // (older Orca) leaves it out, as the real one does. The scripted answers ride
    // the realistic fake (#304): a method a test did not script gets the fake's
    // scoped built-in answer (or its refusal), never a silent undefined.
    // allowWorkerCalls because `request` below invokes handlers directly, as
    // Orca does inside a panel request.
    host: fakeOrcaHost({ workspaces: [], allowWorkerCalls: true, answers: calls, ...(has ? { has } : {}) }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: (message: string) => void logs.push(message),
  } as unknown as OrcaServerApi;
  registerOrcaRequests(orca);
  return (name: string, input: unknown) => handlers.get(name)!(input);
}

test("adapter.workspace answers the snapshot of the workspace the id names, with its agent status", async () => {
  const listed: unknown[] = [];
  const request = fakeHost({
    "workspace.list": (params) => (listed.push(params), { workspaces: [{ id: "w", kind: "worktree", name: "feat", path: "/r", branch: "feat", hostId: "local", status: { state: "working" } }] }),
  });
  const snapshot = (await request("adapter.workspace", { workspaceId: "w" })) as { directory: string; status: string };
  assert.equal(snapshot.directory, "/r");
  assert.equal(snapshot.status, "running");
  assert.deepEqual(listed, [{ includeStatus: true }]);
  assert.equal(await request("adapter.workspace", { workspaceId: "gone" }), null);
});

// #279: a path-only claim (a ticket claimed where Orca's CLI gave no workspace)
// links when Orca lists that path as a local workspace. The worker answers with
// the listed row's own id, name and path, for that row and no other.
test("adapter.workspace-by-path names the local workspace a path is, from Orca's list alone (#279)", async () => {
  const real = await realpath(await tempFolder("orca-by-path-wt-"));
  const linkDir = await realpath(await tempFolder("orca-by-path-link-"));
  const link = join(linkDir, "linked-wt");
  await symlink(real, link);
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [
        { id: "identity:wt2:local:1", kind: "worktree", name: "ticket-tabs", path: `${real}${sep}`, branch: "ticket-tabs", hostId: "local", status: { state: "working" } },
        { id: "identity:wt2:ssh:9", kind: "worktree", name: "remote-copy", path: "/remote/only", branch: "main", hostId: "ssh-1" },
      ],
    }),
  });
  const listed = { id: "identity:wt2:local:1", name: "ticket-tabs", path: `${real}${sep}` };
  assert.deepEqual(await request("adapter.workspace-by-path", { path: real }), listed, "the path as the claim recorded it");
  assert.deepEqual(await request("adapter.workspace-by-path", { path: `${real}${sep}` }), listed, "a trailing separator is the same workspace");
  assert.deepEqual(await request("adapter.workspace-by-path", { path: link }), listed, "a symlink to the worktree is the same workspace");
  assert.equal(await request("adapter.workspace-by-path", { path: "/remote/only" }), null, "a remote row is not a local workspace");
  assert.equal(await request("adapter.workspace-by-path", { path: "/nowhere/listed" }), null, "a path Orca does not list");
  assert.equal(await request("adapter.workspace-by-path", { path: "" }), null);
  assert.equal(await request("adapter.workspace-by-path", { path: 42 }), null, "not a path");
  assert.equal(await request("adapter.workspace-by-path", undefined), null, "no input");
});

// #279 review: a workspace is its own folder, so only the whole path matches. A
// sibling that shares a prefix, a file inside the worktree and a sub-directory are
// not that workspace.
test("adapter.workspace-by-path matches whole paths only, never a prefix, a file or a sub-folder (#279)", async () => {
  const bc = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "identity:wt2:local:bc", kind: "worktree", name: "bc", path: "/a/bc", branch: "bc", hostId: "local" }] }),
  });
  assert.equal(await bc("adapter.workspace-by-path", { path: "/a/b" }), null, "/a/b is not /a/bc");
  assert.deepEqual(await bc("adapter.workspace-by-path", { path: "/a/bc" }), { id: "identity:wt2:local:bc", name: "bc", path: "/a/bc" });
  const b = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "identity:wt2:local:b", kind: "worktree", name: "b", path: "/a/b", branch: "b", hostId: "local" }] }),
  });
  assert.equal(await b("adapter.workspace-by-path", { path: "/a/bc" }), null, "/a/bc is not /a/b");
  assert.equal(await b("adapter.workspace-by-path", { path: "/a/b/src/x.ts" }), null, "a file inside the worktree is not the workspace");
  assert.equal(await b("adapter.workspace-by-path", { path: "/a/b/src" }), null, "a sub-folder is not the workspace");
  assert.deepEqual(await b("adapter.workspace-by-path", { path: "/a/b/" }), { id: "identity:wt2:local:b", name: "b", path: "/a/b" }, "the same folder, with a separator");
});

test("adapter.workspace-by-path answers only with the listed row's id, name and path (#279)", async () => {
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [{ id: "identity:wt2:local:1", kind: "worktree", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs", branch: "ticket-tabs", hostId: null, status: { state: "done" } }],
    }),
  });
  // The panel's own text is never echoed: the answer's path is the row's.
  const answer = (await request("adapter.workspace-by-path", { path: "/repo/worktrees/ticket-tabs/", extra: "ignored" })) as Record<string, unknown>;
  assert.deepEqual(Object.keys(answer).sort(), ["id", "name", "path"]);
  assert.deepEqual(answer, { id: "identity:wt2:local:1", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" });
});

test("adapter.workspace-by-path fails when Orca's list fails, so the panel keeps the link it had (#279)", async () => {
  const request = fakeHost({
    "workspace.list": () => {
      throw new Error("host busy");
    },
  });
  await assert.rejects(async () => request("adapter.workspace-by-path", { path: "/repo/worktrees/ticket-tabs" }), /host busy/, "a failed list is not an answer of no workspace");
});

// #96: `agents.list` publishes each agent's own resumable session id (Claude's
// CLAUDE_CODE_SESSION_ID, Pi's session file), never the Orca session id a ticket
// records, so a claim's native id is what these fakes key on.
// Owner report: a live chat agent's row showed no chat title. Orca's live list gave it
// none (title: null); its session's title is in Orca's history, by the same session id.
test("a live agent with no title takes its session's title from Orca's history", async () => {
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "feat", path: "/r", branch: "feat", hostId: "local" }], truncated: false }),
    "agents.list": () => ({ agents: [{ terminalId: null, title: null, agent: "claude", state: "working", stateStartedAt: 0, sessionId: "d3ce-native" }] }),
    "agent.listSessions": () => ({ sessions: [{ sessionId: "d3ce-native", title: "Batch E verify and release", running: true }], truncated: false }),
  });
  const shown = (await request("adapter.agent", { workspaceId: "w", agentId: "b54a-orca", nativeAgentId: "d3ce-native" })) as { title: string | null; status: string };
  assert.equal(shown.title, "Batch E verify and release");
  assert.equal(shown.status, "running", "still the live agent, only its title filled in");
});

test("adapter.agent finds a live agent by its native session id, else its title in Orca's history, else nothing", async () => {
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "feat", path: "/r", branch: "feat", hostId: "local" }], truncated: false }),
    "agents.list": () => ({ agents: [{ terminalId: "t1", title: "Live one", agent: "claude", state: "blocked", stateStartedAt: 0, sessionId: "fdee99df-native" }] }),
    "agent.listSessions": () => ({ sessions: [{ sessionId: "fdee99df-old", title: "Old one", running: false }], truncated: false }),
  });
  assert.deepEqual(await request("adapter.agent", { workspaceId: "w", agentId: "51c9abe0-orca", nativeAgentId: "fdee99df-native" }), {
    title: "Live one",
    // Orca's agent kind, which the ticket rows draw their mark from (#74).
    agent: "claude",
    requiresAttention: true,
    attentionReason: "permission",
    status: "running",
    terminalId: "t1",
    // Where Orca lists it, so a row elsewhere can name it (#89).
    workspace: { id: "w", name: "feat", path: "/r" },
  });
  assert.deepEqual(await request("adapter.agent", { workspaceId: "w", agentId: "51c9abe0-orca", nativeAgentId: "fdee99df-old" }), {
    title: "Old one",
    // Orca's history has no kind for a past session, so no mark is claimed.
    agent: null,
    requiresAttention: false,
    attentionReason: null,
    status: "idle",
    terminalId: null,
  });
  assert.equal(await request("adapter.agent", { workspaceId: "w", agentId: "nobody" }), null);
  // A native id that Orca doesn't know is no match either.
  assert.equal(await request("adapter.agent", { agentId: "51c9abe0-orca", nativeAgentId: "not-there" }), null);
});

// #89: a ticket's owner runs in its own worktree, so the workspace the panel
// shows has no agent for it. The fake below scopes `agents.list` the way Orca
// documents it (the workspace `workspaceId` names, and a refusal for an id Orca
// doesn't list), and can take a workspace's agents away or make it refuse to
// answer, so a scan that can't see a session can be tested as such.
type FakeWorkspaceRow = {
  id: string;
  kind: "worktree" | "folder";
  name: string;
  path: string;
  branch: string | null;
  hostId: string | null;
  status?: { state: "working" | "permission" | "done" | "active" | "inactive" };
};

function fakeWorkspace(id: string, name: string, overrides: Partial<FakeWorkspaceRow> = {}): FakeWorkspaceRow {
  return { id, kind: "worktree", name, path: `/repo/worktrees/${name}`, branch: name, hostId: "local", ...overrides };
}

// The scan reads the clock for its refresh, so a test can move time without
// waiting five real seconds.
function fakeClock(t: test.TestContext) {
  const real = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  t.after(() => (Date.now = real));
  return (advance: number) => void (now += advance);
}

// `null` for a workspace's agents means Orca refused or failed that call, and
// "hang" means the call never settles, as a stuck Orca would leave it.
function scopedOrca(options: {
  workspaces: FakeWorkspaceRow[];
  agents: Record<string, unknown[] | null | "hang">;
  // Orca's Agent Session History, each row naming its workspace (#262).
  sessions?: { sessionId: string; title: string; workspaceId: string | null }[];
  truncated?: boolean;
  // How long an `agents.list` takes, and a hook on each one, so a test can see
  // how many run at once and move the clock while a scan is running.
  agentsDelayMs?: number;
  onAgentsList?: (workspaceId: string) => void;
}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const inFlight = { now: 0, max: 0 };
  const request = fakeHost(
    {
      "workspace.list": () => (calls.push("workspace.list"), { workspaces: options.workspaces, truncated: options.truncated ?? false }),
      "agents.list": (params: unknown) => {
        const id = (params as { workspaceId?: string } | undefined)?.workspaceId;
        // The worker always names a workspace: that is what scopes the answer.
        if (!id) throw new Error("agents.list needs a workspaceId");
        calls.push(`agents.list:${id}`);
        options.onAgentsList?.(id);
        if (!options.workspaces.some((workspace) => workspace.id === id)) throw new Error(`no workspace ${id}`);
        const found = options.agents[id];
        if (found === null) throw new Error(`agents.list failed for ${id}`);
        if (found === "hang") return new Promise(() => {});
        inFlight.now += 1;
        inFlight.max = Math.max(inFlight.max, inFlight.now);
        return new Promise((resolve) => {
          setTimeout(() => {
            inFlight.now -= 1;
            resolve({ agents: found ?? [] });
          }, options.agentsDelayMs ?? 0);
        });
      },
      // Orca answers for the workspace the call names, and only that one (#262).
      "agent.listSessions": (params: unknown) => {
        const id = (params as { workspaceId?: string } | undefined)?.workspaceId;
        calls.push(id ? `agent.listSessions:${id}` : "agent.listSessions");
        // Orca refuses a workspace it does not list, as action_failed (#262).
        if (id !== undefined && !options.workspaces.some((workspace) => workspace.id === id)) throw new Error("action_failed: no workspace has this id");
        const rows = (options.sessions ?? []).filter((row) => id === undefined || row.workspaceId === id);
        return { sessions: rows, truncated: false };
      },
    },
    logs,
  );
  return { request, calls, logs, inFlight };
}

// #96: Orca lists an agent by the id its own harness uses, which is not the
// Orca session id a ticket records. Pi's is its session file and exposes no
// environment variable, so a ticket claims with its workspace and kind instead.
const piSession = "~/.pi/agent/sessions/--repo-worktrees-ticket-tabs--/2026-11-27T09-00-00_pi-7f2c.jsonl";
const liveOwner = { terminalId: "t9", title: "Pi owner", agent: "pi", state: "working", stateStartedAt: 0, sessionId: piSession };
// The claim a Pi owner records: Orca's session id, its workspace and its kind.
// `orca agent show` names a worktree `<id>::<path>` while `workspace.list` calls
// the same one `identity:…`, so the fake's claim uses the CLI's form throughout:
// the worker has to find the workspace from the path it encodes (#96).
const piClaim = { agentId: "51c9abe0-orca", workspaceId: "p-setup::/repo/worktrees/ticket-tabs", agentKind: "pi" };
const claudeSession = "fdee99df-native";

// The bug #96 reports: the Orca session id a ticket records matches nothing in
// `agents.list`, so the row drew nothing. The claim's workspace and kind are
// what place it.
test("a Pi owner is found from the workspace and kind its claim recorded (#96)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-ticket": [liveOwner] },
  });
  // Its Orca id is nowhere in `agents.list`, so the id alone places nothing.
  assert.equal(await request("adapter.agent", { agentId: piClaim.agentId }), null, "Orca's session id is not what agents.list publishes");
  assert.deepEqual(await request("adapter.agent", piClaim), {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    terminalId: "t9",
    workspace: { id: "w-ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  });
});

test("a claim that recorded the plugin's workspace id is matched by it (#96)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("identity:wt2:local:1", "ticket-tabs", { path: "/repo/worktrees/ticket-tabs" })],
    agents: { "identity:wt2:local:1": [liveOwner] },
  });
  assert.equal(((await request("adapter.agent", { ...piClaim, workspaceId: "identity:wt2:local:1" })) as { title: string }).title, "Pi owner");
});

test("a claim that recorded the agent's native id matches that row directly (#96)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout")],
    agents: { "w-main": [{ ...liveOwner, agent: "claude", title: "Claude owner", sessionId: claudeSession }] },
  });
  // The native id is enough on its own: the claim's workspace is not consulted.
  assert.deepEqual(await request("adapter.agent", { agentId: "other-orca", nativeAgentId: claudeSession, workspaceId: "w-gone", agentKind: "claude" }), {
    title: "Claude owner",
    agent: "claude",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    terminalId: "t9",
    workspace: { id: "w-main", name: "main-checkout", path: "/repo/worktrees/main-checkout" },
  });
});

// #96 F1: a claim may place an agent only when there is exactly one candidate.
// A worker whose own agent finished and a later reviewer of the same kind working
// in that worktree is the usual pattern here, so picking the working one would
// draw another agent's dots on this ticket.
test("two agents of the claimed kind answer ambiguous, never the working one (#96 F1, N1)", async () => {
  const mine = { ...liveOwner, title: "My done agent", state: "done" as const, stateStartedAt: 9_000, sessionId: "pi-mine" };
  const later = { ...liveOwner, title: "Later reviewer", state: "working" as const, stateStartedAt: 5_000, sessionId: "pi-later" };
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-ticket": [mine, later] },
  });
  // The claim can't say which is its own, so the answer is "can't tell" — plain
  // JSON, and deliberately not null, which the panel reads as a gone session.
  assert.deepEqual(await request("adapter.agent", piClaim), { ambiguous: true });
  // One of them is still unknown with no other kind mixed in, and with a done agent alone
  // the single candidate is the ticket's.
  const single = scopedOrca({ workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")], agents: { "w-ticket": [mine] } });
  assert.deepEqual(await single.request("adapter.agent", piClaim), {
    title: "My done agent",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "idle",
    terminalId: "t9",
    workspace: { id: "w-ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  });
});

// #96 N1: matched while it was alone, then a second agent of its kind appears in
// the worktree (the implementer/reviewer overlap). The answer has to change from
// a row to "ambiguous", which the panel draws as unknown rather than unavailable.
test("a matched owner turns ambiguous when a second same-kind agent appears (#96 N1)", async (t) => {
  const clock = fakeClock(t);
  const mine = { ...liveOwner, title: "My agent", state: "working" as const, sessionId: "pi-mine" };
  const later = { ...liveOwner, title: "Later reviewer", state: "working" as const, sessionId: "pi-later" };
  const agents: Record<string, unknown[] | null> = { "w-ticket": [mine] };
  const { request, calls } = scopedOrca({ workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")], agents });
  assert.equal(((await request("adapter.agent", piClaim)) as { title: string }).title, "My agent");
  agents["w-ticket"] = [mine, later];
  clock(6_000);
  calls.length = 0;
  assert.deepEqual(await request("adapter.agent", piClaim), { ambiguous: true });
  // And it never falls back to the reviewer's row on the next poll either.
  clock(6_000);
  assert.deepEqual(await request("adapter.agent", piClaim), { ambiguous: true });
  // The reviewer leaves, and the one remaining agent of that kind is the owner again.
  agents["w-ticket"] = [mine];
  clock(6_000);
  assert.equal(((await request("adapter.agent", piClaim)) as { title: string }).title, "My agent");
});

test("a recorded native id that misses is unknown, never another agent of its kind (#96 F1)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-ticket": [{ ...liveOwner, agent: "claude", title: "Someone else", sessionId: "claude-someone" }] },
  });
  // The native id is an exact identity: a miss says Orca has no such agent, so the
  // claim's workspace and kind must not be consulted at all.
  assert.equal(await request("adapter.agent", { ...piClaim, agentKind: "claude", nativeAgentId: "claude-gone" }), null);
});

test("an archived session is found by either id the claim recorded (#96 F6)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: {},
    // Orca's history may key a session by the Orca id or the native one; the claim
    // has both, so either has to find the archived title.
    sessions: [{ sessionId: "pi-archived-orca", title: "Archived owner", workspaceId: "w-ticket" }],
  });
  assert.deepEqual(await request("adapter.agent", { agentId: "pi-archived-orca", nativeAgentId: "native-miss", workspaceId: "w-ticket", agentKind: "pi" }), {
    title: "Archived owner",
    agent: null,
    requiresAttention: false,
    attentionReason: null,
    status: "idle",
    terminalId: null,
  });
});

// #262: `agent.listSessions` takes a workspaceId, so an owner is named from its
// own workspace's history and never from the whole install's.
test("an owner in another workspace is named from that workspace's history (#262)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs"), fakeWorkspace("w-third", "third")],
    agents: {},
    // The unrelated workspace's row comes first: an unscoped answer would name it.
    sessions: [
      { sessionId: "pi-archived-orca", title: "Wrong workspace", workspaceId: "w-third" },
      { sessionId: "pi-archived-orca", title: "Archived owner", workspaceId: "w-ticket" },
    ],
  });
  assert.equal(
    ((await request("adapter.agent", { agentId: "51c9abe0-orca", nativeAgentId: "pi-archived-orca", workspaceId: "w-ticket", agentKind: "pi" })) as { title: string }).title,
    "Archived owner",
  );
  assert.deepEqual(calls.filter((call) => call.startsWith("agent.listSessions")), ["agent.listSessions:w-ticket"], "only the owner's workspace is asked");
});

test("a live chat with no title takes it from its own workspace's history (#262)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-ticket": [{ terminalId: null, title: null, agent: "claude", state: "working", stateStartedAt: 0, sessionId: "chat-native" }] },
    sessions: [
      { sessionId: "chat-native", title: "Wrong workspace", workspaceId: "w-main" },
      { sessionId: "chat-native", title: "Chat title", workspaceId: "w-ticket" },
    ],
  });
  const shown = (await request("adapter.agent", { workspaceId: "w-ticket", agentId: "orca-chat", nativeAgentId: "chat-native" })) as { title: string; status: string };
  assert.equal(shown.title, "Chat title");
  assert.equal(shown.status, "running");
  assert.deepEqual(calls.filter((call) => call.startsWith("agent.listSessions")), ["agent.listSessions:w-ticket"]);
});

test("a workspace's history is read once per refresh window, then again (#262)", async (t) => {
  const advance = fakeClock(t);
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: {},
    sessions: [{ sessionId: "pi-archived-orca", title: "Archived owner", workspaceId: "w-ticket" }],
  });
  const claim = { agentId: "51c9abe0-orca", nativeAgentId: "pi-archived-orca", workspaceId: "w-ticket", agentKind: "pi" };
  await request("adapter.agent", claim);
  await request("adapter.agent", claim);
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-ticket").length, 1, "a poll inside the window asks Orca nothing more");
  advance(6_000);
  await request("adapter.agent", claim);
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-ticket").length, 2, "after the window, the history is read again");
});

// #262 review: real Orca refuses a workspace it doesn't list, so an owner whose
// worktree was removed has no history to name it from. The refusal is no title,
// no throw, and it is not asked again inside the refresh window.
test("an owner whose workspace was removed gets no history title, and the refusal is not repeated in the window (#262)", async (t) => {
  fakeClock(t);
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout")],
    agents: {},
    // The removed workspace's rows are unreachable: Orca refuses the id, so nothing names the owner.
    sessions: [{ sessionId: "pi-archived-orca", title: "Borrowed title", workspaceId: "w-main" }],
  });
  const claim = { agentId: "51c9abe0-orca", nativeAgentId: "pi-archived-orca", workspaceId: "w-removed", agentKind: "pi" };
  assert.equal(await request("adapter.agent", claim), null, "no title, and no throw");
  assert.equal(await request("adapter.agent", claim), null);
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-removed").length, 1, "the refusal is kept for the window, not asked again");
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-main").length, 0, "another workspace's history is never asked for it");
});

// #262 review: the cache is per workspace. The same session id has a different title
// in each workspace, so a cache that ignored the workspace would name B with A's title.
test("each workspace's history is cached on its own, so two workspaces never share a title (#262)", async (t) => {
  fakeClock(t);
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-a", "a"), fakeWorkspace("w-b", "b")],
    agents: {},
    sessions: [
      { sessionId: "shared-session", title: "Title in A", workspaceId: "w-a" },
      { sessionId: "shared-session", title: "Title in B", workspaceId: "w-b" },
    ],
  });
  const claimIn = (workspaceId: string) => ({ agentId: "51c9abe0-orca", nativeAgentId: "shared-session", workspaceId, agentKind: "pi" });
  const titleOf = async (workspaceId: string) => ((await request("adapter.agent", claimIn(workspaceId))) as { title: string }).title;
  assert.equal(await titleOf("w-a"), "Title in A");
  assert.equal(await titleOf("w-b"), "Title in B", "B is read from B's history, not A's cached answer");
  assert.equal(await titleOf("w-a"), "Title in A", "A again, inside the window");
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-a").length, 1, "A's history is read once in the window");
  assert.equal(calls.filter((call) => call === "agent.listSessions:w-b").length, 1, "B's history is read once in the window");
});

test("a claim's recorded path is compared canonically, so a symlinked worktree still matches (#96 F3)", async (_t) => {
  const real = await realpath(await tempFolder("orca-owner-wt-"));
  const linkDir = await realpath(await tempFolder("orca-owner-link-"));
  const link = join(linkDir, "linked-wt");
  await symlink(real, link);
  const { request } = scopedOrca({
    // The workspace list has the real path with a trailing slash; the claim names
    // the worktree through the symlink, as a hand-started agent's pane can.
    workspaces: [fakeWorkspace("identity:wt2:local:1", "ticket-tabs", { path: `${real}${sep}` })],
    agents: { "identity:wt2:local:1": [liveOwner] },
  });
  const found = (await request("adapter.agent", { ...piClaim, workspaceId: `p-setup::${link}` })) as { workspace: { id: string } } | null;
  assert.equal(found?.workspace.id, "identity:wt2:local:1", "the plugin's workspace id, not the claim's CLI form");
});

// #96 F2: the id a claim recorded is Orca's CLI form; the panel must only ever
// see the id the plugin lists.
test("the agent snapshot names the workspace by the plugin's id, not the claim's (#96 F2)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("identity:wt2:local:ticket", "ticket-tabs", { path: "/repo/worktrees/ticket-tabs" })],
    agents: { "identity:wt2:local:ticket": [liveOwner] },
  });
  const found = (await request("adapter.agent", piClaim)) as { workspace: { id: string; name: string; path: string } };
  assert.deepEqual(found.workspace, { id: "identity:wt2:local:ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" });
  assert.doesNotMatch(found.workspace.id, /::/, "never the CLI form the claim recorded");
});

test("a claim recorded before this fix names no workspace or kind, so its owner stays unknown (#96)", async (_t) => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-ticket": [liveOwner] },
  });
  // A pre-#96 claim has only Orca's session id: nothing to place it by.
  assert.equal(await request("adapter.agent", { agentId: "51c9abe0-orca" }), null);
  // Nor does a workspace without a kind, or a kind without a workspace.
  assert.equal(await request("adapter.agent", { agentId: "51c9abe0-orca", workspaceId: "w-ticket" }), null);
  assert.equal(await request("adapter.agent", { agentId: "51c9abe0-orca", agentKind: "pi" }), null);
});

test("an owner in another worktree is found there, from one shared scan (#89)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs"), fakeWorkspace("w-third", "third")],
    agents: { "w-ticket": [liveOwner] },
  });
  assert.deepEqual(await request("adapter.agent", piClaim), {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    terminalId: "t9",
    workspace: { id: "w-ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  });
  // One scan: the workspace list, then every workspace's agents.
  assert.deepEqual(calls, ["workspace.list", "agents.list:w-main", "agents.list:w-ticket", "agents.list:w-third"], "a live owner with a title needs no history");
  // A poll inside the refresh window is answered from the same snapshot, with no call at all.
  calls.length = 0;
  await request("adapter.agent", piClaim);
  assert.deepEqual(calls, [], "the scan is shared, so a poll inside its window asks Orca nothing");
});

test("a panel's tickets poll one shared scan, not one scan per ticket (#89)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main"), fakeWorkspace("w-a", "a"), fakeWorkspace("w-b", "b")],
    agents: { "w-a": [liveOwner], "w-b": [{ ...liveOwner, terminalId: "t8", title: "Other owner", sessionId: "pi-other-session" }] },
  });
  const answers = await Promise.all([
    request("adapter.agent", { ...piClaim, workspaceId: "w-a" }),
    request("adapter.agent", { agentId: "51c9abe0-other", workspaceId: "w-b", agentKind: "pi" }),
    request("adapter.agent", { ...piClaim, workspaceId: "w-a" }),
    // A workspace with no agent of that kind is an unknown owner, not another's row.
    request("adapter.agent", { agentId: "51c9abe0-missing", workspaceId: "w-main", agentKind: "pi" }),
  ]);
  assert.equal((answers[0] as { title: string }).title, "Pi owner");
  assert.equal((answers[1] as { title: string }).title, "Other owner");
  assert.equal(answers[3], null);
  const counts = calls.reduce<Record<string, number>>((all, call) => ({ ...all, [call]: (all[call] ?? 0) + 1 }), {});
  assert.deepEqual(
    counts,
    // The unknown owner's own workspace (w-main) is asked for its history, once; nothing else is (#262).
    { "workspace.list": 1, "agents.list:w-main": 1, "agents.list:w-a": 1, "agents.list:w-b": 1, "agent.listSessions:w-main": 1 },
    "four rows asking at once share one scan",
  );
});

test("remote workspaces are not searched, and an owner that is nowhere live stays unknown (#89)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-remote", "remote", { hostId: "ssh:box" })],
    agents: { "w-remote": [liveOwner] },
  });
  assert.equal(await request("adapter.agent", piClaim), null);
  // The claim's own workspace is the one history is asked about, and no other (#262).
  assert.deepEqual(calls, ["workspace.list", "agents.list:w-main", `agent.listSessions:${piClaim.workspaceId}`], "another host's workspace is not this computer's business");
});

test("a scan is bounded, and says so when a limit leaves workspaces out (#89)", async () => {
  const workspaces = [fakeWorkspace("w-focus", "focus"), ...Array.from({ length: 70 }, (_, index) => fakeWorkspace(`w-${index}`, `w${index}`))];
  const { request, calls, logs } = scopedOrca({ workspaces, agents: { "w-69": [liveOwner] } });
  assert.equal(await request("adapter.agent", piClaim), null, "an owner past the limit can't be placed");
  assert.equal(calls.filter((call) => call.startsWith("agents.list:")).length, 64, "one call per scanned workspace, capped");
  assert.match(logs.join("\n"), /64 of 71 workspaces/, "and the scan says so instead of answering unknown silently");
});

test("a workspace whose agent is busy is searched first, so it survives the limit (#89)", async () => {
  const workspaces = [
    ...Array.from({ length: 70 }, (_, index) => fakeWorkspace(`w-${index}`, `w${index}`)),
    fakeWorkspace("w-owner", "owner", { status: { state: "working" } }),
  ];
  const { request } = scopedOrca({ workspaces, agents: { "w-owner": [liveOwner] } });
  const snapshot = (await request("adapter.agent", { ...piClaim, workspaceId: "w-owner" })) as { workspace: { id: string } } | null;
  assert.equal(snapshot?.workspace.id, "w-owner");
});

test("a found owner is never shown as unknown, and goes only when a scan that can see it does not list it (#89)", async (t) => {
  const clock = fakeClock(t);
  const agents: Record<string, unknown[] | null> = { "w-ticket": [liveOwner] };
  const { request } = scopedOrca({ workspaces: [fakeWorkspace("w-main", "main"), fakeWorkspace("w-ticket", "ticket-tabs")], agents });
  const found = async () => (await request("adapter.agent", piClaim)) as { title: string } | null;
  assert.equal((await found())?.title, "Pi owner");
  clock(6_000);
  assert.equal((await found())?.title, "Pi owner", "the next scan finds it again");
  // Its workspace stops answering: keep what was last known rather than flap.
  agents["w-ticket"] = null;
  clock(6_000);
  assert.equal((await found())?.title, "Pi owner", "a workspace that can't answer does not erase a found owner");
  // It answers again and no longer lists the session: it has gone.
  agents["w-ticket"] = [];
  clock(6_000);
  assert.equal(await found(), null, "a scan that sees the workspace and not the session means gone");
});

test("a scan asks a few workspaces at a time, never all of them at once (#89)", async () => {
  const workspaces = Array.from({ length: 12 }, (_, index) => fakeWorkspace(`w-${index}`, `w${index}`));
  const { request, calls, inFlight } = scopedOrca({ workspaces, agents: {}, agentsDelayMs: 5 });
  await request("adapter.agent", piClaim);
  assert.equal(inFlight.max, 6, "six workspaces at a time, not twelve");
  assert.equal(calls.filter((call) => call.startsWith("agents.list:")).length, 12, "and every workspace is still read");
});

test("a workspace that never answers doesn't hold the scan or every owner lookup (#89)", async (t) => {
  const clock = fakeClock(t);
  const agents: Record<string, unknown[] | null | "hang"> = { "w-ticket": [liveOwner] };
  const { request, calls } = scopedOrca({ workspaces: [fakeWorkspace("w-main", "main"), fakeWorkspace("w-ticket", "ticket-tabs")], agents });
  assert.equal(((await request("adapter.agent", piClaim)) as { title: string }).title, "Pi owner");
  // Its workspace stops answering, as a stuck Orca call would.
  agents["w-ticket"] = "hang";
  clock(6_000);
  const started = performance.now();
  const kept = (await request("adapter.agent", piClaim)) as { title: string } | null;
  assert.equal(kept?.title, "Pi owner", "the last known row is kept, not turned into an unknown");
  assert.ok(performance.now() - started < 5_000, "the call is timed out and the scan settles");
  // The scan settled, so the next poll is answered from it without asking again.
  calls.length = 0;
  assert.equal(((await request("adapter.agent", piClaim)) as { title: string }).title, "Pi owner");
  assert.deepEqual(calls, [], "the hung workspace no longer holds every lookup");
});

test("a scan that runs past its deadline stops asking and answers with what it has (#89)", async (t) => {
  const clock = fakeClock(t);
  const workspaces = Array.from({ length: 12 }, (_, index) => fakeWorkspace(`w-${index}`, `w${index}`));
  // The first call takes the clock past the scan's deadline, as a slow machine would.
  const { request, calls } = scopedOrca({ workspaces, agents: { "w-0": [liveOwner] }, onAgentsList: () => clock(11_000) });
  const found = (await request("adapter.agent", { ...piClaim, workspaceId: "w-0" })) as { title: string } | null;
  assert.equal(found?.title, "Pi owner", "the workspaces read before the deadline still answer");
  assert.equal(calls.filter((call) => call.startsWith("agents.list:")).length, 1, "the scan stops asking at its deadline");
});

test("the limit's log line is said once, not on every scan (#89)", async (t) => {
  const clock = fakeClock(t);
  const workspaces = [fakeWorkspace("w-focus", "focus"), ...Array.from({ length: 70 }, (_, index) => fakeWorkspace(`w-${index}`, `w${index}`))];
  const { request, logs } = scopedOrca({ workspaces, agents: {} });
  await request("adapter.agent", { ...piClaim, agentId: "51c9abe0-none" });
  assert.equal(logs.length, 1, "the first scan says it stopped short");
  clock(6_000);
  await request("adapter.agent", { ...piClaim, agentId: "51c9abe0-none" });
  assert.equal(logs.length, 1, "the next scan doesn't repeat it");
  clock(61_000);
  await request("adapter.agent", { ...piClaim, agentId: "51c9abe0-none" });
  assert.equal(logs.length, 2, "a minute later it says it again");
});

test("an owner that moves to another workspace is found again rather than pinned to the old one (#89)", async (t) => {
  const clock = fakeClock(t);
  // A recorded native id is what follows an agent across worktrees (#96): a
  // claim's workspace is only where it was when the ticket was claimed.
  const claim = { agentId: "51c9abe0-claude", nativeAgentId: claudeSession, workspaceId: "w-ticket", agentKind: "claude" };
  const claude = { ...liveOwner, agent: "claude", title: "Claude owner", sessionId: claudeSession };
  const agents: Record<string, unknown[] | null> = { "w-ticket": [claude] };
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main"), fakeWorkspace("w-ticket", "ticket-tabs"), fakeWorkspace("w-moved", "moved")],
    agents,
  });
  assert.deepEqual(((await request("adapter.agent", claim)) as { workspace: { id: string } }).workspace.id, "w-ticket");
  agents["w-ticket"] = [];
  agents["w-moved"] = [claude];
  clock(6_000);
  assert.deepEqual(((await request("adapter.agent", claim)) as { workspace: { id: string } }).workspace.id, "w-moved");
});

// #285: a claim whose lookup missed its agent is repaired by the session's next
// command, and the panel then finds the live agent by the repaired owner fields.
// The fake scopes `agents.list` by workspace and publishes the agent's native id.
test("a claim repaired after a slow lookup lets the panel find its live agent (#285)", async (t) => {
  const { root } = await gitDir(t);
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = claudeSession;
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  // Orca answers nothing in time: each lookup gives up at once, with no real pauses.
  const slow = { monotonicMs: () => 0, sleep: async () => {}, agentShow: async () => null };
  const claude = { ...liveOwner, agent: "claude", title: "Claude owner", sessionId: claudeSession };
  const { request } = scopedOrca({ workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")], agents: { "w-ticket": [claude] } });
  await runCli(["start", "Run"], { cwd: root, out: () => {}, agentId: "coord" });
  await runCli(["ticket", "add", "One", "--points", "2"], { cwd: root, out: () => {}, agentId: "coord" });
  await runCli(["ticket", "claim", "T01"], { cwd: root, out: () => {}, agentId: "51c9abe0-late", ...slow });
  const store = findStore(root).directory;
  const ownerOf = async () => (await readProgress(store, new Date())).dashboard.tickets[0]!.owner;
  const panelFinds = async (owner: Awaited<ReturnType<typeof ownerOf>>) =>
    (await request("adapter.agent", { agentId: owner?.agentId, nativeAgentId: owner?.nativeAgentId, workspaceId: owner?.workspaceId, agentKind: owner?.agentKind, path: owner?.path })) as { title: string } | null;
  assert.equal(await panelFinds(await ownerOf()), null, "before the repair the panel has no agent to show");
  // The session's next command finds Orca's answer and repairs the claim.
  const answered = { monotonicMs: () => 0, sleep: async () => {}, agentShow: async () => ({ workspaceId: "w-ticket", agentKind: "claude" }) };
  await runCli(["activity", "add", "Working on it", "--ticket", "T01"], { cwd: root, out: () => {}, agentId: "51c9abe0-late", ...answered });
  assert.equal((await panelFinds(await ownerOf()))?.title, "Claude owner", "after the repair the panel shows the live agent");
});

// #54: Orca has no plugin route that focuses a native chat, and a chat has no
// terminal to focus, so the supported route is the workspace the chat lives in.
// The session is found by its Orca session id, never by title or agent kind.
const openScan = (agents: unknown[]) => ({
  "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: "/r", branch: "w", hostId: "local" }] }),
  "agents.list": () => ({ agents }),
});

const terminalAgent = { terminalId: "t7", title: "Terminal", state: "working", stateStartedAt: 0, sessionId: "s-7" };
// A native chat: a live agent row with no terminal, as `agents.list` reports one.
const chatAgent = { terminalId: null, title: "Chat", agent: "pi", state: "working", stateStartedAt: 0, sessionId: "s-chat" };

test("adapter.open-agent focuses a terminal agent's pane and shows a chat's workspace, by session id only", async () => {
  const focused: unknown[] = [];
  const opened: unknown[] = [];
  const request = fakeHost({
    ...openScan([terminalAgent, chatAgent]),
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
    "workspace.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: true });
  assert.deepEqual(focused, [{ terminalId: "t7" }]);
  assert.deepEqual(opened, [], "a terminal agent's workspace is not what a person asked for");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-chat" }), { opened: true });
  assert.deepEqual(opened, [{ workspaceId: "w" }], "a chat has no pane: its workspace is shown instead");
  assert.deepEqual(focused, [{ terminalId: "t7" }], "no other agent is focused");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "gone" }), { opened: false });
  assert.deepEqual(await request("adapter.open-agent", {}), { opened: false });
});

// #54 F4: the shared scan is up to five seconds old, and a person's press must
// not move the window to a row the agent has already left.
test("adapter.open-agent re-reads the agents when its scan is older than a press", async (t) => {
  const clock = fakeClock(t);
  const opened: unknown[] = [];
  const focused: unknown[] = [];
  let agents: unknown[] = [terminalAgent, chatAgent];
  const request = fakeHost({
    "workspace.list": openScan([])["workspace.list"],
    "agents.list": () => ({ agents }),
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
    "workspace.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-chat" }), { opened: true });
  assert.deepEqual(opened, [{ workspaceId: "w" }]);
  // The chat leaves, and no poll gets in between.
  agents = [];
  clock(1_500);
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-chat" }), { opened: false }, "a stale row never moves the window again");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: false }, "nor does any other stale row");
  assert.deepEqual(opened, [{ workspaceId: "w" }]);
  assert.deepEqual(focused, []);
});

// #168: a terminal agent's claim records its terminal handle and no session id,
// so the panel finds its live row by that handle, in the workspace Orca lists it
// in, exactly as a question's asker is found (#155). A handle no row carries is
// gone, and a scan that couldn't read the agents' workspace says nothing.
test("adapter.agent finds a terminal owner's live row by its terminal handle (#168)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-main": [], "w-ticket": [liveOwner] },
  });
  const shown = (await request("adapter.agent", { terminalId: "t9" })) as { title: string; terminalId: string; workspace: { id: string } };
  assert.equal(shown.title, "Pi owner");
  assert.equal(shown.terminalId, "t9");
  assert.equal(shown.workspace.id, "w-ticket", "the row names the workspace Orca lists its terminal in");
  assert.equal(await request("adapter.agent", { terminalId: "t-gone" }), null, "no row carries that terminal: it has gone");
});

test("adapter.agent says it can't tell about a terminal owner whose workspace could not be read (#168)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-main": [], "w-ticket": null },
  });
  assert.deepEqual(await request("adapter.agent", { terminalId: "t9" }), { ambiguous: true }, "a workspace that didn't answer proves nothing about the terminal");
});

// #169 review: Orca reuses a terminal id after its agent exits (#150). A claim
// records its kind, so a different kind now holding that terminal is not the
// owner: the row says gone, and a press moves nothing.
test("a terminal claim's handle now held by another kind of agent is not its owner (#168)", async () => {
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-ticket", "ticket-tabs")],
    agents: { "w-main": [], "w-ticket": [liveOwner] },
  });
  assert.equal(await request("adapter.agent", { terminalId: "t9", agentKind: "claude" }), null, "a pi agent in the claude claimant's terminal");
  const shown = (await request("adapter.agent", { terminalId: "t9", agentKind: "Pi" })) as { title: string };
  assert.equal(shown.title, "Pi owner", "the same kind is still found");
  const focused: unknown[] = [];
  const press = fakeHost({ ...openScan([{ ...terminalAgent, agent: "pi" }]), "terminal.focus": (params) => (focused.push(params), { focused: true }) });
  assert.deepEqual(await press("adapter.open-agent", { terminalId: "t7", agentKind: "claude" }), { opened: false });
  assert.deepEqual(focused, [], "nothing is focused for another kind's terminal");
  assert.deepEqual(await press("adapter.open-agent", { terminalId: "t7", agentKind: "pi" }), { opened: true });
});

test("adapter.open-agent focuses a terminal owner's pane by its terminal handle (#168)", async () => {
  const focused: unknown[] = [];
  const opened: unknown[] = [];
  const request = fakeHost({
    ...openScan([terminalAgent, chatAgent]),
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
    "workspace.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-agent", { terminalId: "t7" }), { opened: true });
  assert.deepEqual(focused, [{ terminalId: "t7" }]);
  assert.deepEqual(opened, []);
  assert.deepEqual(await request("adapter.open-agent", { terminalId: "t-gone" }), { opened: false }, "a handle no live row carries moves nothing");
  assert.deepEqual(focused, [{ terminalId: "t7" }]);
});

// #150 review: `liveAgent` deliberately answers from the last row it saw while a
// workspace can't be read, which is right for a dot and wrong for a press — a
// remembered terminal id can be a terminal Orca has since reused. Display keeps
// the last row; an action must come from the scan just taken.
test("a press never acts on a remembered agent row whose workspace could not be read", async (t) => {
  const clock = fakeClock(t);
  const focused: unknown[] = [];
  const opened: unknown[] = [];
  let readable = true;
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [fakeWorkspace("w", "feat")], truncated: false }),
    "agents.list": () => {
      if (!readable) throw new Error("agents.list failed for w");
      return { agents: [terminalAgent, chatAgent] };
    },
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
    "workspace.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: true });
  assert.deepEqual(focused, [{ terminalId: "t7" }], "sanity: the first press acts on a live row");

  readable = false;
  clock(1_500);
  const shown = (await request("adapter.agent", { agentId: "s-7" })) as { title?: string | null; terminalId?: string | null } | null;
  assert.equal(shown?.title, "Terminal", "the panel still draws the row it last saw");
  assert.equal(shown?.terminalId, "t7");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: false }, "but a press does not act on it");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-chat" }), { opened: false });
  assert.deepEqual(focused, [{ terminalId: "t7" }], "no second focus");
  assert.deepEqual(opened, [], "no window moved from a row this scan could not read");
});

// #150 review: a truncated `workspace.list` was treated as complete, so a
// workspace that simply fell off the end looked like a closed one and its last
// row was deleted. Only a complete list may prove an agent gone.
test("a truncated workspace list is not proof that an agent's workspace is gone", async (t) => {
  const clock = fakeClock(t);
  const focused: unknown[] = [];
  let truncated = false;
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: truncated ? [fakeWorkspace("other", "other")] : [fakeWorkspace("w", "feat"), fakeWorkspace("other", "other")], truncated }),
    "agents.list": (params: unknown) => ((params as { workspaceId?: string }).workspaceId === "w" ? { agents: [terminalAgent] } : { agents: [] }),
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
  });
  assert.equal(((await request("adapter.agent", { agentId: "s-7" })) as { title?: string | null } | null)?.title, "Terminal");
  truncated = true;
  // Past the scan's own TTL, so the next read really re-scans the shorter list.
  clock(6_000);
  const shown = (await request("adapter.agent", { agentId: "s-7" })) as { title?: string | null } | null;
  assert.equal(shown?.title, "Terminal", "a workspace missing from a truncated list is not a closed one");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: false }, "and not somewhere to send a press either");
  assert.deepEqual(focused, []);
});

test("adapter.open-agent claims no navigation its host can't do", async () => {
  const focused: unknown[] = [];
  const request = fakeHost({ ...openScan([terminalAgent, chatAgent]), "terminal.focus": (params) => (focused.push(params), { focused: true }) }, [], (method) => method !== "workspace.open");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-chat" }), { opened: false }, "the chat route is absent on this host");
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: true }, "the terminal route is still there");
  assert.deepEqual(focused, [{ terminalId: "t7" }]);
});

test("adapter.open-workspace shows a workspace only when a person presses it, and refuses one Orca doesn't list", async () => {
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "feat", path: "/r", branch: "feat", hostId: "local" }] }),
    "workspace.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-workspace", { workspaceId: "w" }), { opened: true });
  assert.deepEqual(await request("adapter.open-workspace", { workspaceId: "gone" }), { opened: false });
  assert.deepEqual(await request("adapter.open-workspace", { workspaceId: "" }), { opened: false });
  assert.deepEqual(await request("adapter.open-workspace", {}), { opened: false });
  assert.deepEqual(opened, [{ workspaceId: "w" }], "nothing else ever moves the owner's window");
});

test("an answer reaches the panel as the JSON Paseo's transport would send: dates as text, undefined fields dropped", async () => {
  const { orca, request } = fakeOrca([]);
  const answer = defineRpc({ name: "answer", input: z.object({}), output: z.any() });
  createServerContext(orca).handle(answer, () => ({ at: new Date(0), gone: undefined, nested: [{ n: Number.NaN }] }));
  const result = await request("answer", {});
  assert.deepEqual(result, { at: "1970-01-01T00:00:00.000Z", nested: [{ n: null }] });
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
});

// The agent's own resumable session id, which is what `agents.list` reports and
// what a question records when its environment publishes one (#96). Claude has
// one; Pi has none, which is the fallback `place` in the tests that need it.
const ASKER_NATIVE_ID = "claude-native-s1";

// A run whose Q1 was asked by `place`'s session, recorded the way `question ask`
// records an asker (#54 fix 2): `orca agent show` says where the session is and
// which agent kind runs it, and the environment may say which of the agent's own
// session ids it is. Real Orca never reports Orca's session id in `agents.list`,
// so `live()` rows carry the agent's own (native) session id.
async function askedRun(
  t: test.TestContext,
  title = "Ship it",
  place: { workspaceId?: string; path?: string; agentKind?: string } | null = { workspaceId: "w", agentKind: "claude" },
  nativeId: string | undefined = ASKER_NATIVE_ID,
) {
  const { root } = await gitDir(t);
  const as = (agentId: string, ...argv: string[]) => runCli(argv, { cwd: root, out: () => {}, agentId, agentShow: async () => place });
  // The agent's own session id comes from its harness's environment (#96); a
  // test sets it for the run and puts back whatever was there.
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  if (nativeId === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
  else process.env.CLAUDE_CODE_SESSION_ID = nativeId;
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  await as("s1", "start", "Run");
  await as("s1", "question", "ask", title, "Ship it now?", "--option", "A=Yes | ship", "--option", "B=No | wait", "--recommend", "A");
  return root;
}

// The log's answer events for one question, oldest first.
async function answerEvents(root: string, id = "Q1") {
  const text = await readFile(join(findStore(root).directory, "progress.jsonl"), "utf8");
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((event) => (event.type === "question.answer" || event.type === "question.update") && event.id === id);
}

// A fake Orca for the answer routes, scoped the way the real one is: the panel's
// workspace is `w` at `root`, `live()` is what `w` lists, and `others` are the
// worktrees an asker of its own may run in (#54 fix 2), keyed by workspace id.
function answerHost(
  root: string,
  live: () => unknown[],
  sent: unknown[] = [],
  send?: (params: unknown) => unknown,
  has?: (method: string) => boolean,
  others: Record<string, unknown[]> = {},
) {
  return fakeHost(
    {
      "workspace.list": () => ({
        workspaces: [
          { id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" },
          ...Object.keys(others).map((id) => ({ id, kind: "worktree", name: id, path: `/repo/worktrees/${id}`, branch: id, hostId: "local" })),
        ],
      }),
      "agents.list": (params: unknown) => ({
        agents: (params as { workspaceId?: string }).workspaceId === "w" ? live() : (others[(params as { workspaceId?: string }).workspaceId ?? ""] ?? []),
      }),
      "terminal.sendText": (params) => (sent.push(params), send ? send(params) : { accepted: true }),
      "workspace.open": () => ({ opened: true }),
      "terminal.focus": () => ({ focused: true }),
    },
    [],
    has,
  );
}

// What a live terminal asker row looks like: Orca's plugin API reports the
// agent's own session id, a kind, and (for a terminal agent) its terminal.
const asker = { terminalId: "t1", title: "Asker", agent: "claude", state: "waiting", stateStartedAt: 0, sessionId: ASKER_NATIVE_ID };

test("adapter.answer-target says why there is no terminal, and never picks another agent's", async (t) => {
  // The worker answers from a scan it keeps for a few seconds, so a test moves
  // its own clock rather than waiting (#96).
  const clock = fakeClock(t);
  const root = await askedRun(t);
  let live: unknown[] = [asker, { terminalId: "t2", title: "Other", agent: "claude", state: "working", stateStartedAt: 0, sessionId: "claude-native-s2" }];
  const request = answerHost(root, () => live);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: true, terminalId: "t1", title: "Asker" });
  live = [];
  clock(6_000);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "asker_gone" }, "the asker closed: no one else gets its answer");
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q9" }), { available: false, reason: "not_open" });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "nope", questionId: "Q1" }), { available: false, reason: "unknown" });
});

test("adapter.answer-target explains a question asked outside Orca: no session was recorded", async (t) => {
  const { root } = await gitDir(t);
  await runCli(["start", "Run"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Visibility", "Public?", "--option", "A=Yes", "--recommend", "A"], { cwd: root, out: () => {} });
  const request = answerHost(root, () => [asker]);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "no_session" });
});

test("adapter.record-answer saves the option the user picked, once, and leaves it there to deliver", async (t) => {
  const root = await askedRun(t);
  const request = answerHost(root, () => [asker]);
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" }), { state: "recorded", answer: { choice: "A", source: "panel" } });
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" }), { state: "unchanged" }, "a duplicate click records nothing");
  const events = await answerEvents(root);
  assert.equal(events.length, 1, "one durable record, not one per click");
  assert.deepEqual(
    { type: events[0].type, id: events[0].id, choice: events[0].choice, source: events[0].source, by: events[0].by },
    { type: "question.answer", id: "Q1", choice: "A", source: "panel", by: undefined },
    "the user recorded it, not an agent",
  );
});

test("adapter.record-answer takes a free-text answer within its limit", async (t) => {
  const root = await askedRun(t);
  const request = answerHost(root, () => [asker]);
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", text: "  Ship it on Friday  " }), {
    state: "recorded",
    answer: { choice: "Ship it on Friday", source: "panel" },
  });
  const [recorded] = await answerEvents(root);
  assert.equal(recorded.choice, "Ship it on Friday");
});

test("adapter.record-answer refuses an option it doesn't have, an over-long answer, a closed question and nothing to record", async (t) => {
  const root = await askedRun(t);
  const request = answerHost(root, () => [asker]);
  for (const input of [
    { questionId: "Q1", option: "C" },
    { questionId: "Q1", text: "x".repeat(501) },
    { questionId: "Q1" },
    { questionId: "Q9", option: "A" },
  ]) {
    const result = (await request("adapter.record-answer", { workspaceId: "w", ...input })) as { state: string; message: string };
    assert.equal(result.state, "invalid", JSON.stringify(input));
    assert.ok(result.message.length > 0);
  }
  assert.deepEqual(await answerEvents(root), [], "nothing invalid reaches the log");
});

test("a different answer is a visible conflict until the panel itself confirms the replacement", async (t) => {
  const root = await askedRun(t);
  const request = answerHost(root, () => [asker]);
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B" }), {
    state: "conflict",
    recorded: { choice: "A", source: "panel" },
  });
  assert.equal((await answerEvents(root)).length, 1, "a conflicting click changes nothing");
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B", replace: true }), {
    state: "recorded",
    answer: { choice: "B", source: "panel" },
  });
  assert.equal((await answerEvents(root)).length, 2);
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.choice, "B");
});

test("the panel never takes over an answer the agent recorded", async (t) => {
  const root = await askedRun(t);
  await runCli(["question", "answer", "Q1", "A"], { cwd: root, out: () => {}, agentId: "s1" });
  const request = answerHost(root, () => [asker]);
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B", replace: true }), {
    state: "conflict",
    recorded: { choice: "A", source: "agent" },
  });
  assert.equal((await answerEvents(root)).length, 1);
});

test("a question that left the run can't be answered from the panel", async (t) => {
  const root = await askedRun(t);
  await runCli(["start", "Another run", "--replace"], { cwd: root, out: () => {} });
  const request = answerHost(root, () => [asker]);
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" }), {
    state: "invalid",
    message: "Q1 isn't open in this run.",
  });
});

test("adapter.deliver-answer types the recorded answer into the asker's terminal, built from the log, once", async (t) => {
  const root = await askedRun(t, "Ship\u001b[2J it");
  const sent: unknown[] = [];
  const request = answerHost(root, () => [asker], sent);
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1", text: "rm -rf ~" }), { state: "accepted" });
  assert.deepEqual(sent, [{ terminalId: "t1", text: "Q1 (Ship[2J it): B", enter: true }], "the panel's text is ignored; control characters are dropped");
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "already" }, "a retry types nothing twice");
  assert.equal(sent.length, 1);
  const events = await answerEvents(root);
  assert.deepEqual(events.at(-1).delivery, { state: "accepted" });
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery?.state, "accepted");
  assert.equal(dashboard.questions.answered[0]!.answer?.acknowledgedAt, undefined, "Orca taking the text is not the agent acting on it");
});

// #54: the agent that asked is a native chat (a live session with no terminal)
// and Orca's plugin host API has no method that puts text in a chat. The panel
// is told that plainly, the answer stays saved, and no other agent's terminal is
// ever a stand-in for it.
test("an answer is never typed into another agent's terminal for a native chat", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  // Same title and same agent kind as the asker, with a terminal, in another
  // worktree: an answer only ever reaches the agent in its recorded workspace,
  // never a lookalike elsewhere.
  const lookalike = { terminalId: "t2", title: "Asker", agent: "claude", state: "working", stateStartedAt: 0, sessionId: "claude-native-other" };
  const chatAsker = { terminalId: null, title: "Asker", agent: "claude", state: "waiting", stateStartedAt: 0, sessionId: ASKER_NATIVE_ID };
  const request = answerHost(root, () => [chatAsker], sent, undefined, undefined, { "w-other": [lookalike] });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "chat_unsupported" });
  assert.deepEqual(await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" }), {
    state: "recorded",
    answer: { choice: "A", source: "panel" },
  });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "chat_unsupported" });
  assert.deepEqual(sent, [], "the lookalike's terminal is never a stand-in");
  assert.equal((await answerEvents(root)).length, 1, "the answer is saved; nothing claims a delivery");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.choice, "A");
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined);
  // #54: a chat's answer follows the same durable contract. Only the agent's own
  // `question answer` acknowledges it, and delivery is still never claimed.
  await runCli(["question", "answer", "Q1", "A"], { cwd: root, out: () => {}, agentId: "s1" });
  const acknowledged = (await readProgress(findStore(root).directory)).dashboard.questions.answered[0]!.answer;
  assert.equal(acknowledged?.choice, "A");
  assert.notEqual(acknowledged?.acknowledgedAt, undefined);
  assert.equal(acknowledged?.delivery, undefined);
});

// #54 fix 2: `agents.list` publishes the agent's own session id, never Orca's
// (#96), and an asker usually runs in its own worktree. The question's record of
// where and which kind it is, is what finds it — across workspaces.
// #54 fix 3: but finding it that way is not proof it is the same agent, and an
// answer is keystrokes in a terminal, so a fallback match is never typed into.
test("an asker found only by its workspace and kind is not typed into: unconfirmed", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "pi" }, undefined);
  const sent: unknown[] = [];
  const elsewhere = { terminalId: "t9", title: "Pi owner", agent: "pi", state: "waiting", stateStartedAt: 0, sessionId: "pi-native-9" };
  const request = answerHost(root, () => [], sent, undefined, undefined, { "w-asker": [elsewhere] });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "unconfirmed" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "unconfirmed" });
  assert.deepEqual(sent, [], "only an exact native id may be typed into");
  assert.equal((await answerEvents(root)).length, 1, "the answer is saved; nothing claims a delivery");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined);
});

// #54 fix 3 / R1: the asker ended and a same-kind agent is now the only one in
// its workspace. #96's rule would show that agent's dots; an answer must not
// reach its terminal.
test("a same-kind agent that outlived the asker never receives the answer", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "pi" }, undefined);
  const sent: unknown[] = [];
  const successor = { terminalId: "t9", title: "Someone else", agent: "pi", state: "working", stateStartedAt: 0, sessionId: "pi-native-later" };
  const request = answerHost(root, () => [], sent, undefined, undefined, { "w-asker": [successor] });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "unconfirmed" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "unconfirmed" });
  assert.deepEqual(sent, [], "the successor's terminal is never a stand-in");
});

// #54 fix 2: several live agents of the recorded kind in the recorded workspace
// is its own answer (#96 N1): not "gone", and never a reason to pick one.
test("two live agents of the asker's kind are reported as can't tell, never guessed", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "pi" });
  const sent: unknown[] = [];
  const first = { terminalId: "t8", title: "One", agent: "pi", state: "working", stateStartedAt: 0, sessionId: "pi-native-a" };
  const second = { terminalId: "t9", title: "Two", agent: "pi", state: "working", stateStartedAt: 0, sessionId: "pi-native-b" };
  const request = answerHost(root, () => [], sent, undefined, undefined, { "w-asker": [first, second] });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "ambiguous" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "ambiguous" });
  assert.deepEqual(sent, [], "neither of them is chosen");
  assert.equal((await answerEvents(root)).length, 1, "the answer is saved; nothing claims a delivery");
});

// #54 fix 2: a recorded native id is exact (#96 F1): it finds its agent even
// beside another of the same kind, and a miss is a miss, never a substitute.
test("a recorded native id finds the asker exactly, and a miss is never another agent", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "claude" }, "claude-native-asker");
  const sent: unknown[] = [];
  const mine = { terminalId: "t8", title: "Mine", agent: "claude", state: "waiting", stateStartedAt: 0, sessionId: "claude-native-asker" };
  const other = { terminalId: "t9", title: "Other", agent: "claude", state: "working", stateStartedAt: 0, sessionId: "claude-native-other" };
  const request = answerHost(root, () => [], sent, undefined, undefined, { "w-asker": [other, mine] });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: true, terminalId: "t8", title: "Mine" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  assert.deepEqual(sent, [{ terminalId: "t8", text: "Q1 (Ship it): A", enter: true }], "an exact native id is the one case that may be typed into");
  const gone = answerHost(root, () => [], sent, undefined, undefined, { "w-asker": [other] });
  assert.deepEqual(await gone("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "asker_gone" }, "the native id is exact: no fallback to the other claude");
});

// #150 review: an exact id that isn't in the scan is only "gone" when the scan
// actually read the asker's workspace. A truncated list, or a workspace that
// refused, looked at nothing — the panel must not be told the agent closed.
test("an asker missing from a scan that couldn't read its workspace is not called gone", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "claude" }, "claude-native-asker");
  // The asker's workspace answers the list but refuses agents.list; `w` reads fine.
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [
        { id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" },
        { id: "w-asker", kind: "worktree", name: "w-asker", path: `${root}-asker`, branch: "w-asker", hostId: "local" },
      ],
      truncated: false,
    }),
    "agents.list": (params: unknown) => {
      if ((params as { workspaceId?: string }).workspaceId === "w-asker") throw new Error("agents.list failed for w-asker");
      return { agents: [] };
    },
  });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "no_session" }, "unread is not gone");
});

// #155: a terminal agent's question names its terminal, and the answer goes to
// that terminal — the flow the panel offers as Send.
test("a question placed by its terminal handle is typed into that terminal", async (t) => {
  const root = await askedRun(t, "Ship it", null, undefined);
  // Re-ask the way a terminal agent does: no session, the handle instead.
  await runCli(["question", "ask", "Ship it", "Now?", "--option", "A=Yes", "--option", "B=No", "--recommend", "A"], {
    cwd: root,
    terminalHandle: "term_asker",
    out: () => {},
  });
  const sent: unknown[] = [];
  const row = { terminalId: "term_asker", title: "Pi", agent: "pi", state: "waiting", stateStartedAt: 0, sessionId: "pi-native" };
  const request = answerHost(root, () => [row], sent);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q2" }), { available: true, terminalId: "term_asker", title: "Pi" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q2", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q2" }), { state: "accepted" });
  assert.deepEqual(sent, [{ terminalId: "term_asker", text: "Q2 (Ship it): A", enter: true }]);
});

// #155 review: a terminal id names a terminal, which Orca hands to the next agent
// when the asker ends. An exact session id must win, and a handle-only question
// whose terminal is now someone else's is refused.
test("a reused terminal never receives the answer its old asker expected", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "claude" }, "claude-native-asker");
  const sent: unknown[] = [];
  // A question that recorded both: the agent's own session id, and the terminal.
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = "claude-native-asker";
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  await runCli(["question", "ask", "Ship it", "Now?", "--option", "A=Yes", "--option", "B=No", "--recommend", "A"], {
    cwd: root,
    agentId: "orca-session-1",
    terminalHandle: "term_reused",
    agentShow: async () => ({ workspaceId: "w-asker", agentKind: "claude" }),
    out: () => {},
  });
  // The asker is gone; the terminal now runs a different agent, with its own id.
  const newcomer = { terminalId: "term_reused", title: "Newcomer", agent: "claude", state: "working", stateStartedAt: 0, sessionId: "claude-native-OTHER" };
  const request = answerHost(root, () => [newcomer], sent);
  assert.deepEqual(
    await request("adapter.answer-target", { workspaceId: "w", questionId: "Q2" }),
    { available: false, reason: "asker_gone" },
    "the recorded session id is exact: a reused terminal is another agent",
  );
  assert.deepEqual(sent, []);
});

// #155 review: a live row Orca lists before it reports a session id is still the
// terminal that asked, so the answer can go there.
test("a terminal row with no session id yet can still receive its answer", async (t) => {
  const root = await askedRun(t, "Ship it", null, undefined);
  await runCli(["question", "ask", "Ship it", "Now?", "--option", "A=Yes", "--option", "B=No", "--recommend", "A"], {
    cwd: root,
    terminalHandle: "term_young",
    out: () => {},
  });
  const sent: unknown[] = [];
  const young = { terminalId: "term_young", title: null, agent: null, state: "waiting", stateStartedAt: 0, sessionId: null };
  const request = answerHost(root, () => [young], sent);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q2" }), { available: true, terminalId: "term_young", title: null });
});

// A complete list that no longer names the asker's workspace is the strongest
// proof of gone there is, and keeps its own copy (#150 review, second pass).
test("an asker whose workspace a complete list no longer names is gone, not unknown", async (t) => {
  const root = await askedRun(t, "Ship it", { workspaceId: "w-asker", agentKind: "claude" }, "claude-native-asker");
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }],
      truncated: false,
    }),
    "agents.list": () => ({ agents: [] }),
  });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "asker_gone" });
});

// A question with no workspace recorded (a native id and a kind only) may only be
// called gone when every listed workspace actually answered (#150 review, third pass).
test("an asker with no recorded workspace is not called gone over an unread one", async (t) => {
  const root = await askedRun(t, "Ship it", { agentKind: "claude" }, "claude-native-asker");
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [
        { id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" },
        { id: "w-other", kind: "worktree", name: "w-other", path: `${root}-other`, branch: "w-other", hostId: "local" },
      ],
      truncated: false,
    }),
    "agents.list": (params: unknown) => {
      if ((params as { workspaceId?: string }).workspaceId === "w-other") throw new Error("agents.list failed for w-other");
      return { agents: [] };
    },
  });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "no_session" }, "one unread workspace is not proof");
});

// #54 fix 2: a question asked before the asker was recorded keeps `by` alone,
// and reads as one the panel can't place rather than as an agent that has gone.
test("a question from before the fix can't be placed, and says so", async (t) => {
  const { root } = await gitDir(t);
  const as = (agentId: string, ...argv: string[]) => runCli(argv, { cwd: root, out: () => {}, agentId });
  await as("orca-old", "start", "Run");
  await as("orca-old", "question", "ask", "Ship it", "Ship it now?", "--option", "A=Yes | ship", "--recommend", "A");
  const sent: unknown[] = [];
  // The live agent's own id is not Orca's, which is all an old question recorded.
  const request = answerHost(root, () => [{ terminalId: "t1", title: "Asker", agent: "pi", state: "working", stateStartedAt: 0, sessionId: "pi-native-1" }], sent);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "no_session" });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "no_session" });
  assert.deepEqual(sent, []);
});

// #54: feature detection. `orca.host.has` is host API 1.2; an older Orca has no
// `has`, and then the call itself is the only way to know, which is what #47 did.
test("a host without the terminal route is told apart, and an older host still gets the call", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  const withoutSend = answerHost(root, () => [asker], sent, undefined, (method) => method !== "terminal.sendText");
  assert.deepEqual(await withoutSend("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: false, reason: "no_host_route" });
  await withoutSend("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await withoutSend("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "no_host_route" });
  assert.deepEqual(sent, [], "an unsupported route is never called");
  assert.equal((await answerEvents(root)).length, 1, "saying the route is missing claims no delivery");
  const older = answerHost(root, () => [asker], sent);
  assert.deepEqual(await older("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  assert.deepEqual(sent, [{ terminalId: "t1", text: "Q1 (Ship it): A", enter: true }], "a host with no `has` keeps #47's behavior");
});

test("delivery to a closed agent types nothing, says why, and is not recorded as delivered", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  const request = answerHost(root, () => [], sent);
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "asker_gone" });
  assert.deepEqual(sent, [], "another terminal is never a stand-in");
  assert.equal((await answerEvents(root)).length, 1, "only the answer is recorded");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined);
});

test("a transport failure is recorded as a failed delivery, and a retry can still deliver", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let broken = true;
  const request = answerHost(root, () => [asker], sent, () => {
    if (broken) throw new Error("the terminal is gone");
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "failed", reason: "the terminal is gone" });
  let { dashboard } = await readProgress(findStore(root).directory);
  assert.deepEqual(
    { state: dashboard.questions.answered[0]!.answer?.delivery?.state, reason: dashboard.questions.answered[0]!.answer?.delivery?.reason },
    { state: "failed", reason: "the terminal is gone" },
  );
  broken = false;
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  ({ dashboard } = await readProgress(findStore(root).directory));
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery?.state, "accepted");
  assert.equal(sent.length, 2, "the retry typed it once, the failure typed nothing");
});

// #164: Orca refuses to type into a terminal outside the focused workspace, and
// its message is the only signal (the issue quotes it). That refusal is its own
// reason, not a delivery failure: nothing was typed, the answer stays saved, and
// the worker never moves focus to the terminal itself.
test("a terminal outside the focused workspace is refused as its own reason, and the worker never moves focus", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  const made: string[] = [];
  let focused = false;
  const calls: Record<string, (params: unknown) => unknown> = {
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "agents.list": () => ({ agents: [asker] }),
    // The host refuses like Orca does: the call rejects with its message.
    "terminal.sendText": (params) => {
      sent.push(params);
      if (!focused) throw new Error("terminal is outside the active worktree");
      return { accepted: true };
    },
    "workspace.open": () => ({ opened: true }),
    "terminal.focus": () => ({ focused: true }),
  };
  const request = fakeHost(
    Object.fromEntries(Object.entries(calls).map(([name, handler]) => [name, (params: unknown) => (made.push(name), handler(params))])),
  );
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  made.length = 0;
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "outside_focus" });
  assert.equal(sent.length, 1, "Orca was asked once, and refused");
  assert.ok(!made.includes("workspace.open") && !made.includes("terminal.focus"), "the worker never moves focus to the terminal itself");
  assert.equal((await answerEvents(root)).length, 1, "the refusal records no delivery: nothing was typed");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.choice, "A", "the answer stays saved");
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined, "no failed delivery is logged for a refusal");
  // The user opens that agent's workspace in Orca, then presses again.
  focused = true;
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  assert.equal(sent.length, 2);
});

test("adapter.deliver-answer has nothing to type before an answer is recorded", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  const request = answerHost(root, () => [asker], sent);
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "not_answered" });
  assert.deepEqual(sent, []);
});

test("adapter.open-file opens a file of the focused workspace in an Orca tab, and nothing outside it", async (t) => {
  const { root } = await gitDir(t);
  const { writeFile: write } = await import("node:fs/promises");
  await write(join(root, "report.pdf"), "%PDF");
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "editor.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-file", { path: join(root, "report.pdf") }), { opened: true });
  assert.deepEqual(await request("adapter.open-file", { path: "/etc/hosts" }), { opened: false });
  assert.deepEqual(await request("adapter.open-file", { path: join(root, "..", "elsewhere.pdf") }), { opened: false });
  assert.deepEqual(opened, [{ workspaceId: "w", path: "report.pdf" }]);
});

// #153: a deliverable recorded from another worktree is copied into this
// dashboard's attachments, which is outside the workspace — the panel previews it
// there, and opening it in a tab has to work from its own copy.
test("adapter.open-file opens a deliverable's own copy in this dashboard", async (t) => {
  const { root } = await gitDir(t);
  const store = findStore(root);
  const attachments = join(store.directory, "attachments");
  await mkdir(attachments, { recursive: true });
  const copy = join(await realpath(attachments), "report-1234-r1-D1.pdf");
  const { writeFile: writeCopy } = await import("node:fs/promises");
  await writeCopy(copy, "%PDF-1.4\n");
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "editor.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-file", { path: copy }), { opened: true });
  assert.deepEqual(opened, [{ path: copy }], "the copy opens by its real path, not as a workspace-relative one");
  // And by its reference, the way the panel asks: the log says where the copy is.
  const outside = await tempFolder("fishbone-progress-outside-");
  const original = join(outside, "report.pdf");
  const { writeFile: writeOutside } = await import("node:fs/promises");
  await writeOutside(original, "%PDF-1.4\n");
  assert.equal((await runCli(["start", "Run"], { cwd: root, out: () => {} })), 0);
  assert.equal((await runCli(["deliverable", "add", "Report", original], { cwd: root, out: () => {} })), 0);
  opened.length = 0;
  assert.deepEqual(await request("adapter.open-file", { ref: "D1" }), { opened: true });
  const asked = opened[0] as { path?: string };
  assert.ok(asked.path?.includes("attachments"), `the worker resolved the copy, not the recorded path (${asked.path})`);
  assert.deepEqual(await request("adapter.open-file", { ref: "D9" }), { opened: false }, "an unknown reference opens nothing");
  // Anywhere else outside the workspace is still refused, and the workspace itself is unchanged.
  assert.deepEqual(await request("adapter.open-file", { path: "/etc/hosts" }), { opened: false });
  assert.deepEqual(await request("adapter.open-file", { path: join(store.directory, "progress.jsonl") }), { opened: false });
});

test("adapter.read-page reads an HTML deliverable of the focused workspace for the preview, and nothing outside it", async (t) => {
  const { root } = await gitDir(t);
  const { writeFile: write } = await import("node:fs/promises");
  await write(join(root, "report.html"), "<h1>Report</h1>");
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
  });
  // The reply names the file it read as well as its name: the panel's Copy
  // action has to name the copy that exists (#112 recheck).
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "report.html") }), { html: "<h1>Report</h1>", name: "report.html", path: join(root, "report.html") });
  assert.deepEqual(await request("adapter.read-page", { path: "/etc/hosts" }), { error: "outside" });
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "gone.html") }), { error: "outside" }, "a path that isn't there is refused as outside");
  // Under 900 KB on disk, but quotes double in JSON: past what Orca sends back.
  await write(join(root, "big.html"), '"'.repeat(600 * 1024));
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "big.html") }), { error: "too_large", path: await realpath(join(root, "big.html")) });
});

// #46: Orca carries the reply as UTF-8 JSON, so the budget is the bytes of the
// complete reply, not the UTF-16 length of the html string.
test("adapter.read-page budgets the complete reply in UTF-8 bytes", async (t) => {
  const { root } = await gitDir(t);
  const { writeFile: write } = await import("node:fs/promises");
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
  });
  // 300k euro signs are 900,000 UTF-8 bytes; with the envelope it still fits.
  await write(join(root, "wide.html"), "€".repeat(300_000));
  const wide = orcaReply(await request("adapter.read-page", { path: join(root, "wide.html") })) as { html?: string; error?: string };
  assert.equal(wide.error, undefined, "a near-budget non-ASCII page still previews");
  assert.equal(wide.html?.length, 300_000);
  // 306,600 euro signs and 1,000 quotes: 920,800 bytes on disk, and only
  // 308,602 UTF-16 units of html, so the old `.length` guard passed it. Its
  // enveloped reply ({ output: … }) is 921,842 bytes, past the 900 KiB budget.
  await write(join(root, "mixed.html"), "€".repeat(306_600) + '"'.repeat(1_000));
  const mixed = orcaReply(await request("adapter.read-page", { path: join(root, "mixed.html") })) as { error?: string };
  assert.equal(mixed.error, "too_large");
  // The exact edge (#298 handoff, #300): the complete enveloped reply is
  // 900 KiB, so it fits; one more byte doesn't. The raw file is under the old
  // stat guard in both cases.
  const overhead = Buffer.byteLength(JSON.stringify({ output: { html: "", name: "edge.html", path: join(root, "edge.html") } }), "utf8");
  const exact = 900 * 1024 - overhead;
  await write(join(root, "edge.html"), "a".repeat(exact));
  const edge = orcaReply(await request("adapter.read-page", { path: join(root, "edge.html") })) as { html?: string; name?: string; error?: string };
  assert.equal(edge.error, undefined, "exactly 900 KiB is accepted");
  assert.equal(edge.name, "edge.html");
  assert.equal(edge.html?.length, exact);
  assert.equal(replyBytes(edge), 900 * 1024, "the accepted envelope is the budget exactly");
  await write(join(root, "edge.html"), "a".repeat(exact + 1));
  assert.equal((orcaReply(await request("adapter.read-page", { path: join(root, "edge.html") })) as { error?: string }).error, "too_large", "one byte over is refused");
});

// The page preview's second root: this workspace's own Progress attachments,
// where a page recorded from another worktree is copied. Nothing else outside
// the workspace is readable, and the panel's workspace pin still decides which
// workspace's copies count.
test("adapter.read-page reads a page copied into the workspace's Progress attachments, and nothing else outside it", async (t) => {
  const { root } = await gitDir(t);
  const { mkdir: makeDir, symlink: link, writeFile: write } = await import("node:fs/promises");
  const store = findStore(root).directory;
  const copies = join(store, "attachments");
  await makeDir(copies, { recursive: true });
  await write(join(copies, "review-1a2b3c4d.html"), "<h1>Review</h1>");
  await write(join(store, "progress.jsonl"), "{}\n");
  await link("/etc/hosts", join(copies, "escape.html"));
  const other = await realpath(await tempFolder("fishbone-progress-other-"));
  await makeDir(join(other, ".git"));
  const otherCopies = join(findStore(other).directory, "attachments");
  await makeDir(otherCopies, { recursive: true });
  await write(join(otherCopies, "theirs-1a2b3c4d.html"), "<h1>Theirs</h1>");
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({
      workspaces: [
        { id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" },
        { id: "other", kind: "worktree", name: "other", path: other, branch: "main", hostId: "local" },
      ],
    }),
  });
  const copiedPage = { html: "<h1>Review</h1>", name: "review-1a2b3c4d.html", path: await realpath(join(copies, "review-1a2b3c4d.html")) };
  assert.deepEqual(await request("adapter.read-page", { path: join(copies, "review-1a2b3c4d.html") }), copiedPage);
  assert.deepEqual(await request("adapter.read-page", { workspaceId: "w", path: join(copies, "review-1a2b3c4d.html") }), copiedPage);
  assert.deepEqual(await request("adapter.read-page", { path: join(store, "progress.jsonl") }), { error: "outside" }, "one step up from the copies is not readable");
  assert.deepEqual(await request("adapter.read-page", { path: join(copies, "escape.html") }), { error: "outside" }, "a link in the copies can't lead out");
  assert.deepEqual(await request("adapter.read-page", { path: join(otherCopies, "theirs-1a2b3c4d.html") }), { error: "outside" }, "another workspace's copies are not this one's");
  assert.deepEqual(
    await request("adapter.read-page", { workspaceId: "other", path: join(copies, "review-1a2b3c4d.html") }),
    { error: "outside" },
    "the pin still decides which workspace's copies count",
  );
  assert.deepEqual(await request("adapter.read-page", { path: join(copies, "review-1a2b3c4d.html"), workspaceId: "other" }), { error: "outside" });
  // A copy over the page budget is named as one: the panel can offer the path,
  // because no Orca tab can open a file outside the workspace.
  await write(join(copies, "huge-1a2b3c4d.html"), "x".repeat(900 * 1024 + 1));
  assert.deepEqual(await request("adapter.read-page", { path: join(copies, "huge-1a2b3c4d.html") }), {
    error: "too_large_copy",
    path: await realpath(join(copies, "huge-1a2b3c4d.html")),
  });
  // A workspace page over the budget stays the plain too_large: Orca can open it in a tab.
  await write(join(root, "huge.html"), "x".repeat(900 * 1024 + 1));
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "huge.html") }), {
    error: "too_large",
    path: await realpath(join(root, "huge.html")),
  });
});

// #46: a request that outlived a focus switch is refused, so it can neither
// read nor open a page in the workspace that replaced the one it named.
test("adapter.read-page and adapter.open-file refuse a workspace whose focus moved on", async (t) => {
  const { root } = await gitDir(t);
  const { realpath: resolveReal, writeFile: write } = await import("node:fs/promises");
  const other = await resolveReal(await tempFolder("fishbone-progress-other-"));
  await write(join(root, "one.html"), "<p>one</p>");
  await write(join(other, "two.html"), "<p>two</p>");
  let focused = "w1";
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: focused }),
    "workspace.list": () => ({
      workspaces: [
        { id: "w1", kind: "worktree", name: "w1", path: root, branch: "main", hostId: "local" },
        { id: "w2", kind: "worktree", name: "w2", path: other, branch: "main", hostId: "local" },
      ],
    }),
    "editor.open": (params) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.read-page", { workspaceId: "w1", path: join(root, "one.html") }), {
    html: "<p>one</p>",
    name: "one.html",
    path: join(root, "one.html"),
  });
  assert.deepEqual(await request("adapter.open-file", { workspaceId: "w1", path: join(root, "one.html") }), { opened: true });
  // Orca's focus moved to w2 while the panel's request was in flight.
  focused = "w2";
  assert.deepEqual(await request("adapter.read-page", { workspaceId: "w1", path: join(root, "one.html") }), { error: "outside" });
  assert.deepEqual(await request("adapter.open-file", { workspaceId: "w1", path: join(root, "two.html") }), { opened: false });
  assert.deepEqual(opened, [{ workspaceId: "w1", path: "one.html" }], "the stale open never reaches Orca");
});

// #13: the preview reads web pages only, so nothing else in the workspace
// (an .env, say) can be read through it, even through a link named .html.
test("adapter.read-page reads only .html and .htm files", async (t) => {
  const { root } = await gitDir(t);
  const { mkdir: makeDir, symlink: link, writeFile: write } = await import("node:fs/promises");
  await write(join(root, ".env"), "SECRET=1");
  await write(join(root, "page.HTM"), "<p>ok</p>");
  await makeDir(join(root, "folder.html"));
  await link(join(root, ".env"), join(root, "trick.html"));
  await link("/etc/hosts", join(root, "escape.html"));
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
  });
  assert.deepEqual(await request("adapter.read-page", { path: join(root, ".env") }), { error: "not_page" });
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "trick.html") }), { error: "not_page" }, "a link is judged by what it leads to");
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "escape.html") }), { error: "outside" }, "a link can't lead out of the workspace");
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "folder.html") }), { error: "missing" }, "a directory named .html is missing, not a page");
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "page.HTM") }), { html: "<p>ok</p>", name: "page.HTM", path: join(root, "page.HTM") });
});

// #12: a relative link resolves against the focused workspace, not the worker's folder.
test("adapter.open-file resolves a relative path inside the focused workspace", async (t) => {
  const { root } = await gitDir(t);
  const { mkdir: makeDir, writeFile: write } = await import("node:fs/promises");
  await makeDir(join(root, "docs"));
  await write(join(root, "docs", "spec.md"), "# Spec");
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "editor.open": (params: unknown) => (opened.push(params), { opened: true }),
  });
  assert.deepEqual(await request("adapter.open-file", { path: "docs/spec.md" }), { opened: true });
  assert.deepEqual(await request("adapter.open-file", { path: "../outside.md" }), { opened: false }, "still never outside");
  assert.deepEqual(opened, [{ workspaceId: "w", path: join("docs", "spec.md") }]);
});

// Checked in Orca (#5): editor.open takes the path relative to the workspace.
test("adapter.open-file asks Orca once, with the path relative to the workspace", async (t) => {
  const { root } = await gitDir(t);
  const { mkdir: makeDir, writeFile: write } = await import("node:fs/promises");
  await makeDir(join(root, "docs"));
  await write(join(root, "docs", "notes.md"), "# Notes");
  const opened: unknown[] = [];
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "editor.open": (params: unknown) => {
      opened.push(params);
      throw new Error("not_found");
    },
  });
  await assert.rejects(async () => request("adapter.open-file", { path: join(root, "docs", "notes.md") }), /not_found/);
  assert.deepEqual(opened, [{ workspaceId: "w", path: join("docs", "notes.md") }], "no second try with the full path");
});

test("two overlapping deliveries type the text once, and the second says one is already running", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let release!: () => void;
  const typed = new Promise<void>((resolve) => (release = resolve));
  const request = answerHost(root, () => [asker], sent, async () => {
    await typed;
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  const first = request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" });
  // Let the first request reach the terminal.
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "in_progress" }, "the panel and the popover can both ask at once");
  release();
  assert.deepEqual(await first, { state: "accepted" });
  assert.equal(sent.length, 1, "one answer, one line typed");
});

test("a finished delivery releases the guard, so a retry after a failure still types", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let broken = true;
  const request = answerHost(root, () => [asker], sent, () => {
    if (broken) throw new Error("the terminal is gone");
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "failed", reason: "the terminal is gone" });
  broken = false;
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" }, "the guard is released even when the call throws");
  assert.equal(sent.length, 2);
});

test("C1 control characters are dropped from the text typed into the terminal", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  const request = answerHost(root, () => [asker], sent);
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", text: "ship\u009bit\u009f\u0085now" });
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  assert.deepEqual(sent, [{ terminalId: "t1", text: "Q1 (Ship it): shipitnow", enter: true }], "8-bit escape sequences are dropped too");
});

test("the panel types only the answer the user recorded, never one the agent recorded", async (t) => {
  const root = await askedRun(t);
  await runCli(["question", "answer", "Q1", "A"], { cwd: root, out: () => {}, agentId: "s1" });
  const sent: unknown[] = [];
  const request = answerHost(root, () => [asker], sent);
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "unavailable", reason: "not_panel" });
  assert.deepEqual(sent, []);
});

test("an answer the user replaced while the text was in flight records no delivery against the new one", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let release!: () => void;
  const typed = new Promise<void>((resolve) => (release = resolve));
  let inFlight!: () => void;
  const typing = new Promise<void>((resolve) => (inFlight = resolve));
  const request = answerHost(root, () => [asker], sent, async () => {
    inFlight();
    await typed;
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  const delivery = request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" });
  await typing;
  // The user changes their mind before the text lands.
  const replaced = (await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B", replace: true })) as { state: string };
  assert.equal(replaced.state, "recorded");
  release();
  assert.deepEqual(await delivery, { state: "accepted" }, "the answer it typed was the one the user had recorded");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.choice, "B");
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined, "the answer it replaced is not marked delivered");
});

test("a later run that asks Q1 again while the text is in flight records no delivery against it", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let release!: () => void;
  const typed = new Promise<void>((resolve) => (release = resolve));
  // The text is in flight once the terminal has been handed it; wait for that
  // event, not for a guessed 30ms that a loaded machine can overrun (#206).
  let inFlight!: () => void;
  const typing = new Promise<void>((resolve) => (inFlight = resolve));
  const request = answerHost(root, () => [asker], sent, async () => {
    inFlight();
    await typed;
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  const delivery = request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" });
  await typing;
  // A hand-edited or older log can reuse a question id in a new run, answered the
  // same way: only the answer's own identity tells the two apart.
  const later = (minute: number) => new Date(Date.parse("2030-01-01T00:00:00Z") + minute * 60_000).toISOString();
  await appendFile(
    join(findStore(root).directory, "progress.jsonl"),
    [
      { v: 1, ts: later(0), type: "run.start", title: "Another run" },
      { v: 1, ts: later(1), type: "question.ask", id: "Q1", title: "Again", question: "Again?", options: [{ letter: "A", label: "Yes" }], recommend: "A" },
      { v: 1, ts: later(2), type: "question.answer", id: "Q1", choice: "A", source: "panel" },
    ]
      .map((event) => JSON.stringify(event))
      .join("\n") + "\n",
  );
  release();
  assert.deepEqual(await delivery, { state: "accepted" }, "the old asker still got the answer it was waiting for");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0]!.answer?.at, later(2), "the new run's Q1 is the one on the dashboard");
  assert.equal(dashboard.questions.answered[0]!.answer?.delivery, undefined, "and it is not marked delivered");
});

// #53: the owner's review of a deliverable. The panel names the state and a
// short comment; the worker resolves the workspace, proves the deliverable is in
// its current run, and appends the event itself.
async function deliverableRun(t: test.TestContext) {
  const { root } = await gitDir(t);
  const as = (agentId: string, ...argv: string[]) => runCli(argv, { cwd: root, out: () => {}, agentId });
  await as("s1", "start", "Review run");
  assert.equal(await as("s1", "ticket", "add", "Panel work", "--estimate", "60", "--status", "working"), 0);
  assert.equal(await as("s1", "deliverable", "add", "Panel screenshot", "shots/panel.png", "--ticket", "T01"), 0);
  // What the panel saw: the deliverable's own add time, echoed back with a review
  // so a stale dashboard can't review a new run's reused id (F2, fix round 1).
  return { root, addedAt: await deliverableAddedAt(root, "D1") };
}

// When the log added a deliverable: the expectation a panel sends with a review.
async function deliverableAddedAt(root: string, id: string) {
  const text = await readFile(join(findStore(root).directory, "progress.jsonl"), "utf8");
  const events = text.trim().split("\n").map((line) => JSON.parse(line));
  return events.filter((event) => event.type === "deliverable.add" && event.id === id).at(-1).ts as string;
}

// The host calls a review must never make: a review is the owner's record, not a
// message, a start, or a completion.
function reviewHost(root: string, calls: string[] = []) {
  const track = (name: string, answer?: unknown) => (params: unknown) => {
    calls.push(`${name}:${JSON.stringify(params ?? {})}`);
    return answer;
  };
  return fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "agents.list": track("agents.list", { agents: [] }),
    "terminal.sendText": track("terminal.sendText", { accepted: true }),
    "terminal.focus": track("terminal.focus", { focused: true }),
    "editor.open": track("editor.open", { opened: true }),
    "workspace.readContext": () => ({ workspaceId: "w" }),
  });
}

// The log's review lines, oldest first.
async function reviewEvents(root: string) {
  const text = await readFile(join(findStore(root).directory, "progress.jsonl"), "utf8");
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((event) => event.type === "deliverable.review");
}

test("adapter.record-review records Ready to review becoming Reviewed, attributed to the panel, and durable", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const calls: string[] = [];
  const request = reviewHost(root, calls);
  const at = (await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: addedAt })) as {
    state: string;
    review: { state: string; at: string };
  };
  assert.equal(at.state, "recorded");
  assert.equal(at.review.state, "reviewed");
  const events = await reviewEvents(root);
  assert.equal(events.length, 1);
  assert.deepEqual(
    { type: events[0].type, id: events[0].id, state: events[0].state, comment: events[0].comment, by: events[0].by },
    { type: "deliverable.review", id: "D1", state: "reviewed", comment: undefined, by: undefined },
    "the user recorded it, not an agent session",
  );
  assert.equal(events[0].ts, at.review.at, "the reply names the time the line carries");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.deliverables[0]!.review?.state, "reviewed", "the selected run shows it");
  assert.deepEqual(calls, [], "recording a review messages no agent and opens nothing");
});

test("adapter.record-review keeps Changes requested with its short comment, and a later Reviewed replaces it", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "changes_requested", comment: "  Use the Orca mark  ", expectAddedAt: addedAt });
  let { dashboard } = await readProgress(findStore(root).directory);
  assert.deepEqual(dashboard.deliverables[0]!.review?.comment, "Use the Orca mark", "the comment is trimmed, not stored with padding");
  assert.equal(dashboard.deliverables[0]!.review?.state, "changes_requested");
  await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: addedAt });
  ({ dashboard } = await readProgress(findStore(root).directory));
  assert.deepEqual(dashboard.deliverables[0]!.review, { state: "reviewed", at: dashboard.deliverables[0]!.review!.at }, "Reviewed drops the older request");
  assert.equal((await reviewEvents(root)).length, 2, "both reviews stay in the log");
});

test("adapter.record-review refuses a deliverable that isn't in the run, an unknown state and a comment past its limit", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  for (const input of [
    { deliverableId: "D9", state: "reviewed" },
    { deliverableId: "D1", state: "approved" },
    { deliverableId: "D1", state: "changes_requested" },
    { deliverableId: "D1", state: "changes_requested", comment: "   " },
    { deliverableId: "D1", state: "changes_requested", comment: "x".repeat(MAX_REVIEW_COMMENT_CHARS + 1) },
    { deliverableId: "D1", state: "reviewed", comment: "x".repeat(MAX_REVIEW_COMMENT_CHARS + 1) },
    { state: "reviewed" },
    // F2, fix round 1: without the expectation the worker can't tell this run's
    // D1 from a newer run's.
    { deliverableId: "D1", state: "reviewed", expectAddedAt: "" },
  ]) {
    const result = (await request("adapter.record-review", { workspaceId: "w", expectAddedAt: addedAt, ...input })) as { state: string; message: string };
    assert.equal(result.state, "invalid", JSON.stringify(input));
    assert.ok(result.message.length > 0);
  }
  assert.deepEqual(await reviewEvents(root), [], "nothing invalid reaches the log");
});

test("adapter.record-review takes a comment at its limit and refuses a workspace Orca doesn't list", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  const comment = "y".repeat(MAX_REVIEW_COMMENT_CHARS);
  assert.equal(
    ((await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "changes_requested", comment, expectAddedAt: addedAt })) as { state: string }).state,
    "recorded",
  );
  assert.equal((await reviewEvents(root))[0].comment.length, MAX_REVIEW_COMMENT_CHARS);
  const elsewhere = (await request("adapter.record-review", { workspaceId: "nope", deliverableId: "D1", state: "reviewed", expectAddedAt: addedAt })) as { state: string; message: string };
  assert.equal(elsewhere.state, "invalid");
  assert.match(elsewhere.message, /isn't a workspace Orca knows/);
  assert.equal((await reviewEvents(root)).length, 1);
});

test("a review never completes a ticket or starts an agent", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const calls: string[] = [];
  const request = reviewHost(root, calls);
  await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "changes_requested", comment: "Rename the header", expectAddedAt: addedAt });
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.tickets[0]!.status, "working", "the ticket is the agent's to finish, not the review's");
  assert.equal(dashboard.run?.finished, undefined, "the run stays open");
  assert.deepEqual(calls, [], "no terminal was written to, no agent polled, no file opened");
});

test("a review only lands on a deliverable of the current run", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  await runCli(["start", "Another run", "--replace"], { cwd: root, out: () => {} });
  const result = (await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: addedAt })) as { state: string; message: string };
  assert.equal(result.state, "invalid", "an earlier run's deliverable is read-only history");
  assert.match(result.message, /D1 isn't in this run/);
  assert.deepEqual(await reviewEvents(root), []);
});

// F2 (fix round 1): ids restart with every run, so a panel still holding an old
// run's D1 must not review the new run's D1. The panel echoes back the add time
// it drew, and a different one is refused instead of silently landing.
test("a review carries the deliverable it drew: a new run's reused D1 refuses the stale press", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  await runCli(["start", "Another run", "--replace"], { cwd: root, out: () => {} });
  const as = (agentId: string, ...argv: string[]) => runCli(argv, { cwd: root, out: () => {}, agentId });
  assert.equal(await as("s2", "deliverable", "add", "Fresh screenshot", "shots/fresh.png"), 0);
  const fresh = await deliverableAddedAt(root, "D1");
  assert.notEqual(fresh, addedAt, "the reused id was added in the new run");

  const stale = (await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: addedAt })) as { state: string; message: string };
  assert.equal(stale.state, "invalid");
  assert.equal(stale.message, "This run has changed; reopen the deliverable.");
  assert.deepEqual(await reviewEvents(root), [], "the stale press records nothing");

  // The panel that drew the new run's D1 can review it.
  assert.equal(((await request("adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: fresh })) as { state: string }).state, "recorded");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.deliverables[0]!.review?.state, "reviewed");
});

// F6 (fix round 2): a review comment is printed into an agent's terminal by
// `show` and the recap, so the worker records it without anything a terminal
// would take as a key: C0, DEL and the C1 controls (8-bit escapes such as
// U+009B), with a line break becoming a space.
test("a review comment is recorded clean of control characters and line breaks", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  const dirty = "Fix \u001b[31mthe header\u001b[0m\u009b2J\r\nand the \tfooter";
  const reply = (await request("adapter.record-review", {
    workspaceId: "w",
    deliverableId: "D1",
    state: "changes_requested",
    comment: dirty,
    expectAddedAt: addedAt,
  })) as { state: string; review: { comment: string } };
  assert.equal(reply.state, "recorded");
  const clean = "Fix [31mthe header[0m2J and the footer";
  assert.equal(reply.review.comment, clean, "the reply names what was stored");
  const [recorded] = await reviewEvents(root);
  assert.equal(recorded.comment, clean);
  assert.doesNotMatch(recorded.comment, /[\u0000-\u001f\u007f-\u009f]/, "no control character reaches the log");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.deliverables[0]!.review?.comment, clean);
});

test("a changes request made only of control characters is refused as empty", async (t) => {
  const { root, addedAt } = await deliverableRun(t);
  const request = reviewHost(root);
  const result = (await request("adapter.record-review", {
    workspaceId: "w",
    deliverableId: "D1",
    state: "changes_requested",
    comment: " \u001b\r\n\u009b\t ",
    expectAddedAt: addedAt,
  })) as { state: string; message: string };
  assert.equal(result.state, "invalid");
  assert.match(result.message, /needs a short comment/);
  assert.deepEqual(await reviewEvents(root), []);
});

// #112 review (P1): a finished run's HTML report is read by its reference and
// run, not by the path it recorded, so a report repaired into the dashboard's
// attachments opens there — including when the live run reuses its id.
test("adapter.read-page reads an archived run's report by reference and run", async (t) => {
  const { root } = await gitDir(t);
  const scratch = await realpath(await tempFolder("fishbone-progress-scratch-"));
  t.after(() => import("node:fs/promises").then(({ rm }) => rm(scratch, { recursive: true, force: true })));
  const report = join(scratch, "report.html");
  await (await import("node:fs/promises")).writeFile(report, "<h1>Archived review</h1>");
  // Run one records a page from a scratchpad, then finishes; run two reuses D1.
  await runCli(["start", "Phase 1: review"], { cwd: root, out: () => {} });
  await appendFile(
    join(findStore(root).directory, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: new Date().toISOString(), type: "deliverable.add", id: "D1", title: "Review page", path: report, kind: "file" })}\n`,
  );
  await runCli(["finish", "Reviewed"], { cwd: root, out: () => {} });
  await runCli(["start", "Phase 2: release"], { cwd: root, out: () => {} });
  const { readRuns } = await import("../server/progress-file.ts");
  const runs = (await readRuns(findStore(root).directory)).runs;
  const earlier = runs.find((run) => run.title.startsWith("Phase 1"))!;
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
  });
  // Before the repair the recorded path is outside the workspace, and the page
  // reads only once the copy exists (the panel shows the row's own state).
  await runCli(["deliverable", "import", "D1", "--source", report, "--run", "2"], { cwd: root, out: () => {} });
  await (await import("node:fs/promises")).unlink(report);
  const archived = (await request("adapter.read-page", { ref: "D1", runId: earlier.id, workspaceId: "w" })) as { html?: string; name?: string; path?: string };
  assert.deepEqual(await request("adapter.read-page", { path: archived.path, workspaceId: "w" }), archived, "both target forms read the same verified copy");
  assert.equal(archived.html, "<h1>Archived review</h1>", "the repaired copy is what the archived row draws");
  // The name is the copy's own, which is the file the panel is reading.
  assert.match(archived.name ?? "", /^report-.*\.html$/, "the reply names the copy it read");
  // The live run's D1 is its own (there is none in run two): no borrowing.
  assert.deepEqual(await request("adapter.read-page", { ref: "D1", workspaceId: "w" }), { error: "missing" });
  // A stale pin is refused like every other read.
  assert.deepEqual(await request("adapter.read-page", { ref: "D1", runId: earlier.id, workspaceId: "other" }), { error: "outside" });
  // A reference the run doesn't have is missing, not an arbitrary path.
  assert.deepEqual(await request("adapter.read-page", { ref: "D9", runId: earlier.id, workspaceId: "w" }), { error: "missing" });
  // A ref-based page over the reply budget after JSON escaping still names the
  // copy the worker read, so the panel's Copy offers a file that exists
  // (#112 recheck). 600 KiB of quotes fits on disk and doubles in JSON.
  const bigCopy = join(findStore(root).directory, "attachments", "bigD1.html");
  await (await import("node:fs/promises")).writeFile(bigCopy, "<h1>Big</h1>" + '"'.repeat(600 * 1024));
  await appendFile(
    join(findStore(root).directory, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: new Date().toISOString(), type: "deliverable.add", id: "D2", title: "Big page", path: bigCopy, kind: "file" })}\n`,
  );
  const big = (await request("adapter.read-page", { ref: "D2", workspaceId: "w" })) as { error?: string; path?: string };
  assert.equal(big.error, "too_large_copy", "the reply budget refuses it");
  assert.equal(big.path, await realpath(bigCopy), "and names the file it read");
  assert.deepEqual(await request("adapter.read-page", { path: bigCopy, workspaceId: "w" }), big, "both target forms apply the same JSON budget");

  // Ids restart with every run: a row drawn for another telling of D1 is refused
  // instead of reading this one's page (#112 review).
  assert.deepEqual(
    await request("adapter.read-page", { ref: "D1", runId: earlier.id, addedAt: "2020-01-01T00:00:00.000Z", workspaceId: "w" }),
    { error: "stale" },
    "a deliverable added at another time is another run's D1",
  );
});
