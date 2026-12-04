import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

// The harness runs plugin code in its own realm; compare plain copies.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("registers the fishbone Progress panel and a Command Center item that opens it as a tab", async () => {
  const h = clientHarness(directory);
  const stop = h.load("index.client.tsx").default(h.client);
  assert.deepEqual(plain(h.panels.map(({ id, title, locations }) => ({ id, title, locations }))), [
    { id: "fishbone-progress", title: "fishbone Progress", locations: ["explorer"] },
  ]);
  const [item] = h.commandItems;
  assert.equal(item.title, "Progress: Open panel");
  item.onSelect({ openPanel: (id: string, options?: object) => h.client.openPanel(id, { workspaceId: "w", ...options }) });
  assert.deepEqual(plain(h.openedPanels), [{ id: "fishbone-progress", workspaceId: "w", location: "explorer" }], "Command Center opens the panel in Explorer");
  assert.deepEqual(
    plain(h.settingsScreens.map(({ id, title }) => ({ id, title }))),
    [{ id: "settings", title: "Settings" }],
    "the plugin has a Settings page in Paseo's Settings",
  );
  assert.equal(h.screens.length, 0, "an HTML deliverable opens in Paseo's own preview, not a screen of Progress's");
  assert.deepEqual(h.filePanels.length, 0, "Orca shows PDFs in its own viewer");
  assert.equal(h.requests.length, 0, "nothing is read until a panel is shown");
  stop();
  assert.ok(
    h.panels.every((panel) => panel.removed) &&
      h.commandItems.every((entry) => entry.removed) &&
      h.settingsScreens.every((entry) => entry.removed) &&
      h.filePanels.every((entry) => entry.removed),
  );
});

test("on Android, PDFs opened in a tab keep Paseo's own panel", () => {
  const h = clientHarness(directory, { "react-native": { Platform: { OS: "android" } } });
  h.load("index.client.tsx").default(h.client)();
  assert.equal(h.filePanels.length, 0);
});

test("on a phone, fishbone Progress opens in Explorer", () => {
  const h = clientHarness(directory, { "react-native": { Platform: { OS: "ios" } } });
  const stop = h.load("index.client.tsx").default(h.client);
  assert.deepEqual(JSON.parse(JSON.stringify(h.panels.map(({ id, locations }) => ({ id, locations })))), [{ id: "fishbone-progress", locations: ["explorer"] }]);
  h.commandItems[0].onSelect({ openPanel: (id: string, options?: object) => h.client.openPanel(id, { workspaceId: "w", ...options }) });
  assert.deepEqual(JSON.parse(JSON.stringify(h.openedPanels)), [{ id: "fishbone-progress", workspaceId: "w", location: "explorer" }]);
  stop();
});

test("the panel polls only once the workspace directory is known and shares one query per workspace", async () => {
  const { QueryClient, QueryObserver } = await import("@tanstack/react-query");
  const h = clientHarness(directory);
  const { dashboardQueryOptions, POLL_MS } = h.load("client/dashboard-query.ts");
  let calls = 0;
  const fetchDashboard = async (input: { workspaceDirectory: string }) => {
    calls++;
    return { configured: false, dashboard: { run: null, tickets: [], workspaceDirectory: input.workspaceDirectory } };
  };
  assert.equal(dashboardQueryOptions(fetchDashboard, "host", "w", null).enabled, false);
  const options = dashboardQueryOptions(fetchDashboard, "host", "w", "/w");
  assert.equal(options.enabled, true);
  assert.equal(options.refetchInterval, POLL_MS);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const first = new QueryObserver(cache, options);
  const second = new QueryObserver(cache, options);
  const stops = [first.subscribe(() => {}), second.subscribe(() => {})];
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
  assert.equal((first.getCurrentResult().data as any)?.dashboard.workspaceDirectory, "/w");
  for (const stop of stops) stop();
  cache.clear();
});

test("an unchanged reply keeps the dashboard the panel already has", async () => {
  const h = clientHarness(directory);
  const { dashboardQueryOptions } = h.load("client/dashboard-query.ts");
  const held = { configured: true, dashboard: {}, panelOpened: true, version: "v1" };
  const sent: Array<{ since?: string }> = [];
  const fetchDashboard = async (input: { since?: string }) => {
    sent.push(input);
    return { unchanged: true, version: "v1" };
  };
  const options = dashboardQueryOptions(fetchDashboard, "host", "w", "/w", () => held);
  assert.equal(await options.queryFn(), held, "the same object, so nothing re-renders");
  assert.equal(sent[0].since, "v1");
});

