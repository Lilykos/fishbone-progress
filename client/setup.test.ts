// #57: one setup checklist for command, skill source and sync health; a starter
// prompt on the empty state; no install from merely opening the panel.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { openSettingsFromGear } from "../test-support/gear-test-support.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { settleUntil } from "../test-support/mount.tsx";

const WORKSPACE = "identity:setup:local";
const DIRECTORY = "/tmp/setup-checkout";
const PROGRESS_FILE = "/tmp/home/.local/state/fishbone-progress/workspaces/x.jsonl";
const SKILLSHARE_SOURCE = "/tmp/home/.config/skillshare/skills/fishbone-progress";
const SKILL_TARGET = "/tmp/home/.claude/skills";

type Stub = {
  launcher?: { path: string; state: string; onPath: boolean };
  skill?: { state: string; targets: { path: string; state: string }[]; manager?: "skillshare" };
  installLauncher?: () => unknown;
  installSkill?: () => unknown;
  failLauncher?: () => boolean;
};

function emptyDashboard() {
  return {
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
  };
}

// An Orca panel's global `orca`, answering only the reads the panel makes.
function stubOrca(stub: Stub) {
  const requests: { name: string; input: unknown }[] = [];
  const settings: Record<string, unknown> = {};
  const settingWrites: [string, unknown][] = [];
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "setup-checkout",
    title: null,
    status: "done",
  };
  const dashboard = { configured: false, dashboard: emptyDashboard(), panelOpened: false, file: PROGRESS_FILE, savedTo: null, inRepo: true, lastSave: null, root: DIRECTORY, version: "v1" };
  const answer = async (name: string, input: unknown) => {
    requests.push({ name, input });
    switch (name) {
      case "adapter.workspace":
        return workspace;
      case "progress.get":
        return dashboard;
      case "adapter.workspaces":
        return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "setup-checkout", status: "done" }];
      case "progress.attention":
        return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: false };
      case "progress.whats-new.get":
        return null;
      case "progress.launcher.status":
        if (stub.failLauncher?.()) throw new Error("Connection unavailable");
        return stub.launcher ?? { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true };
      case "progress.tools.status":
        // #309: the real worker keeps this handler registered and always
        // answers "unsupported"; the panel must never ask (asserted below).
        return { state: "unsupported" };
      case "progress.skill.status":
        return stub.skill ?? { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] };
      case "progress.skill.read":
        return { markdown: "# fishbone-progress\n\nRecord progress for this worktree.", description: "Record progress" };
      case "progress.launcher.install":
        return stub.installLauncher ? stub.installLauncher() : stub.launcher;
      case "progress.skill.install":
        return stub.installSkill ? stub.installSkill() : stub.skill;
      default:
        throw new Error(`Unexpected RPC ${name}`);
    }
  };
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: answer },
    // The panel's host, realistic (#90): scoped agents.list, no silent undefined
    // for a method Orca refuses. allowWorkerCalls because mounting the panel is
    // serving its request; its effects call the host outside any one handler.
    host: fakeOrcaHost({ workspaces: [{ id: WORKSPACE, kind: "worktree", name: "setup-checkout", path: DIRECTORY }], focused: WORKSPACE, allowWorkerCalls: true }).host,
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => {
        settingWrites.push([key, value]);
        settings[key] = value;
      },
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };
  return { requests, settingWrites };
}

async function mount() {
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  const text = () => element.textContent ?? "";
  const waitFor = async (pattern: RegExp) => {
    await settleUntil(() => pattern.test(text()), `panel text matching ${pattern}`);
    return text();
  };
  const buttons = () => [...element.querySelectorAll<HTMLElement>("[role=button]")];
  const button = (label: string | RegExp) => buttons().find((candidate) => (typeof label === "string" ? candidate.textContent === label : label.test(candidate.textContent ?? "")));
  const press = async (label: string | RegExp) => {
    await settleUntil(() => Boolean(button(label)), `a button ${label} to show`);
    const found = button(label)!;
    await act(async () => void found.click());
  };
  return { element, text, waitFor, buttons, button, press, unmount: () => act(async () => unmount()) };
}

test("Orca contribution registers no timeline or file panels", async () => {
  stubOrca({});
  const registrations: string[] = [];
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => {
    unmount = mountClient((client) => contribute({
      ...client,
      addTimelineTransformer: (...args) => { registrations.push("transformer"); return client.addTimelineTransformer(...args); },
      addTimelineRenderer: (...args) => { registrations.push("renderer"); return client.addTimelineRenderer(...args); },
      addFilePanel: (...args) => { registrations.push("file"); return client.addFilePanel(...args); },
    }), element);
  });
  assert.deepEqual(registrations, []);
  await act(async () => unmount());
  element.remove();
});

