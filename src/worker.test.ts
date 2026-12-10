import assert from "node:assert/strict";
import { join } from "node:path";
import test, { mock } from "node:test";
import { tempFolder } from "../test-support/cleanup.ts";
import { throwawayFileHome, throwawayHome } from "../test-support/home.ts";
// The bundle Orca runs (npm test builds it first): upstream imports without extensions, as Paseo bundles it.
import activate, { deactivate } from "../dist/worker.mjs";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";

// One throwaway HOME for the whole file: a test that restores the real one in t.after
// could otherwise let a late write by the worker land in ~/.local/state (#187 review).
await throwawayFileHome("fishbone-progress-worker-home-");

test("the worker starts upstream's server and answers every upstream RPC", async (t) => {
  await throwawayHome(t, "fishbone-progress-home-");
  const handled: string[] = [];
  const commands: string[] = [];
  activate({
    commands: { register: (id: string) => (commands.push(id), { dispose() {} }) },
    panels: { handle: (name: string) => (handled.push(name), { dispose() {} }) },
    // The realistic host (#304): nothing here is called beyond a list answering
    // empty; allowWorkerCalls because activation's own look runs outside a
    // panel request in this test (the refusal path is needsPanel's, below).
    host: fakeOrcaHost({ workspaces: [], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  await deactivate();
  assert.deepEqual(commands, ["fishbone-progress.open"], "Progress: Open panel in the command palette");
  assert.deepEqual(handled.sort(), [
    "adapter.agent",
    "adapter.answer-target",
    "adapter.deliver-answer",
    "adapter.open-agent",
    "adapter.open-file",
    "adapter.open-workspace",
    "adapter.read-page",
    "adapter.record-answer",
    "adapter.record-review",
    "adapter.workspace",
    "adapter.workspace-by-path",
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
    "progress.run.get",
    "progress.runs",
    "progress.setup.remove",
    "progress.skill.install",
    "progress.skill.read",
    "progress.skill.status",
    "progress.tools.status",
    "progress.whats-new.dismiss",
    "progress.whats-new.get",
  ]);
});

// Orca names one worktree two ways (#162): `workspace.list` calls it
// `identity:wt2:…`, and a launch event names it `<repoId>::<path>`, as Orca's
// CLI does. The fake uses the form each one has, so an event id that only
// matches itself (as the old fake's single id did) fails here.
const listedId = (path: string) => `identity:wt2:local:${path}`;
const eventId = (path: string) => `repo-1::${path}`;

// The hook Orca runs before it starts an agent CLI, as the worker registers it.
async function launchHook(workspaces: { path: string; hostId: string | null }[] | Error) {
  let hook: ((event: unknown, next: (event?: unknown) => unknown) => unknown) | undefined;
  const host =
    workspaces instanceof Error
      ? // Deliberate failure injection (#304): workspace.list itself fails, as
        // a refused host call does; scripted on the realistic fake.
        fakeOrcaHost({ workspaces: [], allowWorkerCalls: true, answers: { "workspace.list": () => Promise.reject(workspaces) } }).host
      : // Orca refuses the worker's own host calls; a hook is not a panel request.
        fakeOrcaHost({
          workspaces: workspaces.map((row) => ({ id: listedId(row.path), kind: "worktree" as const, name: row.path, path: row.path, hostId: row.hostId })),
          allowWorkerCalls: true,
        }).host;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    hooks: { on: (name: string, handler: typeof hook) => (name === "agent.launch.before" && (hook = handler), { dispose() {} }) },
    log: () => {},
  } as never);
  await deactivate();
  assert.ok(hook, "the worker hooks agent launches");
  return (event: Record<string, unknown>) => hook!(event, (next) => ({ kind: "continue", event: next ?? event }));
}

const launch = { agent: "claude", workspaceKind: "worktree", command: "claude", env: { KEEP: "1" } };

test("an agent Orca starts in a workspace learns that workspace, so a subagent's checkout records there (#162)", async () => {
  const fire = await launchHook([{ path: "/repo/main", hostId: "local" }]);
  assert.deepEqual(await fire({ ...launch, workspaceId: eventId("/repo/main") }), {
    kind: "continue",
    event: { ...launch, workspaceId: eventId("/repo/main"), env: { KEEP: "1", PROGRESS_AGENT_CWD: "/repo/main" } },
  });
});

test("the launch hook sends no ORCA_ name (#162)", async () => {
  // Orca logged `change ignored: Invalid key in record` for the one key the hook
  // added, an ORCA_-prefixed name for the agent's folder. The ORCA_ prefix is the likely cause, not a
  // proven one: Orca's types state no rule, and the new name is unchecked in Orca.
  const fire = await launchHook([{ path: "/repo/main", hostId: "local" }]);
  const started = (await fire({ ...launch, workspaceId: eventId("/repo/main") })) as { event: { env: Record<string, string> } };
  const added = Object.keys(started.event.env).filter((key) => !(key in launch.env));
  assert.deepEqual(added, ["PROGRESS_AGENT_CWD"]);
  assert.ok(!added.some((key) => key.startsWith("ORCA_")), "the hook avoids the ORCA_ prefix Orca appears to refuse");
});

test("the launch hook does not choose a dashboard for the worker (#90 fix round 1)", async () => {
  const fire = await launchHook([{ path: "/repo/child", hostId: "local" }]);
  const started = (await fire({ ...launch, workspaceId: eventId("/repo/child") })) as { event: { env: Record<string, string> } };
  assert.equal(started.event.env.FISHBONE_PROGRESS_DASHBOARD, undefined, "the flag in the worker's brief chooses the dashboard, not the hook");
  assert.equal(started.event.env.PROGRESS_AGENT_CWD, "/repo/child");
});

test("a dashboard already in the launch env is left as Orca gave it, not overwritten", async () => {
  const fire = await launchHook([{ path: "/repo/child", hostId: "local" }]);
  const started = (await fire({
    ...launch,
    workspaceId: eventId("/repo/child"),
    env: { ...launch.env, FISHBONE_PROGRESS_DASHBOARD: "/repo/planner" },
  })) as { event: { env: Record<string, string> } };
  assert.equal(started.event.env.FISHBONE_PROGRESS_DASHBOARD, "/repo/planner", "an inherited value is reported, not replaced or chosen by us");
  assert.equal(started.event.env.PROGRESS_AGENT_CWD, "/repo/child");
});

test("an agent outside a known local workspace starts unchanged", async () => {
  const fire = await launchHook([{ path: "/srv/repo", hostId: "ssh:box" }]);
  for (const workspaceId of [null, eventId("/srv/repo"), eventId("/not/listed"), "missing"]) {
    const result = (await fire({ ...launch, workspaceId })) as { event?: { env: unknown } } | undefined;
    assert.ok(result === undefined || JSON.stringify(result.event?.env) === JSON.stringify(launch.env), `workspace ${workspaceId}`);
  }
});

test("the worker puts the focused workspace's progress in Orca's status bar", async (t) => {
  const { mkdir, realpath } = await import("node:fs/promises");
  const { runCli } = await import("../server/cli.ts");
  await throwawayHome(t, "fishbone-progress-status-");
  const root = await realpath(await tempFolder("fishbone-progress-status-wt-"));
  await mkdir(join(root, ".git"));
  await runCli(["start", "Status"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | x", "--option", "B=Two | y", "--recommend", "A"], { cwd: root, out: () => {} });
  const calls: [string, unknown][] = [];
  const stored = new Map<string, unknown>();
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304), observed through onCall. allowWorkerCalls is
    // deliberate here: the test watches the timer look's own status update,
    // which a refusing host would deny (that refusal path is needsPanel's).
    host: fakeOrcaHost({
      workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }],
      focused: "w",
      allowWorkerCalls: true,
      onCall: (method, params) => void calls.push([method, params]),
      answers: { "statusBar.update": () => ({}) },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async (key: string) => stored.get(key) ?? null, set: async (key: string, value: unknown) => void stored.set(key, value) },
    log: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await deactivate();
  assert.deepEqual(calls.filter(([method]) => method === "statusBar.update").at(-1), [
    "statusBar.update",
    { id: "fishbone-progress", visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "fishbone Progress needs you" },
  ]);
});

// #49 fix round 1: #97 shows real Orca refuses host calls the worker makes on a
// timer. The panel's request must build the report itself, so the view works
// even when the timer's look is refused. The fake's request scope is that
// gate (#304): timer calls are refused until `request` below serves the
// panel's handler inside fake.request, and `serving` only classifies each
// observed call as refused or served for the assertions.
type NeedsPanelStatus = "ok" | "refused" | "pending";
type NeedsPanelOptions = { focused?: "ok" | "refused"; status?: NeedsPanelStatus | (() => NeedsPanelStatus); hangList?: boolean; hangFocused?: boolean };
async function needsPanel(t: { after: (fn: () => unknown) => void }, root: string, list: Record<string, unknown>, options: NeedsPanelOptions = {}) {
  const focused = options.focused ?? "ok";
  const status = options.status ?? "ok";
  const statusOf = () => (typeof status === "function" ? status() : status);
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>();
  const refused: string[] = [];
  const served: string[] = [];
  const calls: [string, unknown][] = [];
  const logs: string[] = [];
  // Requests in flight: only calls made while one is running succeed.
  let serving = 0;
  const fake = fakeOrcaHost({
    workspaces: [{ id: "w1", kind: "worktree", name: "w1", path: root, branch: "main", hostId: "local" }],
    focused: "w1",
    truncated: list.truncated === true,
    hang: [...(options.hangList ? ["workspace.list"] : []), ...(options.hangFocused ? ["workspace.readContext"] : [])],
    onCall: (method, params) => {
      calls.push([method, params]);
      (serving > 0 ? served : refused).push(method);
    },
    answers: {
      // A refused focused read, scripted: the look must leave the status bar alone.
      ...(focused === "refused" ? { "workspace.readContext": () => { throw new Error("plugin is not enabled with current consent"); } } : {}),
      "statusBar.update": () => {
        const current = statusOf();
        if (current === "pending") return new Promise(() => {});
        if (current === "refused") throw new Error("plugin is not enabled with current consent");
        return {};
      },
      "notifications.show": () => ({}),
    },
  });
  const started = activate({
    panels: {
      handle: (name: string, handler: (input: unknown) => Promise<unknown>) => {
        handlers.set(name, handler);
        return { dispose() {} };
      },
    },
    host: fake.host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: { on: () => ({ dispose() {} }) },
    log: (message: string) => logs.push(message),
  } as never);
  void started;
  t.after(() => deactivate());
  // The timer's first look runs before anyone opens the panel, and is refused.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const answer = handlers.get("progress.needs-you");
  assert.ok(answer, "the panel's Needs you view has a request to make");
  const request = async () => {
    serving += 1;
    try {
      return (await fake.request(() => answer({}))) as { at: string | null; count: number; truncated?: boolean; workspaces: { workspaceId: string; items: { kind: string }[] }[] };
    } finally {
      serving -= 1;
    }
  };
  return { request, refused, served, calls, logs };
}

test("the panel's request builds the Needs you report when the timer's calls are refused", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | one", "--option", "B=Two | two", "--recommend", "A"], { cwd: root, out: () => {} });
  const { request, refused, served } = await needsPanel(t, root, { truncated: false });
  assert.ok(refused.length > 0, "the timer's host calls are refused");
  const report = await request();
  assert.ok(report.at, "the request built the report itself");
  assert.equal(report.count, 1, "the workspace's open question is in the report");
  assert.deepEqual(report.workspaces.map((workspace) => workspace.workspaceId), ["w1"]);
  assert.ok(served.includes("workspace.list"), "the request's own host call succeeded");
  // Several panels open at once share one look, and a poll a moment later
  // reuses it for a couple of seconds.
  const [first, second] = await Promise.all([request(), request()]);
  assert.deepEqual(first, report);
  assert.deepEqual(second, report);
  assert.equal(served.filter((method) => method === "workspace.list").length, 1, "concurrent panels shared one look");
  const again = await request();
  assert.equal(served.filter((method) => method === "workspace.list").length, 1, "the cached look was reused");
  assert.deepEqual(again, report);
});

test("a truncated workspace list says some workspaces weren't checked", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-cut-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-cut-wt-"));
  await mkdir(join(root, ".git"));
  const { request } = await needsPanel(t, root, { truncated: true });
  const report = await request();
  assert.equal(report.truncated, true, "the report says the list was cut");
  assert.equal(report.at !== null, true, "the request still answered");
});

