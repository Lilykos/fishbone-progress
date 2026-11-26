import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";
import { createServerContext, type OrcaServerApi } from "@getpaseo/plugin/server";
import { getDashboard } from "../shared/rpc.ts";
import { handleGetDashboard } from "../server/dashboard.ts";
import { runCli } from "../server/cli.ts";
import { questionSettings } from "../shared/settings.ts";
import { findStore, stateRoot } from "../server/store.ts";
import { readProgress } from "../server/progress-file.ts";
import { orcaReply } from "../test-support/orca-transport.ts";

type Row = { id: string; kind: "worktree" | "folder"; path: string; hostId: string | null };

// A stand-in for the slice of Orca's worker API the adapter calls.
function fakeOrca(workspaces: Row[], settings: Record<string, unknown> = {}) {
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const listeners: ((change: { key: string }) => void)[] = [];
  const orca: OrcaServerApi = {
    panels: { handle: (name, handler) => (handlers.set(name, handler), { dispose: () => handlers.delete(name) }) },
    host: { call: async (method: string) => (method === "workspace.list" ? { workspaces, truncated: false } : undefined) },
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
  const home = await mkdtemp(join(tmpdir(), "orca-progress-home-"));
  const root = await realpath(await mkdtemp(join(tmpdir(), "orca-progress-wt-")));
  await mkdir(join(root, ".git"));
  const previous = process.env.HOME;
  process.env.HOME = home;
  t.after(() => (process.env.HOME = previous));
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

function fakeHost(calls: Record<string, (params: any) => unknown>, logs: string[] = []) {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const orca = {
    panels: { handle: (name: string, handler: (input: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string, params: unknown) => calls[method]?.(params) },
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

// #96: `agents.list` publishes each agent's own resumable session id (Claude's
// CLAUDE_CODE_SESSION_ID, Pi's session file), never the Orca session id a ticket
// records, so a claim's native id is what these fakes key on.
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
  sessions?: unknown[];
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
      "agents.list": (params: { workspaceId?: string } | undefined) => {
        const id = params?.workspaceId;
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
      "agent.listSessions": () => (calls.push("agent.listSessions"), { sessions: options.sessions ?? [], truncated: false }),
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

test("among agents of the claimed kind, working before done, then the newest (#96)", async () => {
  const older = { ...liveOwner, title: "Done earlier", state: "done" as const, stateStartedAt: 9_000, sessionId: "pi-old" };
  const waiting = { ...liveOwner, title: "Waiting", state: "blocked" as const, stateStartedAt: 1_000, sessionId: "pi-waiting" };
  const workingNew = { ...liveOwner, title: "Working now", state: "working" as const, stateStartedAt: 5_000, sessionId: "pi-new" };
  const { request } = scopedOrca({
    workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")],
    // A claude agent in the same workspace is never the Pi owner's row.
    agents: { "w-ticket": [older, waiting, workingNew, { ...liveOwner, agent: "claude", title: "Claude", sessionId: "claude-here" }] },
  });
  assert.equal(((await request("adapter.agent", piClaim)) as { title: string }).title, "Working now", "a working agent wins over a blocked one and a done one");
  // Two working agents of the kind: the one that started working most recently.
  const second = { ...liveOwner, title: "Started later", state: "working" as const, stateStartedAt: 7_000, sessionId: "pi-later" };
  const moved = scopedOrca({ workspaces: [fakeWorkspace("w-ticket", "ticket-tabs")], agents: { "w-ticket": [workingNew, second] } });
  assert.equal(((await moved.request("adapter.agent", piClaim)) as { title: string }).title, "Started later", "the most recent stateStartedAt breaks the tie");
});

test("a claim recorded before this fix names no workspace or kind, so its owner stays unknown (#96)", async (t) => {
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
  assert.deepEqual(calls, ["workspace.list", "agents.list:w-main", "agents.list:w-ticket", "agents.list:w-third", "agent.listSessions"]);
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
    { "workspace.list": 1, "agents.list:w-main": 1, "agents.list:w-a": 1, "agents.list:w-b": 1, "agent.listSessions": 1 },
    "four rows asking at once share one scan",
  );
});

test("remote workspaces are not searched, and an owner that is nowhere live stays unknown (#89)", async () => {
  const { request, calls } = scopedOrca({
    workspaces: [fakeWorkspace("w-main", "main-checkout"), fakeWorkspace("w-remote", "remote", { hostId: "ssh:box" })],
    agents: { "w-remote": [liveOwner] },
  });
  assert.equal(await request("adapter.agent", piClaim), null);
  assert.deepEqual(calls, ["workspace.list", "agents.list:w-main", "agent.listSessions"], "another host's workspace is not this computer's business");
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

test("adapter.workspaces lists this computer's workspaces for the pills, leaving out remote ones", async () => {
  const request = fakeHost({
    "workspace.list": () => ({
      workspaces: [
        { id: "a", kind: "worktree", name: "a", path: "/a", branch: "a", hostId: "local", status: { state: "working" } },
        { id: "b", kind: "folder", name: "b", path: "/b", branch: null, hostId: null },
        { id: "c", kind: "worktree", name: "c", path: "/srv/c", branch: "c", hostId: "ssh:box" },
      ],
    }),
  });
  const rows = (await request("adapter.workspaces", {})) as { id: string; status: string }[];
  assert.deepEqual(rows.map((row) => [row.id, row.status]), [["a", "running"], ["b", "done"]]);
});

test("adapter.open-agent shows the terminal of the live agent with that session id", async () => {
  const focused: unknown[] = [];
  const request = fakeHost({
    "agents.list": () => ({ agents: [{ terminalId: "t7", title: "x", state: "working", stateStartedAt: 0, sessionId: "s-7" }] }),
    "terminal.focus": (params) => (focused.push(params), { focused: true }),
  });
  assert.deepEqual(await request("adapter.open-agent", { agentId: "s-7" }), { opened: true });
  assert.deepEqual(await request("adapter.open-agent", { agentId: "gone" }), { opened: false });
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

// A workspace whose run has Q1, asked by agent session s1, with options A and B.
async function askedRun(t: test.TestContext, title = "Ship it") {
  const { root } = await gitDir(t);
  const as = (agentId: string, ...argv: string[]) => runCli(argv, { cwd: root, out: () => {}, agentId });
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

function answerHost(root: string, live: () => unknown[], sent: unknown[] = [], send?: (params: unknown) => unknown) {
  return fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "agents.list": () => ({ agents: live() }),
    "terminal.sendText": (params) => (sent.push(params), send ? send(params) : { accepted: true }),
  });
}

const asker = { terminalId: "t1", title: "Asker", state: "waiting", stateStartedAt: 0, sessionId: "s1" };

test("adapter.answer-target says why there is no terminal, and never picks another agent's", async (t) => {
  const root = await askedRun(t);
  let live: unknown[] = [asker, { terminalId: "t2", title: "Other", state: "working", stateStartedAt: 0, sessionId: "s2" }];
  const request = answerHost(root, () => live);
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { available: true, terminalId: "t1", title: "Asker" });
  live = [];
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
  assert.equal(dashboard.questions.answered[0].answer?.choice, "B");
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
  assert.equal(dashboard.questions.answered[0].answer?.delivery?.state, "accepted");
  assert.equal(dashboard.questions.answered[0].answer?.acknowledgedAt, undefined, "Orca taking the text is not the agent acting on it");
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
  assert.equal(dashboard.questions.answered[0].answer?.delivery, undefined);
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
    { state: dashboard.questions.answered[0].answer?.delivery?.state, reason: dashboard.questions.answered[0].answer?.delivery?.reason },
    { state: "failed", reason: "the terminal is gone" },
  );
  broken = false;
  assert.deepEqual(await request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }), { state: "accepted" });
  ({ dashboard } = await readProgress(findStore(root).directory));
  assert.equal(dashboard.questions.answered[0].answer?.delivery?.state, "accepted");
  assert.equal(sent.length, 2, "the retry typed it once, the failure typed nothing");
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

test("adapter.read-page reads an HTML deliverable of the focused workspace for the preview, and nothing outside it", async (t) => {
  const { root } = await gitDir(t);
  const { writeFile: write } = await import("node:fs/promises");
  await write(join(root, "report.html"), "<h1>Report</h1>");
  const request = fakeHost({
    "workspace.readContext": () => ({ workspaceId: "w" }),
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
  });
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "report.html") }), { html: "<h1>Report</h1>", name: "report.html" });
  assert.deepEqual(await request("adapter.read-page", { path: "/etc/hosts" }), { error: "outside" });
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "gone.html") }), { error: "outside" }, "a path that isn't there is refused as outside");
  // Under 900 KB on disk, but quotes double in JSON: past what Orca sends back.
  await write(join(root, "big.html"), '"'.repeat(600 * 1024));
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "big.html") }), { error: "too_large" });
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
  // JSON reply is 921,831 bytes, past the 900 KiB budget.
  await write(join(root, "mixed.html"), "€".repeat(306_600) + '"'.repeat(1_000));
  assert.deepEqual(orcaReply(await request("adapter.read-page", { path: join(root, "mixed.html") })), { error: "too_large" });
  // The exact edge: the complete reply is 900 KiB, so it fits; one more byte
  // doesn't. The raw file is under the old stat guard in both cases.
  const overhead = Buffer.byteLength(JSON.stringify({ html: "", name: "edge.html" }), "utf8");
  const exact = 900 * 1024 - overhead;
  await write(join(root, "edge.html"), "a".repeat(exact));
  const edge = orcaReply(await request("adapter.read-page", { path: join(root, "edge.html") })) as { html?: string; name?: string; error?: string };
  assert.equal(edge.error, undefined, "exactly 900 KiB is accepted");
  assert.equal(edge.name, "edge.html");
  assert.equal(edge.html?.length, exact);
  assert.equal(Buffer.byteLength(JSON.stringify(edge), "utf8"), 900 * 1024, "the accepted reply is the budget exactly");
  await write(join(root, "edge.html"), "a".repeat(exact + 1));
  assert.deepEqual(orcaReply(await request("adapter.read-page", { path: join(root, "edge.html") })), { error: "too_large" }, "one byte over is refused");
});

