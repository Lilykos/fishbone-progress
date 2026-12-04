import assert from "node:assert/strict";
import test from "node:test";
import { createAttentionWatcher, look, needsReport, statusItem, type AttentionWorkspace, type StatusItem, type WorkspaceAttention } from "./attention.ts";

const report = (over: Partial<WorkspaceAttention> = {}): WorkspaceAttention => ({
  configured: true,
  run: "ticketsLeft",
  stuck: 0,
  questions: [],
  ...over,
});

test("the status item counts the focused workspace's questions and stuck work in upstream's words", () => {
  assert.deepEqual(statusItem(report({ questions: [{ id: "Q1", question: "a" }, { id: "Q2", question: "b" }], stuck: 1 })), {
    visible: true,
    text: "Progress · 2 questions · 1 stuck",
    tone: "danger",
    tooltip: "Fishbone Progress needs you",
  });
  assert.deepEqual(statusItem(report({ questions: [{ id: "Q1", question: "a" }] })), { visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Fishbone Progress needs you" });
  // Fishbone (guide §10): an open run with nothing waiting has nothing to say, so the item hides.
  assert.deepEqual(statusItem(report()), { visible: false });
  assert.equal(statusItem(report({ run: "closed" })).visible, false, "a finished run with nothing waiting hides it");
  assert.equal(statusItem(null).visible, false, "no workspace, or no progress file");
});

function harness(reports: Map<string, WorkspaceAttention>, settings: Record<string, unknown> = {}, storage: Record<string, unknown> = {}) {
  const notified: unknown[] = [];
  const status: unknown[] = [];
  const stored = new Map<string, unknown>(Object.entries(storage));
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [...reports.keys()].map((id) => ({ id, name: `ws ${id}`, directory: `/${id}` })),
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
    notify: async (notification) => void notified.push(notification),
    status: async (item) => void status.push(item),
    setting: async (key) => settings[key],
    storage: { get: async (key) => stored.get(key) ?? null, set: async (key, value) => void stored.set(key, value) },
  });
  return { watcher, notified, status };
}

// #49 fix round 1: the same look the panel's request runs. A cut workspace list
// is passed on as unknown, so the view never looks complete.
test("the look reads local workspaces and reports a cut list as unknown", async () => {
  const reports = new Map([["api", report({ questions: [{ id: "q1", question: "Ship it?" }] })]]);
  const result = await look({
    workspaces: async () => ({ workspaces: [API, SSH], truncated: true }),
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
  });
  assert.equal(result.focused, null, "a look without a focused workspace still reports");
  assert.equal(result.report.count, 1);
  assert.equal(result.report.remote, 1, "a remote workspace is counted, not read");
  assert.equal(result.report.truncated, true, "a cut list is unknown, not complete");
});

test("the look leaves a complete list complete", async () => {
  const result = await look({ workspaces: async () => ({ workspaces: [API] }), read: async () => null });
  assert.equal(result.report.truncated, undefined, "nothing was cut, so nothing is unknown");
});

// A cut list leaves the badge saying some workspaces weren't checked rather
// than looking resolved.
test("a cut workspace list keeps the badge from looking resolved", async () => {
  const status: StatusItem[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => null,
    workspaces: async () => ({ workspaces: [], truncated: true }),
    read: async () => null,
    notify: async () => {},
    status: async (item) => void status.push(item),
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
  });
  await watcher.tick();
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · Some workspaces weren't checked", tone: "danger", tooltip: "Fishbone Progress needs you" });
});

// A watcher over named rows, for the cross-workspace badge (#49).
function needsHarness(rows: AttentionWorkspace[], reports: Map<string, WorkspaceAttention>, focus = "api") {
  const state = { focused: focus };
  const status: unknown[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => state.focused,
    workspaces: async () => rows,
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
    notify: async () => {},
    status: async (item) => void status.push(item),
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
  });
  return { watcher, status, state };
}

