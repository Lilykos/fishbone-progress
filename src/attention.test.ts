import assert from "node:assert/strict";
import test from "node:test";
import { createAttentionWatcher, statusItem, type WorkspaceAttention } from "./attention.ts";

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
    tooltip: "Progress needs you",
  });
  assert.deepEqual(statusItem(report({ questions: [{ id: "Q1", question: "a" }] })), { visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Progress needs you" });
  assert.deepEqual(statusItem(report()), { visible: true, text: "Progress", tone: "neutral", tooltip: "Open Progress" });
  assert.equal(statusItem(report({ run: "closed" })).visible, false, "a finished run with nothing waiting hides it");
  assert.equal(statusItem(null).visible, false, "no workspace, or no progress file");
});

function harness(reports: Map<string, WorkspaceAttention>, settings: Record<string, unknown> = {}) {
  const notified: unknown[] = [];
  const status: unknown[] = [];
  const stored = new Map<string, unknown>();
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
  assert.deepEqual(status.at(-1), { visible: true, text: "Progress · 1 question", tone: "warning", tooltip: "Progress needs you" });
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

// #16: the status bar and notifications follow Display → Language, as the panel does.
test("the status item and the notification title follow the language setting", async () => {
  const reports = new Map([["w1", report({ stuck: 1 })]]);
  const { watcher, notified, status } = harness(reports, { "display.language": "zh-CN" });
  await watcher.tick();
  reports.set("w1", report({ stuck: 1, questions: [{ id: "Q1", question: "发布吗？" }] }));
  await watcher.tick();
  const zh = (await import("../client/i18n.ts")).messagesFor("zh-CN");
  assert.deepEqual(status.at(-1), { visible: true, text: `Progress · ${zh.questionCount(1)} · ${zh.stuckCount(1)}`, tone: "danger", tooltip: zh.needsYou });
  assert.deepEqual(notified, [{ title: zh.questionForYouIn("ws w1"), body: "Q1: 发布吗？" }]);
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