test("tapping a question reference copies it in the reply format", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { replyPrefix, replyWithChoice } = h.load("client/questions.tsx");
  assert.equal(replyPrefix({ id: "Q7", title: "Row spacing" }), "Q7 (Row spacing): ");
  assert.equal(replyWithChoice({ id: "Q7", title: "Row spacing" }, "B"), "Q7 (Row spacing): B", "an option's Copy button adds its letter");
});

function attentionWith(questions: number, stuck: number, run: { open?: boolean; panelOpened?: boolean } = {}) {
  return { configured: true, questions, stuck, run: run.open ? "ticketsLeft" : "closed", panelOpened: run.panelOpened ?? false };
}

function report(questions: number, stuck: number, run: "closed" | "ticketsLeft" | "ticketsSettled", panelOpened: boolean) {
  return { configured: true, questions, stuck, run, panelOpened };
}

function openRun(panelOpened: boolean, questions = 0) {
  return attentionWith(questions, 0, { open: true, panelOpened });
}

test("one rule decides what the pill shows, its icon, and whether pressing it opens the popover", () => {
  const { pillFor, isIdle } = clientHarness(directory).load("client/pill-state.ts");
  const desktop = { phone: false, running: true };
  const desktopQuiet = { phone: false, running: false };
  const phone = { phone: true, running: true };
  const phoneQuiet = { phone: true, running: false };
  const cases: Array<[string, unknown, { phone: boolean; running: boolean }, unknown]> = [
    ["no progress file", { ...report(2, 1, "ticketsLeft", false), configured: false }, desktop, null],
    ["questions and stuck", report(2, 1, "ticketsLeft", true), desktop, { mode: "attention", label: "2Q · 1 stuck", icon: "stuck" }],
    ["questions only keep the full word", report(12, 0, "ticketsLeft", true), desktop, { mode: "attention", label: "12 questions", icon: "questions" }],
    ["stuck only", report(0, 2, "ticketsLeft", true), desktop, { mode: "attention", label: "2 stuck", icon: "stuck" }],
    ["one question, even after the run closed", report(1, 0, "closed", true), desktop, { mode: "attention", label: "1 question", icon: "questions" }],
    ["a new run's panel never opened, agent working", report(0, 0, "ticketsLeft", false), desktop, { mode: "started", label: "Progress", icon: "working" }],
    [
      "a new run's panel never opened, agent stopped",
      report(0, 0, "ticketsLeft", false),
      desktopQuiet,
      { mode: "started", label: "Progress", icon: "checklist" },
    ],
    ["every ticket settled, agent still running", report(0, 0, "ticketsSettled", false), desktop, { mode: "started", label: "Progress", icon: "checklist" }],
    ["a finished run never nudges", report(0, 0, "closed", false), desktop, null],
    ["panel opened, desktop has Explorer", report(0, 0, "ticketsLeft", true), desktop, null],
    ["panel opened, a phone needs the way in", report(0, 0, "ticketsLeft", true), phone, { mode: "open", label: "Progress", icon: "working" }],
    ["a phone while the agent is stopped", report(0, 0, "ticketsLeft", true), phoneQuiet, { mode: "open", label: "Progress", icon: "checklist" }],
    ["a phone once every ticket is settled", report(0, 0, "ticketsSettled", true), phone, { mode: "open", label: "Progress", icon: "checklist" }],
    ["a phone after the run finished", report(0, 0, "closed", true), phone, null],
  ];
  for (const [name, input, workspace, expected] of cases) {
    assert.deepEqual(JSON.parse(JSON.stringify(pillFor(input, workspace))), expected, name);
  }
  assert.equal(pillFor(undefined, desktop), null, "not read yet");
  assert.equal(isIdle(report(0, 0, "closed", true)), true);
  assert.equal(isIdle(report(0, 0, "ticketsSettled", true)), false, "a settled run isn't finished yet");
  assert.equal(isIdle(report(1, 0, "closed", true)), false, "a question left on a closed run still counts");
});

test("local deliverable paths resolve against the workspace directory", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { absolutePath } = h.load("client/attachments.tsx");
  assert.equal(absolutePath(".scratch/shots", "/repo/"), "/repo/.scratch/shots");
  assert.equal(absolutePath("/tmp/x.png", "/repo"), "/tmp/x.png");
  assert.equal(absolutePath("./", "/repo"), "/repo/");
});