test("a new question anywhere raises one notification; ones open before the first look don't", async () => {
  const reports = new Map([["w1", report({ questions: [{ id: "Q1", question: "Old one?" }] })], ["w2", report()]]);
  const { watcher, notified } = harness(reports);
  await watcher.tick();
  assert.deepEqual(notified, [], "the first look only takes stock");
  reports.set("w2", report({ questions: [{ id: "Q1", question: "Ship it?" }] }));
  await watcher.tick();
  await watcher.tick();
  assert.deepEqual(notified, [{ title: "Question for you in ws w2", body: "Q1: Ship it?" }]);
});

// #150 review: a question is one telling. Ids restart with each run, so the
// second run's Q1 must notify even though the first run's Q1 was seen.
test("a new run's Q1 notifies even though the old run's Q1 was seen", async () => {
  const reports = new Map([["w1", report({ questions: [{ id: "Q1", question: "Old one?", askedAt: "2026-11-27T10:00:00Z" }] })]]);
  const { watcher, notified } = harness(reports);
  await watcher.tick();
  assert.deepEqual(notified, [], "the first look only takes stock");
  // Answered, then a new run asks its own Q1 between two looks.
  reports.set("w1", report({ questions: [{ id: "Q1", question: "New one?", askedAt: "2026-11-27T11:00:00Z" }] }));
  await watcher.tick();
  assert.deepEqual(notified, [{ title: "Question for you in ws w1", body: "Q1: New one?" }]);
});

// A log written before the key carried the timestamp still means "seen", so the
// upgrade does not re-notify every question that was already read.
test("a question stored under the old key is still seen", async () => {
  const reports = new Map([["w1", report({ questions: [{ id: "Q1", question: "Ship it?", askedAt: "2026-11-27T10:00:00Z" }] })]]);
  const { watcher, notified } = harness(reports, {}, { "attention.seenQuestions": ["w1 Q1"] });
  await watcher.tick();
  assert.deepEqual(notified, []);
});

test("the notifications setting turns them off", async () => {
  const reports = new Map([["w1", report()]]);
  const { watcher, notified } = harness(reports, { "notifications.questions": false });
  await watcher.tick();
  reports.set("w1", report({ questions: [{ id: "Q1", question: "Ship it?" }] }));
  await watcher.tick();
  assert.deepEqual(notified, []);
});

test("the status item follows the focused workspace on every look", async () => {
  const reports = new Map([["w1", report({ questions: [{ id: "Q1", question: "a" }] })]]);
  const { watcher, status } = harness(reports);
  await watcher.tick();
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Fishbone Progress needs you" });
});

// #10: a read that fails once doesn't forget that workspace's questions.
test("a question doesn't notify again after one failed read of its workspace", async () => {
  const reports = new Map([["w1", report()]]);
  let failing = false;
  const notified: unknown[] = [];
  const stored = new Map<string, unknown>();
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [{ id: "w1", name: "ws w1", directory: "/w1" }],
    read: async (directory) => {
      if (failing) throw new Error("EBUSY");
      return reports.get(directory.slice(1)) ?? null;
    },
    notify: async (notification) => void notified.push(notification),
    status: async () => {},
    setting: async () => undefined,
    storage: { get: async (key) => stored.get(key) ?? null, set: async (key, value) => void stored.set(key, value) },
  });
  await watcher.tick();
  reports.set("w1", report({ questions: [{ id: "Q1", question: "Ship it?" }] }));
  await watcher.tick();
  failing = true;
  await watcher.tick();
  failing = false;
  await watcher.tick();
  assert.deepEqual(notified, [{ title: "Question for you in ws w1", body: "Q1: Ship it?" }], "one notification, not two");
});

