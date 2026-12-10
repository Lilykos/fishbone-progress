// #307: the server wiring in index.server.ts, behaviourally. src/worker.test.ts
// enumerates the handler names the bundled worker registers, which a handler
// registered to the wrong function would still pass. Here the real
// `contribute` runs against a fake PluginServerContext, and every contract's
// handler is then called with a real (throwaway) worktree behind it: each
// probe's answer or side effect is one only the right function produces, so
// swapping two registrations fails the swapped pair's probes.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, readlink, realpath, writeFile } from "node:fs/promises";
import { join, resolve, delimiter } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import contribute from "../index.server.ts";
import { removeFolder, tempFolder } from "../test-support/cleanup.ts";
import { runCli } from "./cli.ts";
import { pluginRoot } from "./launcher.ts";
import { defaultSkillPaths, skillSource } from "./skill.ts";
import {
  canOpenOnHost,
  dismissWhatsNew,
  getAttention,
  getDashboard,
  getLauncherStatus,
  getRun,
  getSkillStatus,
  getToolsStatus,
  getWhatsNew,
  installLauncher,
  installSkill,
  listFolders,
  listRuns,
  markPanelOpened,
  openDeliverable,
  previewDeliverable,
  readDeliverablePiece,
  readSkill,
  removeSetup,
  setHistoryFolder,
} from "../shared/rpc.ts";
import { questionSettings } from "../shared/settings.ts";
import type { PluginServerContext } from "@getpaseo/plugin/server";

// A throwaway HOME for the whole file: every path a handler can write (the
// launcher, the skill links, the state files) lands under it, never the real
// ~/.local/bin or skill folders.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await tempFolder("fishbone-progress-wiring-home-");
process.env.HOME = HOME;

// A fake `skillshare` that is never there, first on PATH: with it, the skill
// handlers take their agent-folder path deterministically instead of whatever
// this computer happens to have installed.
const FAKE_BIN = await tempFolder("fishbone-progress-wiring-bin-");
await writeFile(join(FAKE_BIN, "skillshare"), "#!/bin/sh\nexit 1\n");
await chmod(join(FAKE_BIN, "skillshare"), 0o755);
const realPath = process.env.PATH ?? "";
process.env.PATH = `${FAKE_BIN}${delimiter}${realPath}`;
test.after(() => {
  process.env.PATH = realPath;
});

type Handler = (input: unknown, context: unknown) => Promise<never>;
// AnyResult: scripted JSON replies are read field by field below; unknown would force a cast at every read.
type AnyResult = Record<string, any>;

function fakeServer(mode: string) {
  const handlers = new Map<object, (input: unknown, context: unknown) => Promise<unknown>>();
  let settingsDef: unknown;
  let listener: ((state: unknown) => void) | undefined;
  const server = {
    handle(contract: { name: string }, handler: Handler) {
      handlers.set(contract, handler as never);
    },
    registerSettings(definition: unknown) {
      settingsDef = definition;
      return {
        read: async () => ({ status: "ready", revision: "1", values: { mode } }),
        subscribe: (cb: (state: unknown) => void) => ((listener = cb), () => {}),
      };
    },
  };
  return {
    server: server as unknown as PluginServerContext,
    handlers,
    settingsDef: () => settingsDef,
    subscribed: () => listener !== undefined,
  };
}

const CONTRACTS = [
  getDashboard,
  getAttention,
  markPanelOpened,
  getLauncherStatus,
  installLauncher,
  openDeliverable,
  canOpenOnHost,
  previewDeliverable,
  readDeliverablePiece,
  getSkillStatus,
  installSkill,
  removeSetup,
  readSkill,
  listFolders,
  setHistoryFolder,
  listRuns,
  getRun,
  getToolsStatus,
  getWhatsNew,
  dismissWhatsNew,
];

async function cli(cwd: string, ...argv: string[]) {
  const out: string[] = [];
  const code = await runCli(argv, { cwd, out: (line) => out.push(line) });
  assert.equal(code, 0, `${argv.join(" ")}\n${out.join("\n")}`);
}