test("if Orca can't list workspaces, an agent still starts, unchanged", async () => {
  const fire = await launchHook(new Error("workspace.list failed"));
  assert.deepEqual(await fire({ ...launch, workspaceId: "w1" }), { kind: "continue", event: { ...launch, workspaceId: "w1" } });
});

// #14: after deactivate resolves, nothing the worker registered is left and
// no tick still in flight calls Orca or writes storage.
test("deactivate disposes what the worker registered and waits for a look in flight", async (t) => {
  await throwawayHome(t, "fishbone-progress-stop-");
  const disposed: string[] = [];
  const disposable = (name: string) => ({ dispose: () => void disposed.push(name) });
  let release!: () => void;
  const listing = new Promise<void>((resolve) => (release = resolve));
  let stopped = false;
  const late: string[] = [];
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304): the list waits on the test's release, and
    // every call attempt is observed so a late one is seen. allowWorkerCalls
    // because the in-flight look runs outside a panel request in this test.
    host: fakeOrcaHost({
      workspaces: [],
      allowWorkerCalls: true,
      onCall: (method) => void (stopped && late.push(method)),
      answers: {
        "workspace.list": async () => {
          await listing;
          return { workspaces: [] };
        },
        "statusBar.update": () => ({}),
        "notifications.show": () => ({}),
      },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => void (stopped && late.push("storage.set")) },
    events: { on: () => disposable("workspace.changed") },
    hooks: { on: () => disposable("agent.launch.before") },
    commands: { register: () => disposable("fishbone-progress.open") },
    log: () => {},
  } as never);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const stopping = deactivate();
  release();
  await stopping;
  stopped = true;
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(disposed.toSorted(), ["agent.launch.before", "fishbone-progress.open", "workspace.changed"]);
  assert.deepEqual(late, [], "nothing after deactivate resolved");
});