// #83: the plugin is English only. A stored zh-CN preference no longer reaches
// the status bar or the notifications, and the setting is not read at all.
test("a stored zh-CN language setting no longer localizes the status bar or notifications", async () => {
  const reports = new Map([["w1", report({ stuck: 1 })]]);
  const settings: string[] = [];
  const notified: unknown[] = [];
  const status: unknown[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [{ id: "w1", name: "ws w1", directory: "/w1" }],
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
    notify: async (notification) => void notified.push(notification),
    status: async (item) => void status.push(item),
    setting: async (key) => {
      settings.push(key);
      return key === "display.language" ? "zh-CN" : undefined;
    },
    storage: { get: async () => null, set: async () => {} },
  });
  await watcher.tick();
  reports.set("w1", report({ stuck: 1, questions: [{ id: "Q1", question: "发布吗？" }] }));
  await watcher.tick();
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 question · 1 stuck", tone: "danger", tooltip: "Fishbone Progress needs you" });
  assert.deepEqual(notified, [{ title: "Question for you in ws w1", body: "Q1: 发布吗？" }]);
  assert.deepEqual(settings.filter((key) => key === "display.language"), [], "the language setting is never read");
});

// #49: one report over every local workspace, so the panel can show what waits
// elsewhere. A workspace with no Progress file is left out; a remote one is
// counted as unsupported; a read that failed is unknown, never resolved.
const API: AttentionWorkspace = { id: "api", name: "api", directory: "/api", branch: "main", state: "working" };
const WEB: AttentionWorkspace = { id: "web", name: "web", directory: "/web", branch: "feat/web", state: "permission", lastActivityAt: Date.parse("2026-11-26T11:00:00.000Z") };
const DONE: AttentionWorkspace = { id: "done", name: "done", directory: "/done", branch: "main", state: "done" };
const BARE: AttentionWorkspace = { id: "bare", name: "bare", directory: "/bare", branch: null };
const SSH: AttentionWorkspace = { id: "ssh", name: "ssh", directory: "/ssh", remote: true };

test("the needs report aggregates questions, blockers and permission waits by local workspace", () => {
  const readings = [
    {
      workspace: API,
      attention: report({
        questions: [
          { id: "Q1", question: "Ship the rename?", askedAt: "2026-11-26T10:00:00.000Z" },
          { id: "Q2", question: "Keep the old path?", askedAt: "2026-11-26T10:05:00.000Z" },
        ],
        blockers: [{ id: "blocked:T2", title: "Ticket 02: Deploy", since: "2026-11-26T09:00:00.000Z" }],
        stuck: 1,
      }),
    },
    { workspace: WEB, attention: report({ questions: [], blockers: [], stuck: 0 }) },
    { workspace: DONE, attention: report({ questions: [], blockers: [], stuck: 0 }) },
    { workspace: BARE, attention: null },
    { workspace: SSH, attention: null },
    { workspace: { ...DONE, id: "broken", name: "broken", directory: "/broken" }, attention: null, failed: true },
  ];
  assert.deepEqual(needsReport(readings, "2026-11-26T12:00:00.000Z"), {
    at: "2026-11-26T12:00:00.000Z",
    count: 4,
    remote: 1,
    workspaces: [
      {
        workspaceId: "api",
        name: "api",
        branch: "main",
        state: "ok",
        work: "continuing",
        items: [
          { kind: "question", id: "Q1", title: "Ship the rename?", since: "2026-11-26T10:00:00.000Z" },
          { kind: "question", id: "Q2", title: "Keep the old path?", since: "2026-11-26T10:05:00.000Z" },
          { kind: "blocker", id: "blocked:T2", title: "Ticket 02: Deploy", since: "2026-11-26T09:00:00.000Z" },
        ],
      },
      {
        workspaceId: "web",
        name: "web",
        branch: "feat/web",
        state: "ok",
        work: "stopped",
        items: [{ kind: "permission", id: "permission", title: null, since: "2026-11-26T11:00:00.000Z" }],
      },
      { workspaceId: "done", name: "done", branch: "main", state: "ok", work: "stopped", items: [] },
      { workspaceId: "broken", name: "broken", branch: "main", state: "error", items: [] },
    ],
  });
});

