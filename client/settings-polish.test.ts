// #83: Settings is English only, the notifications control is a real switch and
// the question mode is a radio-card group, all over Orca's own settings.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { openSettingsFromGear } from "../test-support/gear-test-support.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { settleUntil } from "../test-support/mount.tsx";

const WORKSPACE = "identity:settings-polish:local";
const DIRECTORY = "/tmp/settings-polish-checkout";

// Orca's settings as an older build left them: a language this version no
// longer offers, plus the two settings that still exist.
function stubOrca(stored: Record<string, unknown> = {}) {
  const reads: string[] = [];
  const writes: [string, unknown][] = [];
  const settings: Record<string, unknown> = { ...stored };
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "settings-polish-checkout",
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
      reporting: [],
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
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "settings-polish-checkout", status: "done" }];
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
    host: fakeOrcaHost({ workspaces: [{ id: WORKSPACE, kind: "worktree", name: "settings-polish-checkout", path: DIRECTORY }], focused: WORKSPACE, allowWorkerCalls: true }).host,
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


test("the manifest keeps only the settings that still exist, with no new access", async () => {
  const manifest = JSON.parse(await readFile(new URL("../orca-plugin.json", import.meta.url), "utf8"));
  assert.deepEqual(
    manifest.contributes.settings.map((setting: { key: string }) => setting.key),
    ["questions.mode", "notifications.questions", "display.workingIndicator"],
    "the language setting is gone; the question mode, notifications and the working indicator stay (#103)",
  );
  assert.deepEqual(
    manifest.contributes.settings.find((setting: { key: string }) => setting.key === "display.workingIndicator"),
    { key: "display.workingIndicator", title: "Working indicator", type: "string", enum: ["spinner", "sparkle", "braille", "pulse", "dots", "bars", "orbit", "pie"], default: "spinner" },
    "one string setting with the eight styles and the spinner as default (#103, #276)",
  );
  assert.deepEqual(manifest.capabilities, [
    { kind: "workspace:read" },
    { kind: "storage:own" },
    { kind: "settings:own" },
    { kind: "agent:read" },
    { kind: "history:read" },
    { kind: "workspace:write" },
    { kind: "notifications:show" },
    { kind: "terminal:send" },
  ], "polishing Settings asks for no new access");
});

test("Settings is English only, the notifications switch and the mode cards save Orca's settings", async () => {
  const { reads, writes } = stubOrca({ "display.language": "zh-CN", "questions.mode": "stop", "notifications.questions": true });
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  const panelText = () => element.textContent ?? "";
  await settleUntil(() => /No progress recorded yet/.test(panelText()));
  assert.match(panelText(), /No progress recorded yet/, "the panel is English even with zh-CN stored");
  assert.doesNotMatch(panelText(), /尚未记录进度/, "the stored language is ignored");

  await openSettingsFromGear(element);
  await settleUntil(() => /Keep building/.test(document.body.textContent ?? ""));
  const settingsText = () => document.body.textContent ?? "";
  assert.match(settingsText(), /Keep building/, "the cog opens Progress's Settings");
  assert.match(settingsText(), /Notify me when an agent asks a question/, "the settings copy is English");
  assert.doesNotMatch(settingsText(), /\bLanguage\b/, "no language picker");
  assert.doesNotMatch(settingsText(), /简体中文|系统/, "no language choices, even with an old value stored");
  assert.match(settingsText(), /Display/, "the Display section now holds the working indicator (#103)");
  assert.ok(
    [...document.body.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"][aria-label="Working indicator"]')].length === 1,
    "and names the working indicator",
  );
  assert.equal(reads.filter((key) => key === "display.workingIndicator").length > 0, true, "it reads Orca's own setting");
  assert.ok(!reads.includes("display.language"), "the stored language is never read");

  // The notifications control: a real switch, still Orca's own setting.
  const toggle = document.body.querySelector<HTMLElement>('[role="switch"]');
  assert.ok(toggle, "the settings screen has the notifications switch");
  assert.equal(toggle.getAttribute("aria-checked"), "true", "it shows the stored value");
  assert.equal(toggle.textContent, "", "the state is the knob, not On/Off text");
  await act(async () => void toggle.click());
  await settleUntil(() => writes.length >= 1);
  assert.deepEqual(writes[0], ["notifications.questions", false], "one write, to Orca's own setting");
  await settleUntil(() => document.body.querySelector<HTMLElement>('[role="switch"]')?.getAttribute("aria-checked") === "false");
  assert.equal(document.body.querySelector<HTMLElement>('[role="switch"]')?.getAttribute("aria-checked"), "false", "the switch shows the saved value");

  // The question mode: a radio-card group describing what the agent does.
  // The Display section adds its own radio group now (#103), so pick the question one by name.
  const group = [...document.body.querySelectorAll<HTMLElement>('[role="radiogroup"]')].find(
    (candidate) => candidate.getAttribute("aria-label") === "When an agent asks you a question",
  );
  assert.ok(group, "the question mode draws as a radio group");
  const cards = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  assert.equal(cards.length, 3, "all three modes are visible");
  assert.deepEqual(cards.map((card) => card.getAttribute("aria-checked")), ["true", "false", "false"], "the stored mode is checked");
  assert.match(cards[0]!.textContent ?? "", /StopAgents stop all work when they ask, until you answer\./, "each mode explains what the agent does");
  assert.match(cards[1]!.textContent ?? "", /Work aroundAgents hold what your answer affects and keep working on the rest\./);
  assert.match(cards[2]!.textContent ?? "", /Keep buildingAgents build their recommended option while you decide/);
  await act(async () => void cards[2]!.click());
  await settleUntil(() => writes.length >= 2);
  assert.deepEqual(writes[1], ["questions.mode", "keep-building"], "the same questions.mode value is saved");
  await settleUntil(() => [...group.querySelectorAll<HTMLElement>('[role="radio"]')][2]?.getAttribute("aria-checked") === "true");
  assert.deepEqual(
    [...group.querySelectorAll<HTMLElement>('[role="radio"]')].map((card) => card.getAttribute("aria-checked")),
    ["false", "false", "true"],
    "the checked card follows the saved mode",
  );
  await act(async () => void unmount());
});
