import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath } from "node:fs/promises";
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
import { stateRoot } from "../server/store.ts";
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

function fakeHost(calls: Record<string, (params: any) => unknown>) {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const orca = {
    panels: { handle: (name: string, handler: (input: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string, params: unknown) => calls[method]?.(params) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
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

test("adapter.agent finds a live agent by its session id, else its title in Orca's history, else nothing", async () => {
  const request = fakeHost({
    "agents.list": () => ({ agents: [{ terminalId: "t1", title: "Live one", agent: "claude", state: "blocked", stateStartedAt: 0, sessionId: "s-live" }] }),
    "agent.listSessions": () => ({ sessions: [{ sessionId: "s-old", title: "Old one", running: false }], truncated: false }),
  });
  assert.deepEqual(await request("adapter.agent", { workspaceId: "w", agentId: "s-live" }), {
    title: "Live one",
    requiresAttention: true,
    attentionReason: "permission",
    status: "running",
    terminalId: "t1",
  });
  assert.deepEqual(await request("adapter.agent", { workspaceId: "w", agentId: "s-old" }), {
    title: "Old one",
    requiresAttention: false,
    attentionReason: null,
    status: "idle",
    terminalId: null,
  });
  assert.equal(await request("adapter.agent", { workspaceId: "w", agentId: "nobody" }), null);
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

test("adapter.answer-target is the live terminal of the agent that asked, else nothing", async (t) => {
  const root = await askedRun(t);
  let agents = [
    { terminalId: "t2", title: "Other", state: "working", stateStartedAt: 0, sessionId: "s2" },
    { terminalId: "t1", title: "Asker", state: "waiting", stateStartedAt: 0, sessionId: "s1" },
  ];
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "agents.list": () => ({ agents }),
  });
  assert.deepEqual(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), { terminalId: "t1", title: "Asker" });
  agents = agents.filter((agent) => agent.sessionId !== "s1");
  assert.equal(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q1" }), null, "the asker is gone: no other agent gets its answer");
  assert.equal(await request("adapter.answer-target", { workspaceId: "w", questionId: "Q9" }), null);
});

test("adapter.send-answer builds the reply from the log, as Copy would, and types it into the asker's terminal", async (t) => {
  const root = await askedRun(t, "Ship\u001b[2J it");
  const sent: unknown[] = [];
  const request = fakeHost({
    "workspace.list": () => ({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: root, branch: "main", hostId: "local" }] }),
    "agents.list": () => ({ agents: [{ terminalId: "t1", title: "Asker", state: "waiting", stateStartedAt: 0, sessionId: "s1" }] }),
    "terminal.sendText": (params) => (sent.push(params), { accepted: true }),
  });
  assert.deepEqual(await request("adapter.send-answer", { workspaceId: "w", questionId: "Q1", letter: "C" }), { sent: false }, "not one of its options");
  assert.deepEqual(await request("adapter.send-answer", { workspaceId: "w", questionId: "Q1", letter: "B", text: "rm -rf ~" }), { sent: true });
  assert.deepEqual(sent, [{ terminalId: "t1", text: "Q1 (Ship[2J it): B", enter: true }], "the panel's text is ignored; control characters are dropped");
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
