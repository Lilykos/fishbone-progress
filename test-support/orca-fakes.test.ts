// #90: the test fakes behave like real Orca by default.
import assert from "node:assert/strict";
import test from "node:test";
import { clientHarness } from "./client-harness.mjs";
import { cssVariableTheme, fakeOrcaHost, hostCallError, type FakeAgent } from "./orca-fakes.ts";

const live: FakeAgent = {
  terminalId: "t1",
  title: "Worker",
  agent: "pi",
  state: "working",
  stateStartedAt: 0,
  sessionId: "pi-session-native",
};

test("the theme fixture is CSS variables, as the real panel's theme is", () => {
  for (const [key, value] of Object.entries(cssVariableTheme.colors)) {
    assert.match(value, /^var\(--(orca|fb)-/, `${key} is a CSS variable (Orca's, or a Fishbone status token)`);
    assert.doesNotMatch(value, /^#[0-9a-f]{3,8}$/i, `${key} is not a raw hex`);
  }
});

test("agents.list is scoped by workspaceId and publishes the native session id", async () => {
  const fake = fakeOrcaHost({
    workspaces: [
      { id: "w1", kind: "worktree", name: "main", path: "/repo/main" },
      { id: "w2", kind: "worktree", name: "worker", path: "/repo/worker" },
    ],
    agents: { w1: [live], w2: [{ ...live, terminalId: "t2", sessionId: "other-native" }] },
    focused: "w1",
  });
  await fake.request(async () => {
    const first = (await fake.host.call("agents.list", { workspaceId: "w1" })) as { agents: FakeAgent[] };
    assert.deepEqual(first.agents.map((agent) => agent.sessionId), ["pi-session-native"], "only that workspace's agents");
    const focused = (await fake.host.call("agents.list")) as { agents: FakeAgent[] };
    assert.equal(focused.agents[0]!.sessionId, "pi-session-native", "no workspaceId reads the focused workspace");
    await assert.rejects(fake.host.call("agents.list", { workspaceId: "missing" }), /No workspace has missing/);
  });
  assert.deepEqual(fake.calls, ["agents.list", "agents.list", "agents.list"]);
});

test("agent.listSessions is scoped by workspaceId, as Orca's history is (#262)", async () => {
  const fake = fakeOrcaHost({
    workspaces: [
      { id: "w1", kind: "worktree", name: "main", path: "/repo/main" },
      { id: "w2", kind: "worktree", name: "worker", path: "/repo/worker" },
    ],
    sessions: [
      { sessionId: "in-w1", title: "Main chat", workspaceId: "w1" },
      { sessionId: "in-w2", title: "Worker chat", workspaceId: "w2" },
    ],
  });
  await fake.request(async () => {
    const scoped = (await fake.host.call("agent.listSessions", { workspaceId: "w2", limit: 200 })) as { sessions: { sessionId: string }[] };
    assert.deepEqual(scoped.sessions.map((row) => row.sessionId), ["in-w2"], "only the workspace the call names");
    const everything = (await fake.host.call("agent.listSessions")) as { sessions: { sessionId: string }[] };
    assert.deepEqual(everything.sessions.map((row) => row.sessionId), ["in-w1", "in-w2"], "without a workspace, the whole history");
    // Orca refuses a workspace it doesn't list, rather than answering no sessions (#262 review).
    await assert.rejects(fake.host.call("agent.listSessions", { workspaceId: "gone" }), (error: { code?: string }) => error.code === "action_failed");
  });
});

test("a worker-initiated host call is refused outside a panel request", async () => {
  const fake = fakeOrcaHost({ workspaces: [{ id: "w1", kind: "worktree", name: "main", path: "/repo/main" }] });
  await assert.rejects(fake.host.call("workspace.list"), (error: unknown) => {
    assert.equal((error as { code?: string }).code, "not_permitted");
    return true;
  });
  const list = await fake.request(() => fake.host.call("workspace.list"));
  assert.ok(Array.isArray((list as { workspaces: unknown[] }).workspaces), "the panel's own request succeeds");
});

test("an opt-in hang never settles, and only for the named method (#300)", async () => {
  const fake = fakeOrcaHost({
    workspaces: [{ id: "w1", kind: "worktree", name: "main", path: "/repo/main" }],
    focused: "w1",
    hang: ["workspace.list"],
  });
  await fake.request(async () => {
    const raced = await Promise.race([
      fake.host.call("workspace.list").then(() => "settled"),
      new Promise((resolve) => setTimeout(() => resolve("pending"), 50)),
    ]);
    assert.equal(raced, "pending", "a hanging host call does not answer");
    const context = (await fake.host.call("workspace.readContext")) as { workspaceId: string };
    assert.equal(context.workspaceId, "w1", "other methods still answer");
  });
  assert.deepEqual(fake.calls, ["workspace.list", "workspace.readContext"]);
});

test("a scripted answer wins over the built-ins, and an unmodeled method needs one (#304)", async () => {
  const seen: [string, unknown][] = [];
  const fake = fakeOrcaHost({
    workspaces: [{ id: "w1", kind: "worktree", name: "main", path: "/repo/main" }],
    focused: "w1",
    allowWorkerCalls: true,
    onCall: (method, params) => seen.push([method, params]),
    answers: {
      "statusBar.update": () => ({ updated: true }),
      // A modeled method, scripted: the focused read refuses, as a timer's does (#97).
      "workspace.readContext": () => {
        throw hostCallError("not_permitted", "refused for this test");
      },
    },
    has: ["statusBar.update"],
  });
  assert.deepEqual(await fake.host.call("statusBar.update", { id: "x" }), { updated: true }, "the scripted answer is the answer");
  await assert.rejects(fake.host.call("workspace.readContext"), /refused for this test/);
  // An unscripted, unmodeled method is refused loudly, never a silent undefined.
  await assert.rejects(fake.host.call("terminal.sendText"), (error: { code?: string }) => error.code === "unknown_method");
  assert.deepEqual(seen, [["statusBar.update", { id: "x" }], ["workspace.readContext", undefined], ["terminal.sendText", undefined]], "every attempt is observed, refused ones included");
  assert.equal(fake.host.has?.("statusBar.update"), true, "host.has names the offered method");
  assert.equal(fake.host.has?.("terminal.sendText"), false, "and no other");
});

test("a host without `has` offers none, as an older Orca does (#304)", async () => {
  const fake = fakeOrcaHost({ workspaces: [] });
  assert.equal("has" in fake.host, false);
});

test("the client harness filters a directory snapshot as a real directory does", async () => {
  const h = clientHarness(process.cwd());
  const pending = h.agents.list({ filter: { workspaceId: "w1", includeArchived: false } });
  h.agents.bootstrap([
    { agent: { id: "a", workspaceId: "w1" } },
    { agent: { id: "b", workspaceId: "w2" } },
    { agent: { id: "c", workspaceId: "w1", archivedAt: 1 } },
  ]);
  const page = await pending;
  assert.deepEqual(page.entries.map((entry: { agent: { id: string } }) => entry.agent.id), ["a"]);
});