// A report with no look behind it is unknown, not an empty queue.
test("a report before the first look says unknown, not resolved", () => {
  assert.deepEqual(needsReport([], "2026-11-26T12:00:00.000Z"), { at: "2026-11-26T12:00:00.000Z", count: 0, remote: 0, workspaces: [] });
});

// The badge outside the panel counts what waits elsewhere, in upstream's words.
test("the badge follows the focused workspace and counts what waits elsewhere", async () => {
  const reports = new Map([
    ["api", report({ questions: [{ id: "Q1", question: "Ship it?", askedAt: "2026-11-26T10:00:00.000Z" }] })],
    ["web", report({ questions: [], blockers: [], stuck: 0 })],
  ]);
  const { watcher, status, state } = needsHarness([API, WEB], reports);
  await watcher.tick();
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 question · 1 elsewhere", tone: "warning", tooltip: "Fishbone Progress needs you" });
  state.focused = "web";
  await watcher.tick();
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 waiting for permission · 1 elsewhere", tone: "warning", tooltip: "Fishbone Progress needs you" });
  assert.equal(watcher.report()?.count, 2, "the report does not depend on which workspace is focused");
});

// A workspace that leaves the list takes its items with it, and the badge follows.
test("a workspace that leaves the list stops counting", async () => {
  const reports = new Map([
    ["api", report({ questions: [{ id: "Q1", question: "Ship it?" }] })],
    ["web", report({ questions: [{ id: "Q2", question: "Also?" }] })],
  ]);
  // A row without a permission wait, so the count is only the two questions.
  const rows = [API, { ...WEB, state: "working" as const }];
  const { watcher, status } = needsHarness(rows, reports);
  await watcher.tick();
  assert.equal(watcher.report()?.count, 2);
  rows.pop();
  await watcher.tick();
  assert.equal(watcher.report()?.count, 1);
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Fishbone Progress needs you" });
});

// An answered question leaves the queue and the badge clears.
test("a resolved question leaves the report and the badge", async () => {
  const reports = new Map([["api", report({ questions: [{ id: "Q1", question: "Ship it?" }] })]]);
  const { watcher, status } = needsHarness([API], reports);
  await watcher.tick();
  assert.equal(watcher.report()?.count, 1);
  reports.set("api", report({ questions: [], run: "closed" }));
  await watcher.tick();
  assert.equal(watcher.report()?.count, 0);
  assert.deepEqual(status.at(-1), { visible: false });
});

// A workspace Orca runs elsewhere cannot be read from this computer: it is
// counted so the view can say it is unsupported, and its questions never notify.
test("a remote workspace is counted, not read, and never notifies", async () => {
  const reports = new Map([["api", report({ questions: [{ id: "Q1", question: "Ship it?" }] })]]);
  const read: string[] = [];
  const notified: unknown[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => "api",
    workspaces: async () => [API, SSH],
    read: async (directory) => {
      read.push(directory);
      return reports.get(directory.slice(1)) ?? null;
    },
    notify: async (notification) => void notified.push(notification),
    status: async () => {},
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
  });
  await watcher.tick();
  assert.deepEqual(read, ["/api"], "a remote workspace is not read here");
  assert.equal(watcher.report()?.remote, 1);
  assert.equal(watcher.report()?.count, 1);
  assert.deepEqual(watcher.report()?.workspaces.map((workspace) => workspace.workspaceId), ["api"], "remote workspaces are not drawn as read");
  assert.deepEqual(notified, [], "nothing is notified from a workspace it cannot read");
});

