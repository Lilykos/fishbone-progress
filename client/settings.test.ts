// #57: the panel cog's Settings screen keeps a healthy setup quiet and offers
// the notifications toggle over Orca's own `notifications.questions` setting.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:settings:local";
const DIRECTORY = "/tmp/settings-checkout";

function stubOrca() {
  const reads: string[] = [];
  const writes: [string, unknown][] = [];
  const settings: Record<string, unknown> = {};
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "settings-checkout",
    title: null,
    status: "done",
  };
  const dashboard = {
    configured: false,
    dashboard: {
      run: null,
      updatedAt: null,
      stale: false,
      headline: [],
      stuck: [],
      questions: { open: [], answered: [] },
      deliverables: [],
      activity: [],
      ticker: null,
      progress: { percent: 0, doneMin: 0, totalMin: 0, segments: [] },
      tickets: [],
      issues: [],
    },
    panelOpened: false,
    file: "/tmp/home/.local/state/orca-progress/workspaces/x.jsonl",
    savedTo: null,
    inRepo: true,
    lastSave: null,
    root: DIRECTORY,
    version: "v1",
  };
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string) => {
        switch (name) {
          case "adapter.workspace":
            return workspace;
          case "progress.get":
            return dashboard;
          case "adapter.workspaces":
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "settings-checkout", status: "done" }];
          case "progress.attention":
            return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: false };
          case "progress.whats-new.get":
            return null;
          case "progress.launcher.status":
            return { path: "/tmp/home/.local/bin/orca-progress", state: "current", onPath: true };
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return { state: "current", targets: [{ path: "/tmp/home/.claude/skills/orca-progress", state: "current" }] };
          case "progress.skill.read":
            return { markdown: "# orca-progress\n\nRecord progress for this worktree.", description: "Record progress" };
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : method === "agents.list" ? { agents: [] } : undefined) },
    settings: {
      get: async (key: string) => (reads.push(key), settings[key]),
      set: async (key: string, value: unknown) => {
        writes.push([key, value]);
        settings[key] = value;
      },
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };
  return { reads, writes };
}

test("the cog's Settings keeps a healthy setup quiet and toggles notifications on Orca's setting", async () => {
  const { reads, writes } = stubOrca();
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  const panelText = () => element.textContent ?? "";
  for (let wait = 0; wait < 80 && !/No progress recorded yet/.test(panelText()); wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
  assert.match(panelText(), /No progress recorded yet/);

  const cog = element.querySelector<HTMLElement>('[aria-label="Open Progress settings"]');
  assert.ok(cog, "the empty state has the settings cog");
  await act(async () => void cog.click());
  // #83: the question mode is a radio-card group now, so its options carry the text.
  for (let wait = 0; wait < 80 && !/Keep building/.test(document.body.textContent ?? ""); wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
  const settingsText = () => document.body.textContent ?? "";
  assert.match(settingsText(), /Keep building/, "the cog opens Progress's Settings");

  // A healthy setup says so once, quietly: no warning copy, no repair buttons.
  assert.match(settingsText(), /The orca-progress command, the agent skill and its sync are up to date\./);
  assert.equal(
    [...document.body.querySelectorAll<HTMLElement>("[role=button]")].filter((button) => /^(Install|Update|Sync) (command|skill)$/.test(button.textContent ?? "")).length,
    0,
    "healthy setup offers no repairs",
  );

  // The notifications toggle reads and writes Orca's own setting, not a copy.
  const toggle = document.body.querySelector<HTMLElement>('[role=switch]');
  assert.ok(toggle, "the settings screen has the notifications toggle");
  assert.equal(toggle.getAttribute("aria-checked"), "true", "the manifest default is on");
  assert.ok(reads.includes("notifications.questions"), "it reads Orca's notifications.questions setting");
  await act(async () => void toggle.click());
  for (let wait = 0; wait < 80 && !writes.length; wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
  assert.deepEqual(writes, [["notifications.questions", false]], "one write, to Orca's own setting");
  for (let wait = 0; wait < 80 && toggle.getAttribute("aria-checked") !== "false"; wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
  assert.equal(toggle.getAttribute("aria-checked"), "false", "the toggle shows the saved value");
  await act(async () => void unmount());
});
