import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
// The bundle Orca runs (npm test builds it first): upstream imports without extensions, as Paseo bundles it.
import activate, { deactivate } from "../dist/worker.mjs";

test("the worker starts upstream's server and answers every upstream RPC", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-home-"));
  t.after(() => (process.env.HOME = previous));
  const handled: string[] = [];
  const commands: string[] = [];
  activate({
    commands: { register: (id: string) => (commands.push(id), { dispose() {} }) },
    panels: { handle: (name: string) => (handled.push(name), { dispose() {} }) },
    host: { call: async () => ({ workspaces: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  await deactivate();
  assert.deepEqual(commands, ["progress.open"], "Open Progress in the command palette");
  assert.deepEqual(handled.sort(), [
    "adapter.agent",
    "adapter.answer-target",
    "adapter.deliver-answer",
    "adapter.open-agent",
    "adapter.open-file",
    "adapter.open-workspace",
    "adapter.read-page",
    "adapter.record-answer",
    "adapter.workspace",
    "adapter.workspaces",
    "progress.attention",
    "progress.deliverable.open",
    "progress.deliverable.piece",
    "progress.deliverable.preview",
    "progress.folders.list",
    "progress.get",
    "progress.history.set",
    "progress.host.can-open",
    "progress.launcher.install",
    "progress.launcher.status",
    "progress.needs-you",
    "progress.panel.opened",
    "progress.skill.install",
    "progress.skill.read",
    "progress.skill.status",
    "progress.tools.status",
    "progress.whats-new.dismiss",
    "progress.whats-new.get",
  ]);
});

// The hook Orca runs before it starts an agent CLI, as the worker registers it.
async function launchHook(workspaces: { id: string; path: string; hostId: string | null }[] | Error) {
  let hook: ((event: unknown, next: (event?: unknown) => unknown) => unknown) | undefined;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    host: { call: async () => (workspaces instanceof Error ? Promise.reject(workspaces) : { workspaces }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    hooks: { on: (name: string, handler: typeof hook) => (name === "agent.launch.before" && (hook = handler), { dispose() {} }) },
    log: () => {},
  } as never);
  await deactivate();
  assert.ok(hook, "the worker hooks agent launches");
  return (event: Record<string, unknown>) => hook!(event, (next) => ({ kind: "continue", event: next ?? event }));
}

const launch = { agent: "claude", workspaceKind: "worktree", command: "claude", env: { KEEP: "1" } };

test("an agent Orca starts in a workspace learns that workspace, so a subagent's checkout records there", async () => {
  const fire = await launchHook([{ id: "w1", path: "/repo/main", hostId: "local" }]);
  assert.deepEqual(await fire({ ...launch, workspaceId: "w1" }), {
    kind: "continue",
    event: { ...launch, workspaceId: "w1", env: { KEEP: "1", ORCA_PROGRESS_AGENT_CWD: "/repo/main" } },
  });
});

test("an agent outside a known local workspace starts unchanged", async () => {
  const fire = await launchHook([{ id: "r1", path: "/srv/repo", hostId: "ssh:box" }]);
  for (const workspaceId of [null, "r1", "missing"]) {
    const result = (await fire({ ...launch, workspaceId })) as { event?: { env: unknown } } | undefined;
    assert.ok(result === undefined || JSON.stringify(result.event?.env) === JSON.stringify(launch.env), `workspace ${workspaceId}`);
  }
});

test("the worker puts the focused workspace's progress in Orca's status bar", async (t) => {
  const { mkdtemp, mkdir, realpath } = await import("node:fs/promises");
  const { runCli } = await import("../server/cli.ts");
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-status-"));
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await mkdtemp(join(tmpdir(), "orca-progress-status-wt-")));
  await mkdir(join(root, ".git"));
  await runCli(["start", "Status"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | x", "--option", "B=Two | y", "--recommend", "A"], { cwd: root, out: () => {} });
  const calls: [string, unknown][] = [];
  const stored = new Map<string, unknown>();
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    host: {
      call: async (method: string, params: unknown) => {
        calls.push([method, params]);
        if (method === "workspace.readContext") return { workspaceId: "w" };
        if (method === "workspace.list") return { workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] };
        return {};
      },
    },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async (key: string) => stored.get(key) ?? null, set: async (key: string, value: unknown) => void stored.set(key, value) },
    log: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await deactivate();
  assert.deepEqual(calls.filter(([method]) => method === "statusBar.update").at(-1), [
    "statusBar.update",
    { id: "progress", visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Progress needs you" },
  ]);
});

// #49: the worker's own look supplies the Needs you view; a click opens a
// workspace, and the worker never opens one on its own.
async function workerHandlers(t: { after: (fn: () => unknown) => void }, workspaces: unknown[]) {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const calls: [string, unknown][] = [];
  activate({
    panels: {
      handle: (name: string, handler: (input: unknown) => unknown) => {
        handlers.set(name, handler);
        return { dispose() {} };
      },
    },
    host: {
      call: async (method: string, params?: unknown) => {
        calls.push([method, params]);
        if (method === "workspace.list") return { workspaces };
        if (method === "workspace.readContext") return { workspaceId: "w1" };
        return null;
      },
    },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    log: () => {},
  } as never);
  t.after(() => deactivate());
  return { handlers, calls };
}

test("the Needs you view reads the worker's last look, not a second scan", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-needs-"));
  t.after(() => (process.env.HOME = previous));
  const { handlers } = await workerHandlers(t, []);
  const answer = handlers.get("progress.needs-you");
  assert.ok(answer, "the panel's Needs you view has a request to make");
  const before = (await answer({})) as { at: string | null };
  assert.equal(before.at, null, "before the first look the queue is unknown, not empty");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const after = (await answer({})) as { at: string | null; count: number };
  assert.ok(after.at, "after a look the report says when it was made");
  assert.equal(after.count, 0);
});

test("a click opens a known local workspace; the worker opens nothing else", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-open-"));
  t.after(() => (process.env.HOME = previous));
  const { handlers, calls } = await workerHandlers(t, [
    { id: "w1", kind: "worktree", name: "w1", path: "/tmp/w1", branch: "main", hostId: "local" },
    { id: "remote", kind: "worktree", name: "remote", path: "/tmp/remote", branch: "main", hostId: "ssh:box" },
  ]);
  const open = handlers.get("adapter.open-workspace");
  assert.ok(open, "the panel's click has a request to make");
  assert.deepEqual(await open({ workspaceId: "w1" }), { opened: true });
  assert.deepEqual(calls.filter(([method]) => method === "workspace.open"), [["workspace.open", { workspaceId: "w1" }]]);
  for (const workspaceId of ["remote", "missing", 7]) {
    assert.deepEqual(await open({ workspaceId }), { opened: false }, `nothing opens for ${String(workspaceId)}`);
  }
  assert.equal(calls.filter(([method]) => method === "workspace.open").length, 1, "only the person's click opened a workspace");
});

test("if Orca can't list workspaces, an agent still starts, unchanged", async () => {
  const fire = await launchHook(new Error("workspace.list failed"));
  assert.deepEqual(await fire({ ...launch, workspaceId: "w1" }), { kind: "continue", event: { ...launch, workspaceId: "w1" } });
});

// #14: after deactivate resolves, nothing the worker registered is left and
// no tick still in flight calls Orca or writes storage.
test("deactivate disposes what the worker registered and waits for a look in flight", async (t) => {
  const { mkdtemp } = await import("node:fs/promises");
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-stop-"));
  t.after(() => (process.env.HOME = previous));
  const disposed: string[] = [];
  const disposable = (name: string) => ({ dispose: () => void disposed.push(name) });
  let release!: () => void;
  const listing = new Promise<void>((resolve) => (release = resolve));
  let stopped = false;
  const late: string[] = [];
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    host: {
      call: async (method: string) => {
        if (stopped) late.push(method);
        if (method === "workspace.list") await listing;
        return method === "workspace.list" ? { workspaces: [] } : {};
      },
    },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => void (stopped && late.push("storage.set")) },
    events: { on: () => disposable("workspace.changed") },
    hooks: { on: () => disposable("agent.launch.before") },
    commands: { register: () => disposable("progress.open") },
    log: () => {},
  } as never);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const stopping = deactivate();
  release();
  await stopping;
  stopped = true;
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(disposed.toSorted(), ["agent.launch.before", "progress.open", "workspace.changed"]);
  assert.deepEqual(late, [], "nothing after deactivate resolved");
});
