// #291: the directory's review asks for a removal path for what Install writes
// outside the plugin. Settings' Setup group offers one Remove, it takes both the
// command and the skill, and it runs only on a press.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { openSettingsFromGear } from "../test-support/gear-test-support.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { settleUntil } from "../test-support/mount.tsx";

const WORKSPACE = "identity:remove-setup:local";
const DIRECTORY = "/tmp/remove-setup-checkout";
const LAUNCHER = "/tmp/home/.local/bin/fishbone-progress";
const SKILL = "/tmp/home/.claude/skills/fishbone-progress";

type State = "current" | "missing";

// An Orca panel whose command and skill the plugin installed, which Remove takes away.
function stubOrca({ launcher: initial = "current" as State, skill: initialSkill = "current" as State } = {}) {
  const requests: string[] = [];
  const settings: Record<string, unknown> = {};
  let launcher: State = initial;
  let skill: State = initialSkill;
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "remove-setup-checkout",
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
  const launcherStatus = () => ({ path: LAUNCHER, state: launcher, onPath: true });
  const skillStatus = () => ({ state: skill, targets: [{ path: SKILL, state: skill }] });
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string) => {
        requests.push(name);
        switch (name) {
          case "adapter.workspace":
            return workspace;
          case "progress.get":
            return dashboard;
          case "adapter.workspaces":
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "remove-setup-checkout", status: "done" }];
          case "progress.attention":
            return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: false };
          case "progress.whats-new.get":
            return null;
          case "progress.launcher.status":
            return launcherStatus();
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return skillStatus();
          case "progress.skill.read":
            return { markdown: "# fishbone-progress\n\nRecord progress for this worktree.", description: "Record progress" };
          case "progress.setup.remove": {
            // What the worker answers after deleting only the files this plugin wrote.
            const removed = [launcher, skill].filter((state) => state === "current");
            launcher = "missing";
            skill = "missing";
            return { launcher: launcherStatus(), skill: skillStatus(), removed };
          }
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    // The panel's host, realistic (#90): scoped agents.list, no silent undefined
    // for a method Orca refuses. allowWorkerCalls because mounting the panel is
    // serving its request; its effects call the host outside any one handler.
    host: fakeOrcaHost({ workspaces: [{ id: WORKSPACE, kind: "worktree", name: "remove-setup-checkout", path: DIRECTORY }], focused: WORKSPACE, allowWorkerCalls: true }).host,
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => void (settings[key] = value),
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };
  return { requests };
}


const buttons = () => [...document.body.querySelectorAll<HTMLElement>("[role=button]")];
const setup = () => document.body.querySelector<HTMLElement>('[data-testid="settings-group-setup"]');

test("Settings removes the command and the skill, and only on a press", async () => {
  const { requests } = stubOrca();
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  await settleUntil(() => /No progress recorded yet/.test(element.textContent ?? ""));
  await openSettingsFromGear(element);
  await settleUntil(() => /What agents do while a question waits/.test(document.body.textContent ?? ""));

  assert.match(setup()?.textContent ?? "", /up to date/, "the installed setup reads as healthy");
  assert.equal(requests.filter((name) => name === "progress.setup.remove").length, 0, "opening the screen removes nothing");

  const remove = buttons().find((button) => button.textContent === "Remove");
  assert.ok(remove, "the installed setup offers a Remove");
  await act(async () => void remove.click());
  await settleUntil(() => /Install command/.test(document.body.textContent ?? ""));

  assert.equal(requests.filter((name) => name === "progress.setup.remove").length, 1, "one Remove call, on the press");
  assert.match(document.body.textContent ?? "", /Install command/, "the removed command shows as installable again");
  assert.match(document.body.textContent ?? "", /Install skill/, "and so does the skill");
  await act(async () => unmount());
  element.remove();
});

test("nothing installed: Settings offers the installs and no Remove", async () => {
  const { requests } = stubOrca({ launcher: "missing", skill: "missing" });
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  await settleUntil(() => /No progress recorded yet/.test(element.textContent ?? ""));
  await openSettingsFromGear(element);
  await settleUntil(() => /What agents do while a question waits/.test(document.body.textContent ?? ""));

  const labels = buttons().map((button) => button.textContent);
  assert.ok(labels.includes("Install command"), "the missing command is offered");
  assert.ok(labels.includes("Install skill"), "the missing skill is offered");
  assert.equal(labels.includes("Remove"), false, "there is nothing this plugin wrote to remove");
  assert.deepEqual(requests.filter((name) => name === "progress.setup.remove"), [], "and nothing is removed on load");
  await act(async () => unmount());
  element.remove();
});