// #97: real Orca refuses a dev plugin's timer host calls with
// "plugin is not enabled with current consent". The worker names the refused
// call once, rather than writing only the host's message on every poll.
test("the worker logs a refused timer host call once per call and reason", async (t) => {
  const logs: string[] = [];
  let changed: (() => void) | undefined;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304) with the focused read scripted refused, as
    // Orca refuses a timer's call (#97); allowWorkerCalls so the refusal
    // under test is this scripted one, not the fake's request gate.
    host: fakeOrcaHost({
      workspaces: [],
      allowWorkerCalls: true,
      answers: {
        "workspace.readContext": () => { throw new Error("plugin is not enabled with current consent"); },
        "statusBar.update": () => ({}),
        "notifications.show": () => ({}),
      },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: { on: (_event: string, handler: () => void) => ((changed = handler), { dispose() {} }) },
    log: (message: string) => logs.push(message),
  } as never);
  t.after(() => deactivate());
  await new Promise((resolve) => setTimeout(resolve, 300));
  changed?.();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(logs.filter((line) => line.startsWith("attention: workspace.readContext refused")), [
    "attention: workspace.readContext refused: plugin is not enabled with current consent",
  ]);
});


// #97 round 2: the panel's request is served while Orca accepts the worker's
// host calls, so the same look keeps the Progress status bar current there.
test("the panel's request keeps the status bar current, throttled to one update", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-status-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-status-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs status"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | one", "--option", "B=Two | two", "--recommend", "A"], { cwd: root, out: () => {} });
  const { request, calls } = await needsPanel(t, root, { truncated: false });
  await request();
  assert.deepEqual(calls.filter(([method]) => method === "statusBar.update"), [
    ["statusBar.update", { id: "fishbone-progress", visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "fishbone Progress needs you" }],
  ]);
  await request();
  assert.equal(calls.filter(([method]) => method === "statusBar.update").length, 1, "the cached request does not update the status bar again");
});

