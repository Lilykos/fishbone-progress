import assert from "node:assert/strict";
import test from "node:test";
import { agentSnapshot, createFocusStore, createSettingsStore, workspaceSnapshot, type OrcaFrame } from "./client-core.ts";
import { questionSettings } from "../shared/settings.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";

// A stand-in for an Orca panel's global `orca`.
function fakeFrame(settings: Record<string, unknown> = {}, context: unknown = null) {
  const settingListeners: ((change: { key: string }) => void)[] = [];
  const eventListeners = new Map<string, ((payload: unknown) => void)[]>();
  const sets: [string, unknown][] = [];
  const frame: OrcaFrame = {
    plugin: { request: async () => undefined },
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => {
        sets.push([key, value]);
        settings[key] = value;
        for (const listener of [...settingListeners]) listener({ key });
      },
      onDidChange: (listener) => (settingListeners.push(listener), { dispose: () => settingListeners.splice(settingListeners.indexOf(listener), 1) }),
    },
    // The realistic host (#90, #304): the focused read answers from the fake's
    // workspace list, as Orca answers it; no workspace in context is none
    // focused. allowWorkerCalls: the focus store's load is the panel's own
    // read, as a mounted panel's effects are.
    host: fakeOrcaHost({
      workspaces: (context as { workspaceId?: string } | null)?.workspaceId
        ? [{ id: (context as { workspaceId: string }).workspaceId, kind: "worktree", name: (context as { displayName?: string }).displayName ?? "main", path: "/repo/main", branch: (context as { branch?: string }).branch }]
        : [],
      focused: (context as { workspaceId?: string } | null)?.workspaceId ?? null,
      allowWorkerCalls: true,
    }).host,
    on: (event: string, handler: (payload: unknown) => void) => {
      eventListeners.set(event, [...(eventListeners.get(event) ?? []), handler]);
      return { dispose() {} };
    },
  };
  const emit = (event: string, payload: unknown) => eventListeners.get(event)?.forEach((handler) => handler(payload));
  const external = (key: string, value: unknown) => {
    settings[key] = value;
    for (const listener of [...settingListeners]) listener({ key });
  };
  return { frame, emit, external, sets };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("settings load as ready with the schema's defaults", async () => {
  const { frame } = fakeFrame();
  const store = createSettingsStore(frame, questionSettings);
  assert.equal(store.get().status, "loading");
  await store.load();
  const state = store.get();
  assert.equal(state.status, "ready");
  assert.deepEqual(state.status === "ready" && state.values, { mode: "work-around" });
});

test("saving against the revision shown writes each field to Orca's settings", async () => {
  const { frame, sets } = fakeFrame();
  const store = createSettingsStore(frame, questionSettings);
  await store.load();
  const shown = store.get();
  assert.equal(await store.get().save({ mode: "stop" }, shown.status === "ready" ? shown.revision : ""), true);
  assert.deepEqual(sets, [["questions.mode", "stop"]]);
  const after = store.get();
  assert.deepEqual(after.status === "ready" && after.values, { mode: "stop" });
  assert.equal(after.saveError, null);
});

test("saving against a revision someone else changed is refused with a message", async () => {
  const { frame, external, sets } = fakeFrame();
  const store = createSettingsStore(frame, questionSettings);
  await store.load();
  const shown = store.get();
  external("questions.mode", "keep-building");
  await tick();
  assert.equal(await store.get().save({ mode: "stop" }, shown.status === "ready" ? shown.revision : ""), false);
  assert.deepEqual(sets, []);
  assert.match(store.get().saveError ?? "", /changed/);
});

test("a change made in Orca's Settings reaches listeners without a reload", async () => {
  const { frame, external } = fakeFrame();
  const store = createSettingsStore(frame, questionSettings);
  await store.load();
  let heard = 0;
  store.subscribe(() => heard++);
  external("questions.mode", "stop");
  await tick();
  const state = store.get();
  assert.ok(heard > 0);
  assert.deepEqual(state.status === "ready" && state.values, { mode: "stop" });
});

test("an invalid stored value reads as invalid, and reset puts the defaults back", async () => {
  const { frame } = fakeFrame({ "questions.mode": "sometimes" });
  const store = createSettingsStore(frame, questionSettings);
  await store.load();
  assert.equal(store.get().status, "invalid");
  assert.equal(await store.get().reset(), true);
  const state = store.get();
  assert.deepEqual(state.status === "ready" && state.values, { mode: "work-around" });
});

test("the focused workspace follows Orca, and never shows the previous one after a switch", async () => {
  const { frame, emit } = fakeFrame({}, { workspaceId: "A", branch: "a", displayName: "A", terminals: [] });
  const store = createFocusStore(frame);
  const seen: (string | null)[] = [];
  store.subscribe(() => seen.push(store.get()));
  await store.load();
  emit("workspace.changed", { context: null });
  emit("workspace.changed", { context: { workspaceId: "B", branch: "b", displayName: "B", terminals: [] } });
  assert.deepEqual(seen, ["A", null, "B"]);
  assert.equal(store.get(), "B");
  // A null or missing payload is no event at all: it must not throw (the
  // handler reads .context) and must not clear the focused workspace.
  emit("workspace.changed", null);
  emit("workspace.changed", undefined);
  assert.deepEqual(seen, ["A", null, "B"], "null payloads leave the focus unchanged");
  assert.equal(store.get(), "B");
});

test("a workspace row becomes upstream's snapshot: its directory, and running while an agent works", () => {
  const row = { id: "w", kind: "worktree" as const, name: "feat", project: "Repo", projectId: "p", path: "/r/feat", branch: "feat", hostId: "local" };
  assert.deepEqual(workspaceSnapshot({ ...row, status: { state: "working" as const } }), {
    id: "w",
    local: true,
    projectId: "p",
    projectDisplayName: "Repo",
    projectRootPath: "/r/feat",
    directory: "/r/feat",
    projectKind: "git",
    kind: "worktree",
    name: "feat",
    branch: "feat",
    title: null,
    status: "running",
  });
  assert.equal(workspaceSnapshot({ ...row, status: { state: "permission" as const } }).status, "needs_input");
  assert.equal(workspaceSnapshot({ ...row, kind: "folder", status: { state: "done" as const } }).kind, "directory");
  assert.equal(workspaceSnapshot(row).status, "done");
  assert.equal(workspaceSnapshot({ ...row, hostId: "ssh:remote" }).local, false);
});

test("an agent becomes upstream's snapshot: its title, and needing permission while Orca shows it blocked", () => {
  assert.deepEqual(agentSnapshot({ title: "Port the panel", state: "blocked" }), {
    title: "Port the panel",
    // Orca's agent kind, when it names one; a session it only remembers has none (#74).
    agent: null,
    requiresAttention: true,
    attentionReason: "permission",
    status: "running",
  });
  assert.deepEqual(agentSnapshot({ title: null, state: "done" }), { title: null, agent: null, requiresAttention: false, attentionReason: null, status: "idle" });
});
