// #57: the panel cog's Settings screen keeps a healthy setup quiet and offers
// the notifications toggle over Orca's own `notifications.questions` setting.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { openSettingsFromGear } from "../test-support/gear-test-support.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { settleUntil } from "../test-support/mount.tsx";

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
      progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
      tickets: [],
      issues: [],
    },
    panelOpened: false,
    file: "/tmp/home/.local/state/fishbone-progress/workspaces/x.jsonl",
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
            return { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true };
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] };
          case "progress.skill.read":
            return { markdown: "# fishbone-progress\n\nRecord progress for this worktree.", description: "Record progress" };
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    // The panel's host, realistic (#90): scoped agents.list, no silent undefined
    // for a method Orca refuses. allowWorkerCalls because mounting the panel is
    // serving its request; its effects call the host outside any one handler.
    host: fakeOrcaHost({ workspaces: [{ id: WORKSPACE, kind: "worktree", name: "settings-checkout", path: DIRECTORY }], focused: WORKSPACE, allowWorkerCalls: true }).host,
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
  await settleUntil(() => /No progress recorded yet/.test(panelText()), "the empty state");
  assert.match(panelText(), /No progress recorded yet/);

  await openSettingsFromGear(element);
  // #83: the question mode is a radio-card group now, so its options carry the text.
  await settleUntil(() => /Keep building/.test(document.body.textContent ?? ""), "the Settings screen");
  const settingsText = () => document.body.textContent ?? "";
  assert.match(settingsText(), /Keep building/, "the cog opens Progress's Settings");

  // A healthy setup says so once, quietly: no warning copy, no repair buttons.
  assert.match(settingsText(), /The fishbone-progress command, the agent skill and its sync are up to date\./);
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
  await settleUntil(() => writes.length > 0, "the saved setting");
  assert.deepEqual(writes, [["notifications.questions", false]], "one write, to Orca's own setting");
  await settleUntil(() => toggle.getAttribute("aria-checked") === "false", "the toggle to show the saved value");
  assert.equal(toggle.getAttribute("aria-checked"), "false", "the toggle shows the saved value");
  await act(async () => void unmount());
});