// A read that fails once is unknown, not resolved, and the next look recovers.
test("a transient read error shows as unknown and recovers on the next look", async () => {
  const reports = new Map([["api", report({ questions: [{ id: "Q1", question: "Ship it?" }] })]]);
  let failing = false;
  const status: unknown[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => "api",
    workspaces: async () => [API],
    read: async (directory) => {
      if (failing) throw new Error("EBUSY");
      return reports.get(directory.slice(1)) ?? null;
    },
    notify: async () => {},
    status: async (item) => void status.push(item),
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
  });
  await watcher.tick();
  assert.equal(watcher.report()?.workspaces[0].state, "ok");
  failing = true;
  await watcher.tick();
  assert.equal(watcher.report()?.workspaces[0].state, "error", "a failed read is not resolved");
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 read failed", tone: "danger", tooltip: "Fishbone Progress needs you" });
  failing = false;
  await watcher.tick();
  assert.equal(watcher.report()?.workspaces[0].state, "ok");
  assert.equal(watcher.report()?.count, 1);
});

// #15: storage is written only when the seen questions change, not every look.
test("the seen questions are stored only when they change", async () => {
  const reports = new Map([["w1", report({ questions: [{ id: "Q1", question: "a" }] })]]);
  let writes = 0;
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [{ id: "w1", name: "ws w1", directory: "/w1" }],
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
    notify: async () => {},
    status: async () => {},
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => void writes++ },
  });
  await watcher.tick();
  await watcher.tick();
  await watcher.tick();
  assert.equal(writes, 1, "once for the first look, then nothing while nothing changes");
  reports.set("w1", report({ questions: [{ id: "Q1", question: "a" }, { id: "Q2", question: "b" }] }));
  await watcher.tick();
  assert.equal(writes, 2);
});

// #97: real Orca refuses a dev plugin's timer host calls with
// "plugin is not enabled with current consent". Each refused call is logged
// once per (call, reason), so a look every 3 seconds cannot flood the log.
test("a refused workspace.readContext is logged once per call and reason", async () => {
  const lines: string[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => {
      throw new Error("plugin is not enabled with current consent");
    },
    workspaces: async () => [],
    read: async () => null,
    notify: async () => {},
    status: async () => {},
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
    log: (line) => lines.push(line),
  });
  await assert.rejects(watcher.tick(), /plugin is not enabled with current consent/);
  await assert.rejects(watcher.tick(), /plugin is not enabled with current consent/);
  assert.deepEqual(lines, ["attention: workspace.readContext refused: plugin is not enabled with current consent"]);
});

test("a refused settings.get is logged once per call and reason", async () => {
  const lines: string[] = [];
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [],
    read: async () => null,
    notify: async () => {},
    status: async () => {},
    setting: async () => {
      throw new Error("plugin is not enabled with current consent");
    },
    storage: { get: async () => null, set: async () => {} },
    log: (line) => lines.push(line),
  });
  await assert.rejects(watcher.tick(), /plugin is not enabled with current consent/);
  await assert.rejects(watcher.tick(), /plugin is not enabled with current consent/);
  assert.deepEqual(lines, ["attention: settings.get refused: plugin is not enabled with current consent"]);
});

test("a refused statusBar.update is logged once and the look still updates the report", async () => {
  const lines: string[] = [];
  const reports = new Map([["w1", report()]]);
  const watcher = createAttentionWatcher({
    focused: async () => "w1",
    workspaces: async () => [{ id: "w1", name: "ws w1", directory: "/w1" }],
    read: async (directory) => reports.get(directory.slice(1)) ?? null,
    notify: async () => {},
    status: async () => {
      throw new Error("plugin is not enabled with current consent");
    },
    setting: async () => undefined,
    storage: { get: async () => null, set: async () => {} },
    log: (line) => lines.push(line),
  });
  await watcher.tick();
  await watcher.tick();
  assert.deepEqual(lines, ["attention: statusBar.update refused: plugin is not enabled with current consent"]);
  assert.equal(watcher.report()?.count, 0, "the look itself completed");
});