// #97 round 2: a host that refuses the timer's calls must not be retried on
// every workspace.changed event (the 3-second poll is backed off for ten
// minutes); the panel's request is the current status-bar path.
test("a refused timer look backs off instead of retrying every poll", async (t) => {
  const calls: string[] = [];
  let changed: (() => void) | undefined;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304) with the focused read scripted refused, as
    // Orca refuses a timer's call (#97); allowWorkerCalls so the refusal
    // under test is this scripted one, not the fake's request gate.
    host: fakeOrcaHost({
      workspaces: [],
      allowWorkerCalls: true,
      onCall: (method) => void calls.push(method),
      answers: {
        "workspace.readContext": () => { throw new Error("plugin is not enabled with current consent"); },
        "statusBar.update": () => ({}),
        "notifications.show": () => ({}),
      },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: { on: (_event: string, handler: () => void) => ((changed = handler), { dispose() {} }) },
    log: () => {},
  } as never);
  t.after(() => deactivate());
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(calls.filter((method) => method === "workspace.readContext").length, 1, "the first look tried");
  changed?.();
  changed?.();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(calls.filter((method) => method === "workspace.readContext").length, 1, "the refused look backs off");
});


// #97 round 3: a refused focused read must leave the last status bar text
// alone; the panel's report still comes back.
test("a refused focused read keeps the last status bar text", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-focus-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-focus-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs focus"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | one", "--option", "B=Two | two", "--recommend", "A"], { cwd: root, out: () => {} });
  const { request, calls, served } = await needsPanel(t, root, { truncated: false }, { focused: "refused" });
  const report = await request();
  assert.equal(report.count, 1, "the report still answered");
  assert.ok(served.includes("workspace.list"), "the rest of the look still ran");
  assert.equal(calls.filter(([method]) => method === "statusBar.update").length, 0, "the status bar is left alone");
});