// A worktree with a finished setup: a run, a ticket, an open question and
// three deliverables (an image, a binary, a video) to probe with.
async function worktree(t: test.TestContext) {
  const root = await realpath(await tempFolder("fishbone-progress-wiring-wt-"));
  t.after(() => removeFolder(root));
  await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", "init", "-q"], { cwd: root });
  for (const folder of ["reports", "shots", "clips"]) await mkdir(join(root, folder));
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const clip = Buffer.alloc(100, 7);
  await writeFile(join(root, "shots", "home.PNG"), png);
  await writeFile(join(root, "shots", "data.bin"), "x");
  await writeFile(join(root, "clips", "demo.mp4"), clip);
  await writeFile(join(root, "reports", "review.md"), "# Review\n");
  await cli(root, "start", "Wiring run");
  await cli(root, "ticket", "add", "Wiring ticket", "--points", "2");
  await cli(root, "question", "ask", "Format", "CSV or JSON?", "--option", "A=CSV | A file", "--option", "B=JSON | A file", "--recommend", "A");
  await cli(root, "deliverable", "add", "Home", "shots/home.PNG");
  await cli(root, "deliverable", "add", "Data", "shots/data.bin");
  await cli(root, "deliverable", "add", "Clip", "clips/demo.mp4");
  return { root, png, clip };
}