test("first use: one setup checklist, a starter prompt, and details behind a press", async () => {
  const launcherPath = "/tmp/home/.local/bin/fishbone-progress";
  const { requests } = stubOrca({
    launcher: { path: launcherPath, state: "missing", onPath: false },
    skill: { state: "missing", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "missing" }] },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);

  // One checklist explains the command and the skill; nothing was installed on load.
  const first = view.text();
  assert.match(first, /Install command/);
  assert.match(first, /Install skill/);
  assert.equal(first.match(/Install command/g)?.length, 1, "one command repair action, not two banners");
  assert.equal(first.match(/Install skill/g)?.length, 1, "one skill repair action");
  assert.equal(requests.filter((request) => request.name.endsWith(".install")).length, 0, "loading the panel installs nothing");

  // The empty state leads with the starter prompt; raw commands wait behind Details.
  assert.ok(view.button("Copy a starter prompt for an agent"), "Copy a starter prompt is the first action");
  assert.doesNotMatch(first, /--estimate/, "raw commands are not dumped on the empty state");
  assert.doesNotMatch(first, new RegExp(PROGRESS_FILE.replace(/[/.]/g, "\\$&")), "the progress path is not shown up front");

  let copied = "";
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: async (value: string) => void (copied = value) }, configurable: true });
  await view.press("Copy a starter prompt for an agent");
  assert.match(copied, /fishbone-progress start/);
  // #232: the starter prompt sizes each step with --points (was --estimate in minutes).
  assert.match(copied, /ticket add .*--points/);
  assert.match(copied, /ticket update <id> --stage Build/, "a claim starts the ticket, so no --status working");
  assert.match(copied, /question ask/);
  assert.match(copied, /deliverable add/);
  assert.match(copied, /ticket add .*--source/, "it tells the agent to attach a step's issue as --source");
  assert.match(copied, /fishbone-progress finish/);
  assert.match(copied, /refuses while an earlier run is unfinished/i);
  assert.match(copied, /--replace/);
  const copiedToast = "Copied the starter prompt. Paste it to your agent.";
  assert.ok((await view.waitFor(new RegExp(copiedToast.replace(/[.]/g, "\\.")))).includes(copiedToast), copiedToast);

  await view.press("Commands and paths");
  assert.match(view.text(), /--points 3/, "commands show once Details is open, with the size in points (#231)");
  assert.match(view.text(), new RegExp(PROGRESS_FILE.replace(/[/.]/g, "\\$&")), "the progress path shows once Details is open");
  await view.unmount();
});

test("a healthy setup stays quiet and never installs, syncs or opens an agent", async () => {
  const { requests, settingWrites } = stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
    skill: { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  assert.equal(view.button("Install command"), undefined, "no repair action when the command is current");
  assert.equal(view.button("Install skill"), undefined, "no repair action when the skill is current");
  assert.doesNotMatch(view.text(), /Setup/, "the panel does not announce a healthy setup");
  assert.ok(view.button("Copy a starter prompt for an agent"), "the starter prompt is still the empty state's lead");
  assert.deepEqual(
    requests.map((request) => request.name).filter((name) => !/^(adapter\.workspaces?|progress\.(get|attention|needs-you|whats-new\.get|launcher\.status|skill\.status))$/.test(name)),
    [],
    "opening the panel only reads",
  );
  assert.equal(requests.some((request) => request.name === "progress.tools.status"), false, "#309: the panel no longer polls the always-unsupported tools status");
  assert.deepEqual(settingWrites, [], "opening the panel writes no settings");
  await view.unmount();
});

test("a partial failure shows only the unsynced skill row and repairs on a press", async () => {
  let installs = 0;
  const status = {
    state: "outdated",
    manager: "skillshare" as const,
    targets: [
      { path: SKILLSHARE_SOURCE, state: "current" },
      { path: SKILL_TARGET, state: "outdated" },
    ],
  };
  stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
    skill: status,
    installSkill: () => {
      installs++;
      return { state: "current", manager: "skillshare", targets: [{ path: SKILLSHARE_SOURCE, state: "current" }] };
    },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  assert.equal(view.button("Install command"), undefined, "the current command row stays quiet");
  assert.match(view.text(), new RegExp(SKILL_TARGET.replace(/[/.]/g, "\\$&")), "the unsynced target folder is named");
  assert.doesNotMatch(view.text(), /Install skill/, "the source is already installed");
  assert.equal(installs, 0, "loading the panel syncs nothing");
  await view.press("Sync skill");
  assert.equal(installs, 1, "Sync skill repairs through the skill install, once, on a press");
  await view.waitFor(new RegExp("Synced the fishbone-progress skill to its agent folders."));
  await view.unmount();
});

test("a foreign skill source is reported and never replaced", async () => {
  stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
    skill: { state: "foreign", manager: "skillshare", targets: [{ path: SKILLSHARE_SOURCE, state: "foreign" }] },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  assert.match(view.text(), /Agent skill/, "the checklist names the skill source row");
  assert.match(view.text(), /leaves it alone/);
  assert.equal(view.button("Install skill"), undefined);
  assert.equal(view.button("Update skill"), undefined);
  assert.equal(view.button("Sync skill"), undefined);
  await view.unmount();
});

test("a failed install keeps the repair row and says what happened", async () => {
  stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "missing", onPath: false },
    installLauncher: () => {
      throw new Error("Could not write to /tmp/home/.local/bin");
    },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  await view.press("Install command");
  assert.match(view.text(), /Agent command/, "the checklist names the command row");
  assert.doesNotMatch(view.text(), /Agent skill/, "the healthy skill row stays out of the checklist");
  assert.match(await view.waitFor(/Could not write to/), /Could not write to \/tmp\/home\/\.local\/bin/);
  assert.ok(view.button("Install command"), "the repair action is still there to retry");
  await view.unmount();
});