// #46: a request that outlived a focus switch is refused, so it can neither
// read nor open a page in the workspace that replaced the one it named.
test("adapter.read-page and adapter.open-file refuse a workspace whose focus moved on", async (t) => {
  const { root } = await gitDir(t);
  const { mkdtemp: makeTemp, realpath: resolveReal, writeFile: write } = await import("node:fs/promises");
  const other = await resolveReal(await makeTemp(join(tmpdir(), "orca-progress-other-")));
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
  assert.deepEqual(await request("adapter.read-page", { workspaceId: "w1", path: join(root, "one.html") }), { html: "<p>one</p>", name: "one.html" });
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
  assert.deepEqual(await request("adapter.read-page", { path: join(root, "page.HTM") }), { html: "<p>ok</p>", name: "page.HTM" });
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
    "editor.open": (params: { path: string }) => {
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
  const request = answerHost(root, () => [asker], sent, async () => {
    await typed;
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  const delivery = request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" });
  await new Promise((resolve) => setTimeout(resolve, 30));
  // The user changes their mind before the text lands.
  const replaced = (await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B", replace: true })) as { state: string };
  assert.equal(replaced.state, "recorded");
  release();
  assert.deepEqual(await delivery, { state: "accepted" }, "the answer it typed was the one the user had recorded");
  const { dashboard } = await readProgress(findStore(root).directory);
  assert.equal(dashboard.questions.answered[0].answer?.choice, "B");
  assert.equal(dashboard.questions.answered[0].answer?.delivery, undefined, "the answer it replaced is not marked delivered");
});

test("a later run that asks Q1 again while the text is in flight records no delivery against it", async (t) => {
  const root = await askedRun(t);
  const sent: unknown[] = [];
  let release!: () => void;
  const typed = new Promise<void>((resolve) => (release = resolve));
  const request = answerHost(root, () => [asker], sent, async () => {
    await typed;
    return { accepted: true };
  });
  await request("adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" });
  const delivery = request("adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" });
  await new Promise((resolve) => setTimeout(resolve, 30));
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
  assert.equal(dashboard.questions.answered[0].answer?.at, later(2), "the new run's Q1 is the one on the dashboard");
  assert.equal(dashboard.questions.answered[0].answer?.delivery, undefined, "and it is not marked delivered");
});