test("every registered handler routes to its own function", async (t) => {
  const { root, png, clip } = await worktree(t);
  const fake = fakeServer("stop");
  const stop = contribute(fake.server);
  assert.equal(typeof stop, "function", "contribute returns the question-mode mirror's stop");
  const call = (contract: object) => {
    const handler = fake.handlers.get(contract);
    assert.ok(handler, `${(contract as { name: string }).name} is registered`);
    return (input: unknown = {}) => handler(input, {});
  };
  const input = { workspaceId: "w1", workspaceDirectory: root };
  const launcherPath = join(HOME, ".local", "bin", "fishbone-progress");
  const skillPaths = [".agents", ".claude", ".codex"].map((folder) => join(HOME, folder, "skills", "fishbone-progress"));
  assert.deepEqual(defaultSkillPaths(HOME), skillPaths, "the three agent skill folders this test expects");

  // Registration itself: exactly the twenty contracts, by identity, so a
  // missing, extra or duplicated registration is named before behaviour.
  assert.equal(fake.handlers.size, CONTRACTS.length, "no handler is registered twice or left out");
  for (const contract of CONTRACTS) assert.ok(fake.handlers.has(contract), `${contract.name} is registered`);

  // The no-workspace handlers, each with its own unmistakable answer.
  assert.deepEqual(await call(getToolsStatus)(), { state: "unsupported" });
  assert.deepEqual(await call(canOpenOnHost)(input), { canOpen: process.platform === "darwin" || process.platform === "win32" });
  assert.deepEqual(await call(getLauncherStatus)(), { path: launcherPath, state: "missing", onPath: false });
  assert.deepEqual(await call(getSkillStatus)(), {
    state: "missing",
    targets: skillPaths.map((path) => ({ path, state: "missing" })),
  });
  const skill = (await call(readSkill)()) as AnyResult;
  assert.match(skill.description, /^Keep the fishbone Progress dashboard/, "the skill's own frontmatter description");
  assert.match(skill.markdown, /^# fishbone Progress/, "the skill text without its frontmatter");

  // What's new for a computer that has used this before: this version's notes.
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  const whatsNew = (await call(getWhatsNew)()) as AnyResult;
  assert.equal(whatsNew.version, pkg.version);
  assert.equal(whatsNew.releases[0].version, pkg.version);
  assert.ok(whatsNew.headline.length > 0, "and a headline from its first note");

  // The folder picker lists the worktree's own folders, sorted, `.git` aside.
  assert.deepEqual(await call(listFolders)({ ...input, folder: "" }), { folder: "", folders: ["clips", "reports", "shots"] });

  // The dashboard, then its unchanged answer to the version it just handed out.
  const dashboard = (await call(getDashboard)(input)) as AnyResult;
  assert.equal(dashboard.configured, true);
  assert.equal(dashboard.dashboard.run.title, "Wiring run");
  assert.equal(dashboard.dashboard.questions.open.length, 1);
  assert.equal(dashboard.panelOpened, false);
  assert.equal(dashboard.root, root);
  assert.match(dashboard.file, /^~.*progress\.jsonl$/);
  assert.equal(typeof dashboard.version, "string");
  assert.deepEqual(await call(getDashboard)({ ...input, since: dashboard.version }), { unchanged: true, version: dashboard.version });

  // Attention is the small poll: one open question, a ticket still to settle.
  assert.deepEqual(await call(getAttention)(input), { configured: true, questions: 1, stuck: 0, run: "ticketsLeft", panelOpened: false });

  // Earlier runs: the list names this run, and opening it reads it back;
  // a run that is not there is refused in the run view's own words.
  const runs = (await call(listRuns)(input)) as AnyResult;
  assert.equal(runs.configured, true);
  assert.equal(runs.truncated, false);
  assert.equal(runs.runs.length, 1);
  assert.equal(runs.runs[0].title, "Wiring run");
  const run = (await call(getRun)({ ...input, runId: runs.runs[0].id })) as AnyResult;
  assert.equal(run.run.title, "Wiring run");
  assert.equal(run.dashboard.run.title, "Wiring run");
  assert.deepEqual(run.files, [
    { id: "D3", state: "present" },
    { id: "D2", state: "present" },
    { id: "D1", state: "present" },
  ]);
  await assert.rejects(call(getRun)({ ...input, runId: 999999 }), /That run isn't in this worktree's progress file any more\./);

  // Deliverables: the preview shows the image, the piece serves the video's
  // bytes, and opening the binary is refused in the host-open words — three
  // answers no two of these handlers share.
  assert.deepEqual(await call(previewDeliverable)({ ...input, ref: "D1" }), {
    kind: "image",
    dataUri: `data:image/png;base64,${png.toString("base64")}`,
    bytes: png.length,
    path: await realpath(join(root, "shots/home.PNG")),
  });
  await assert.rejects(call(openDeliverable)({ ...input, ref: "D2" }), /opens only images, video, audio, PDFs and text files, not shots\/data\.bin/);
  assert.deepEqual(await call(readDeliverablePiece)({ ...input, ref: "D3", offset: 0 }), { data: clip.toString("base64"), bytes: clip.length });
  assert.deepEqual(await call(previewDeliverable)({ ...input, ref: "D3" }), {
    kind: "video",
    mimeType: "video/mp4",
    bytes: clip.length,
    path: await realpath(join(root, "clips/demo.mp4")),
  });

  // Opening the panel is recorded, and the next attention poll says so.
  assert.deepEqual(await call(markPanelOpened)(input), {});
  assert.deepEqual(await call(getAttention)(input), { configured: true, questions: 1, stuck: 0, run: "ticketsLeft", panelOpened: true });

  // Historyfolder off is its own answer, with nothing saved anywhere.
  assert.deepEqual(await call(setHistoryFolder)({ ...input, folder: null }), { savedTo: null });

  // Installs write under the throwaway HOME and answer `current` — a status
  // handler swapped for either of them would answer `missing` and write nothing.
  assert.deepEqual(await call(installLauncher)(), { path: launcherPath, state: "current", onPath: false });
  assert.match(await readFile(launcherPath, "utf8"), /Written by the fishbone-progress Orca plugin/);
  assert.deepEqual(await call(installSkill)(), { state: "current", targets: skillPaths.map((path) => ({ path, state: "current" })) });
  for (const path of skillPaths) {
    assert.equal(resolve(join(path, ".."), await readlink(path)), skillSource(pluginRoot()), `${path} links at this plugin's skill`);
  }

  // Remove takes back exactly what Install wrote, and says what is left.
  assert.deepEqual(await call(removeSetup)(), {
    launcher: { path: launcherPath, state: "missing", onPath: false },
    skill: { state: "missing", targets: skillPaths.map((path) => ({ path, state: "missing" })) },
    removed: [launcherPath, ...skillPaths],
  });
  assert.equal(existsSync(launcherPath), false, "the launcher file is gone");
  for (const path of skillPaths) assert.equal(existsSync(path), false, `${path} is gone`);

  // Dismissing what's new records the version seen, after which the get has
  // nothing to show: the pair cannot be swapped without failing both.
  assert.deepEqual(await call(dismissWhatsNew)({ version: "9.9.9" }), {});
  assert.deepEqual(JSON.parse(await readFile(join(HOME, ".local", "state", "fishbone-progress", "whats-new.json"), "utf8")), { seen: "9.9.9" });
  assert.equal(await call(getWhatsNew)(), null);
});

test("contribute registers the question settings, mirrors the mode, and stop removes the mirror", async () => {
  const fake = fakeServer("keep-building");
  const stop = contribute(fake.server);
  assert.equal(fake.settingsDef(), questionSettings, "the registered definition is the questions settings object itself");
  assert.ok(fake.subscribed(), "the mirror subscribes to setting changes");
  assert.equal(typeof stop, "function");
  const mirror = join(HOME, ".local", "state", "fishbone-progress", "settings.json");
  const deadline = Date.now() + 5_000;
  let mode: unknown;
  while (Date.now() < deadline) {
    mode = JSON.parse(await readFile(mirror, "utf8").catch(() => "{}")).questionMode;
    if (mode === "keep-building") break;
    await new Promise((resolvePause) => setTimeout(resolvePause, 10));
  }
  assert.equal(mode, "keep-building", "the mirror file carries the setting's mode");
  await (stop as () => Promise<void>)();
  assert.equal(existsSync(mirror), false, "stopping deletes the mirror, so agents fall back to the default");
});