// #97 round 3: the panel's reply must not wait for the status bar host call.
test("the panel's reply does not wait for the status bar update", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-pending-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-pending-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs pending"], { cwd: root, out: () => {} });
  const { request, calls } = await needsPanel(t, root, { truncated: false }, { status: "pending" });
  const report = await request();
  assert.equal(report.count, 0, "the report came back without the pending status call");
  assert.ok(calls.some(([method]) => method === "statusBar.update"), "the status update was started");
});

// #97 round 3: a refused statusBar.update is contained and named once.
test("a refused statusBar.update is contained and logged once", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-status-refused-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-status-refused-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs status refused"], { cwd: root, out: () => {} });
  const { request, calls, logs } = await needsPanel(t, root, { truncated: false }, { status: "refused" });
  const report = await request();
  assert.equal(report.count, 0, "the panel's reply is unaffected");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(logs.filter((line) => line.startsWith("attention: statusBar.update refused")), [
    "attention: statusBar.update refused: plugin is not enabled with current consent",
  ]);
  assert.equal(calls.filter(([method]) => method === "statusBar.update").length, 1);
  await request();
  assert.equal(calls.filter(([method]) => method === "statusBar.update").length, 1, "the cached request does not try again");
  assert.equal(logs.filter((line) => line.startsWith("attention: statusBar.update refused")).length, 1);
});

// #97 round 3: the real 3-second throttle, not the two-second report cache.
test("the status bar update is throttled to three seconds", async (t) => {
  mock.timers.enable({ apis: ["Date"] });
  mock.timers.setTime(1_000_000);
  t.after(() => mock.timers.reset());
  await throwawayHome(t, "fishbone-progress-needs-throttle-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-throttle-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs throttle"], { cwd: root, out: () => {} });
  const { request, calls } = await needsPanel(t, root, { truncated: false });
  const updates = () => calls.filter(([method]) => method === "statusBar.update").length;
  await request();
  assert.equal(updates(), 1, "the first look updates");
  mock.timers.setTime(1_002_100);
  await request();
  assert.equal(updates(), 1, "a new look 2.1 s later is inside the 3 s throttle");
  mock.timers.setTime(1_004_200);
  await request();
  assert.equal(updates(), 2, "the next update is after three seconds");
});