test("a failed copy explains how to get the prompt", async () => {
  stubOrca({ launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true } });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: async () => Promise.reject(new Error("Document is not focused")) }, configurable: true });
  (document as unknown as { execCommand: () => boolean }).execCommand = () => false;
  await view.press("Copy a starter prompt for an agent");
  const copyFailed = "Couldn't copy the starter prompt. Open Commands and paths and copy the commands instead.";
  assert.match(await view.waitFor(/Couldn't copy the starter prompt/), new RegExp(copyFailed.replace(/[.]/g, "\\.")));
  assert.ok(view.button("Commands and paths"), "the details row still lets the owner copy the commands");
  await view.unmount();
});

test("a setup health read that fails in Settings says so and offers Reload", async () => {
  let failing = true;
  stubOrca({ failLauncher: () => failing });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  await openSettingsFromGear(view.element);
  const body = () => document.body.textContent ?? "";
  await settleUntil(() => /Couldn't read setup health/.test(body()), "the Settings failure to show");
  assert.match(body(), /Couldn't read setup health: Connection unavailable/, "a failed read is not reported as healthy");
  const reload = [...document.body.querySelectorAll<HTMLElement>("[role=button]")].find((button) => button.textContent === "Reload");
  assert.ok(reload, "the failed read is recoverable");
  failing = false;
  await act(async () => void reload.click());
  await settleUntil(() => !/Couldn't read setup health/.test(body()), "the reloaded read to clear the failure");
  assert.doesNotMatch(body(), /Couldn't read setup health/);
  assert.match(body(), /The fishbone-progress command, the agent skill and its sync are up to date/, "the reloaded read shows the healthy setup");
  await view.unmount();
});

test("the panel says when setup couldn't be checked, and Reload recovers", async () => {
  let failing = true;
  stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "missing", onPath: false },
    failLauncher: () => failing,
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  await settleUntil(() => /Couldn't check setup/.test(view.text()), "the panel to say setup couldn't be checked");
  assert.match(view.text(), /Couldn't check setup/, "a failed status read is not silent in the panel");
  assert.match(view.text(), /Couldn't read setup health: Connection unavailable/);
  assert.equal(view.button("Install command"), undefined, "no repair is offered before the read succeeds");
  failing = false;
  await view.press("Reload");
  assert.match(await view.waitFor(/Agent command/), /Agent command/, "the recovered read shows the real command row");
  assert.doesNotMatch(view.text(), /Couldn't check setup/);
  await view.unmount();
});

// Last in this file on purpose: Progress's settings store is created once per
// panel page, so the first screen opened owns the frame for the rest of it.
test("the cog's Settings shows setup failures with their repair actions", async () => {
  let installs = 0;
  stubOrca({
    launcher: { path: "/tmp/home/.local/bin/fishbone-progress", state: "missing", onPath: false },
    skill: { state: "missing", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "missing" }] },
    installLauncher: () => {
      installs++;
      return { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true };
    },
  });
  const view = await mount();
  assert.match(await view.waitFor(/No progress recorded yet/), /No progress recorded yet/);
  await openSettingsFromGear(view.element);
  const settingsText = () => document.body.textContent ?? "";
  await settleUntil(() => /What agents do while a question waits/.test(settingsText()), "the Settings screen");
  assert.match(settingsText(), /Agent command/);
  assert.match(settingsText(), /Agent skill/);
  assert.doesNotMatch(settingsText(), /up to date/, "a broken setup is not reported as healthy");

  const repair = [...document.body.querySelectorAll<HTMLElement>("[role=button]")].find((button) => button.textContent === "Install command");
  assert.ok(repair, "the settings screen offers the same repair");
  await act(async () => void repair.click());
  await settleUntil(() => installs > 0, "the repair to run");
  assert.equal(installs, 1, "the repair runs on a press");
  await view.unmount();
});