test("a failed request shows the handler's own words, without Paseo's log wrapper", () => {
  const { errorText } = clientHarness(directory).load("client/errors.ts");
  assert.equal(
    errorText(new Error("Request failed: Can't open files on steve-dev requestType=plugin.rpc.invoke.request code=handler_error"), "Could not open it"),
    "Can't open files on steve-dev",
  );
  assert.equal(errorText(new Error("shots/a.png no longer exists."), "Could not open it"), "shots/a.png no longer exists.");
  assert.equal(errorText("not an error", "Could not open it"), "Could not open it");
});

test("the install banner shows until the command is installed and reachable", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { launcherNotice } = h.load("client/launcher.tsx");
  const path = "/Users/s/.local/bin/paseo-progress";
  assert.equal(launcherNotice({ path, state: "missing", onPath: true }).action, "Install command");
  assert.match(
    launcherNotice({ path, state: "missing", onPath: true }).text,
    /isn't installed yet\. Installing adds it at \/Users\/s\/\.local\/bin\/paseo-progress/,
  );
  assert.equal(launcherNotice({ path, state: "outdated", onPath: true }).action, "Update command");
  assert.equal(launcherNotice({ path, state: "foreign", onPath: true }).action, undefined, "never offers to replace another file");
  assert.equal(launcherNotice({ path, state: "current", onPath: true }), null);
  assert.match(launcherNotice({ path, state: "current", onPath: false }).text, /need the full path/);
});

test("the skill banner names the agent folders, without the skill's own folder name", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { skillNotice } = h.load("client/launcher.tsx");
  const notice = skillNotice({ state: "missing", targets: [{ path: "/h/.claude/skills/fishbone-progress", state: "missing" }] });
  assert.match(notice.text, /\/h\/\.claude\/skills/);
  assert.doesNotMatch(notice.text, /skills\/fishbone-progress/);
});

// Orca (#1): with skillshare, the banner says skillshare links it for every agent.
test("with skillshare, the skill banner offers to add it to skillshare", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { skillNotice } = h.load("client/launcher.tsx");
  const path = "/h/.config/skillshare/skills/fishbone-progress";
  const status = (state: string) => ({ state, targets: [{ path, state }], manager: "skillshare" });
  const missing = skillNotice(status("missing"));
  assert.match(missing.text, /skillshare/);
  assert.match(missing.text, /\/h\/\.config\/skillshare\/skills/);
  assert.equal(missing.action, "Install skill");
  assert.match(skillNotice(status("outdated")).text, /syncing/);
  assert.equal(skillNotice(status("outdated")).action, "Update skill");
  assert.match(skillNotice(status("foreign")).text, /skillshare already has/);
  assert.equal(skillNotice(status("foreign")).action, undefined);
  assert.equal(skillNotice(status("current")), null);
});

test("with Paseo tools on, the command banner only offers an optional install; on 0.13 or with tools off it reads as before", () => {
  const h = clientHarness(directory, { "@getpaseo/plugin/client/ui": {} });
  const { launcherNotice, setupNotice } = h.load("client/launcher.tsx");
  const path = "/Users/s/.local/bin/paseo-progress";
  const states = ["missing", "outdated", "foreign", "current"].flatMap((state) => [true, false].map((onPath) => ({ path, state, onPath })));
  for (const status of states) {
    assert.deepEqual(setupNotice(status, "unsupported"), launcherNotice(status), `0.13, ${status.state}`);
    assert.deepEqual(setupNotice(status, "off"), launcherNotice(status), `tools off, ${status.state}`);
  }
  const toolsOn = "Agents record progress with Paseo tools. The paseo-progress command is a fallback for agents without them.";
  assert.deepEqual(plain(setupNotice({ path, state: "missing", onPath: true }, "on")), { text: toolsOn, action: "Install command" });
  assert.deepEqual(plain(setupNotice({ path, state: "outdated", onPath: true }, "on")), { text: toolsOn, action: "Update command" });
  assert.equal(setupNotice({ path, state: "current", onPath: false }, "on"), null, "the command's PATH matters less once agents have tools");
  assert.equal(setupNotice({ path, state: "foreign", onPath: true }, "on"), null);
});

test("app-side code imports no Node modules, which Paseo refuses to bundle into the app", () => {
  const files = ["client", "shared"].flatMap((folder) =>
    readdirSync(join(directory, folder))
      .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
      .map((name) => join(folder, name)),
  );
  const offenders = files.filter((file) => /from\s+["']node:|require\(["']node:/.test(readFileSync(join(directory, file), "utf8")));
  assert.deepEqual(offenders, []);
});