// #97 round 3: after a refused look the timer backs off, then a successful
// call clears the backoff and it resumes at the normal poll cadence.
test("the timer resumes after a successful call following a refusal", async (t) => {
  mock.timers.enable({ apis: ["Date"] });
  mock.timers.setTime(1_000_000);
  t.after(() => mock.timers.reset());
  let focusCalls = 0;
  let changed: (() => void) | undefined;
  const calls: string[] = [];
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304): the focused read refuses once, then answers,
    // scripted on the fake; allowWorkerCalls so that scripted refusal is the
    // one under test (the request gate is needsPanel's).
    host: fakeOrcaHost({
      workspaces: [{ id: "w1", kind: "worktree", name: "w1", path: "/repo/main" }],
      focused: "w1",
      allowWorkerCalls: true,
      onCall: (method) => void calls.push(method),
      answers: {
        "workspace.readContext": () => {
          focusCalls += 1;
          if (focusCalls === 1) throw new Error("plugin is not enabled with current consent");
          return { workspaceId: "w1" };
        },
        "statusBar.update": () => ({}),
        "notifications.show": () => ({}),
      },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: { on: (_event: string, handler: () => void) => ((changed = handler), { dispose() {} }) },
    log: () => {},
  } as never);
  t.after(() => deactivate());
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(focusCalls, 1, "the first look tried");
  assert.equal(calls.filter((method) => method === "statusBar.update").length, 0);
  changed?.();
  assert.equal(focusCalls, 1, "the refusal backs off");
  mock.timers.setTime(1_600_001);
  changed?.();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(focusCalls, 2, "the backoff expired and the look succeeded");
  assert.equal(calls.filter((method) => method === "statusBar.update").length, 1, "the successful look updated the status bar");
  changed?.();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(focusCalls, 3, "a successful look clears the backoff");
  assert.equal(calls.filter((method) => method === "statusBar.update").length, 2);
});


// #97 round 4: a refusal is logged once; a success clears the dedupe so a
// later refusal logs again.
test("a refused status update logs once until a success clears it", async (t) => {
  mock.timers.enable({ apis: ["Date"] });
  mock.timers.setTime(1_000_000);
  t.after(() => mock.timers.reset());
  await throwawayHome(t, "fishbone-progress-needs-refused-once-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-refused-once-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs refused once"], { cwd: root, out: () => {} });
  let mode: "ok" | "refused" = "refused";
  const { request, calls, logs } = await needsPanel(t, root, { truncated: false }, { status: () => mode });
  const statusLogs = () => logs.filter((line) => line.startsWith("attention: statusBar.update refused")).length;
  const statusCalls = () => calls.filter(([method]) => method === "statusBar.update").length;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  await request();
  await settle();
  assert.equal(statusLogs(), 1, "the first refusal logs");
  assert.equal(statusCalls(), 1);
  mock.timers.setTime(1_003_100);
  await request();
  await settle();
  assert.equal(statusLogs(), 1, "the second refusal is not logged again");
  assert.equal(statusCalls(), 2);
  mock.timers.setTime(1_006_200);
  await request();
  await settle();
  assert.equal(statusLogs(), 1, "the third refusal is not logged again");
  assert.equal(statusCalls(), 3);

  mode = "ok";
  mock.timers.setTime(1_009_300);
  await request();
  await settle();
  assert.equal(statusLogs(), 1, "the success logs nothing");
  assert.equal(statusCalls(), 4);
  mode = "refused";
  mock.timers.setTime(1_012_400);
  await request();
  await settle();
  assert.equal(statusLogs(), 2, "a refusal after a success logs again");
  assert.equal(statusCalls(), 5);
});

// #300: a host call Orca never answers must not wedge the panel's Needs you
// request: it settles degraded within the host timeout, and once the short
// report cache expires the next request retries instead of sharing the hung
// promise.
test("a workspace.list that never answers settles the Needs you request degraded, then retries (#300)", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-hang-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-hang-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs hang"], { cwd: root, out: () => {} });
  const { request, served } = await needsPanel(t, root, {}, { hangList: true });
  const lists = () => served.filter((method) => method === "workspace.list").length;
  const report = await request();
  assert.equal(report.truncated, true, "the hung list degrades to a cut list, not a hang");
  assert.equal(report.count, 0);
  assert.equal(lists(), 1, "the first look asked once");
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  const again = await request();
  assert.equal(again.truncated, true, "the retry settles degraded too");
  assert.equal(lists(), 2, "the retry asked again, not the hung promise");
});

// #300: a focused-workspace read that never answers settles like a refusal:
// the report still comes back from the list, and the last status bar text is
// left alone.
test("a workspace.readContext that never answers still answers the Needs you request (#300)", async (t) => {
  await throwawayHome(t, "fishbone-progress-needs-hang-focus-");
  const { mkdir, realpath } = await import("node:fs/promises");
  const root = await realpath(await tempFolder("fishbone-progress-needs-hang-focus-wt-"));
  await mkdir(join(root, ".git"));
  const { runCli } = await import("../server/cli.ts");
  await runCli(["start", "Needs hang focus"], { cwd: root, out: () => {} });
  await runCli(["question", "ask", "Pick", "Which one?", "--option", "A=One | one", "--option", "B=Two | two", "--recommend", "A"], { cwd: root, out: () => {} });
  const { request, calls, served } = await needsPanel(t, root, { truncated: false }, { hangFocused: true });
  const report = await request();
  assert.equal(report.count, 1, "the report still answered");
  assert.ok(served.includes("workspace.list"), "the rest of the look still ran");
  assert.equal(calls.filter(([method]) => method === "statusBar.update").length, 0, "the status bar is left alone");
});

// #300: a hanging attention poll must release its guard so the next poll can
// run, and deactivate must settle instead of awaiting the hung look for good.
test("a hanging attention poll releases its guard and deactivate settles (#300)", async (t) => {
  await throwawayHome(t, "fishbone-progress-poll-hang-");
  const calls: string[] = [];
  let changed: (() => void) | undefined;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304): the list hangs (the fake's hang, #300) and
    // the focused read answers from its workspace list.
    host: fakeOrcaHost({
      workspaces: [{ id: "w1", kind: "worktree", name: "w1", path: "/repo/main" }],
      focused: "w1",
      allowWorkerCalls: true,
      hang: ["workspace.list"],
      onCall: (method) => void calls.push(method),
      answers: { "statusBar.update": () => ({}), "notifications.show": () => ({}) },
    }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: {
      on: (_event: string, handler: () => void) => ((changed = handler), { dispose() {} }),
    },
    log: () => {},
  } as never);
  t.after(() => deactivate());
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  assert.equal(calls.filter((method) => method === "workspace.list").length, 1, "the first poll asked and settled degraded");
  changed?.();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(calls.filter((method) => method === "workspace.list").length, 2, "the guard released, so the next poll asked again");
});

// #300: activating again without deactivate must not leak the first
// activation's interval, hooks and look guard.
test("activating again disposes the first activation's registrations (#300)", async (t) => {
  await throwawayHome(t, "fishbone-progress-reactivate-");
  const disposed: string[] = [];
  const disposable = (name: string) => ({ dispose: () => void disposed.push(name) });
  const orca = {
    panels: { handle: () => ({ dispose() {} }) },
    // The realistic host (#304): nothing here is called beyond a list answering
    // empty; allowWorkerCalls because activation's own look runs outside a
    // panel request in this test (the refusal path is needsPanel's, below).
    host: fakeOrcaHost({ workspaces: [], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    storage: { get: async () => null, set: async () => {} },
    events: { on: () => disposable("workspace.changed") },
    hooks: { on: () => disposable("agent.launch.before") },
    commands: { register: () => disposable("fishbone-progress.open") },
    log: () => {},
  } as never;
  activate(orca);
  activate(orca);
  assert.deepEqual(disposed.toSorted(), ["agent.launch.before", "fishbone-progress.open", "workspace.changed"], "the first activation was disposed on re-activate");
  await deactivate();
  assert.equal(disposed.length, 6, "each activation's registrations disposed exactly once");
});
