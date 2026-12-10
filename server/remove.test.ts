// #291: the directory's review asks for a removal path wherever Install writes
// outside the plugin, the command in PATH and the agent skill links, and for
// that path to leave everything else alone.
import assert from "node:assert/strict";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { HASH, installCopy, setCurrent } from "../test-support/orca-install.ts";
import { defaultLauncherPath, installLauncher, launcherStatus, removeLauncher } from "./launcher.ts";
import { removeSetup } from "./remove.ts";
import { defaultSkillPaths, installSkill, removeSkill, skillSource, skillStatus } from "./skill.ts";
import { installWithSkillshare, removeWithSkillshare, skillshareStatus, type SkillshareRun } from "./skillshare.ts";

async function tempHome(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-remove-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

// A checkout of the plugin, the way a development folder looks.
async function tempPlugin(_t: TestContext, home: string) {
  const directory = join(home, "checkout");
  await mkdir(join(directory, "skills", "fishbone-progress"), { recursive: true });
  await writeFile(join(directory, "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  await writeFile(join(directory, "skills", "fishbone-progress", "SKILL.md"), "---\nname: fishbone-progress\n---\n# Skill\n");
  return directory;
}

// A stand-in for the skillshare CLI with a real source folder, as in
// server/skillshare.test.ts: install copies, list reports the recorded source,
// uninstall drops the skill the way skillshare moves it to its trash.
async function fakeSkillshare(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-remove-skillshare-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const source = join(home, "skillshare", "skills");
  await mkdir(source, { recursive: true });
  const entries = new Map<string, string>();
  const calls: string[][] = [];
  const run: SkillshareRun = async (args) => {
    calls.push(args);
    const [command, ...rest] = args;
    if (command === "status") return { code: 0, stdout: JSON.stringify({ source: { path: source } }), stderr: "" };
    if (command === "list") return { code: 0, stdout: JSON.stringify([...entries].map(([name, from]) => ({ name, source: from }))), stderr: "" };
    if (command === "diff") return { code: 0, stdout: JSON.stringify({ targets: [] }), stderr: "" };
    if (command === "install") {
      const from = rest[0]!;
      const name = rest[rest.indexOf("--name") + 1]!;
      await rm(join(source, name), { recursive: true, force: true });
      await cp(from, join(source, name), { recursive: true });
      entries.set(name, from);
      return { code: 0, stdout: "{}", stderr: "" };
    }
    if (command === "uninstall") {
      entries.delete(rest[0]!);
      await rm(join(source, rest[0]!), { recursive: true, force: true });
      return { code: 0, stdout: "{}", stderr: "" };
    }
    if (command === "sync") return { code: 0, stdout: "{}", stderr: "" };
    return { code: 1, stdout: "", stderr: `unknown ${command}` };
  };
  const plugin = await installCopy(home, HASH.a);
  await setCurrent(home, HASH.a);
  await writeFile(join(skillSource(plugin), "SKILL.md"), "---\nname: fishbone-progress\n---\nv1\n");
  return { home, source, entries, calls, run, plugin };
}

test("Remove deletes the command it installed, and leaves another tool's file where it is", async (t) => {
  const home = await tempHome(t);
  const path = defaultLauncherPath(home);
  await installLauncher(path, "darwin");
  assert.deepEqual(await removeLauncher(path, "darwin"), { removed: [path], kept: [] });
  assert.equal((await launcherStatus(path, "", "darwin")).state, "missing");
  await assert.rejects(lstat(path), "the launcher is gone");

  const theirs = join(home, "bin", "fishbone-progress");
  await mkdir(dirname(theirs), { recursive: true });
  await writeFile(theirs, "#!/bin/sh\necho mine\n");
  assert.deepEqual(await removeLauncher(theirs, "darwin"), { removed: [], kept: [theirs] }, "a file this plugin didn't write is reported, not removed");
  assert.equal(await readFile(theirs, "utf8"), "#!/bin/sh\necho mine\n");
});

test("on Windows Remove takes the launcher's .cmd with it", async (t) => {
  const home = await tempHome(t);
  const path = defaultLauncherPath(home);
  await installLauncher(path, "win32");
  assert.deepEqual(await removeLauncher(path, "win32"), { removed: [path, `${path}.cmd`], kept: [] });
  assert.equal((await launcherStatus(path, "", "win32")).state, "missing");
});

test("Remove unlinks only the skill folders this plugin linked", async (t) => {
  const home = await tempHome(t);
  const plugin = await tempPlugin(t, home);
  const paths = defaultSkillPaths(home);
  await installSkill(paths, plugin);
  // Another tool's own fishbone-progress skill: not this plugin's to remove.
  const theirs = join(home, ".config", "other-agent", "skills");
  const foreign = join(theirs, "fishbone-progress");
  await mkdir(foreign, { recursive: true });
  await writeFile(join(foreign, "SKILL.md"), "theirs\n");

  const removal = await removeSkill([...paths, foreign], plugin);
  assert.deepEqual(removal.removed, paths, "the three links this plugin made are gone");
  assert.deepEqual(removal.kept, [foreign], "the other tool's skill stays");
  assert.equal(await readFile(join(foreign, "SKILL.md"), "utf8"), "theirs\n");
  assert.deepEqual(await skillStatus(paths, plugin), { state: "missing", targets: paths.map((path) => ({ path, state: "missing" })) });
  assert.deepEqual(await removeSkill(paths, plugin), { removed: [], kept: [] }, "nothing left to remove");
});

test("Remove takes the skill out of skillshare's source, and syncs it away", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  assert.ok(s.entries.has("fishbone-progress"));

  const removal = await removeWithSkillshare(s.plugin, s.run);
  assert.deepEqual(removal.removed, [join(s.source, "fishbone-progress")], "the source copy this plugin installed is gone");
  assert.ok(!s.entries.has("fishbone-progress"), "skillshare no longer records it");
  assert.ok(s.calls.some(([command]) => command === "uninstall"), "removed through skillshare's own CLI, never its files");
  assert.ok(s.calls.some(([command]) => command === "sync"), "and synced, so the agents skillshare manages lose it");
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "missing");
});

test("Remove leaves a skill someone else put in skillshare", async (t) => {
  const s = await fakeSkillshare(t);
  const theirs = join(s.home, "theirs", "fishbone-progress");
  await mkdir(theirs, { recursive: true });
  await writeFile(join(theirs, "SKILL.md"), "theirs\n");
  await cp(theirs, join(s.source, "fishbone-progress"), { recursive: true });
  s.entries.set("fishbone-progress", theirs);

  assert.deepEqual(await removeWithSkillshare(s.plugin, s.run), { removed: [], kept: [join(s.source, "fishbone-progress")] });
  assert.equal(await readFile(join(s.source, "fishbone-progress", "SKILL.md"), "utf8"), "theirs\n");
  assert.ok(!s.calls.some(([command]) => command === "uninstall"), "another tool's install is not uninstalled");
});

test("one Remove takes the command and the skill, and a second finds nothing to do", async (t) => {
  const s = await fakeSkillshare(t);
  const launcher = defaultLauncherPath(s.home);
  await installLauncher(launcher, "darwin");
  await installWithSkillshare(s.plugin, s.run);

  const first = await removeSetup({ home: s.home, platform: "darwin", pluginDirectory: s.plugin, run: s.run });
  assert.deepEqual(first.launcher, { removed: [launcher], kept: [] });
  assert.deepEqual(first.skill, { removed: [join(s.source, "fishbone-progress")], kept: [] });

  const second = await removeSetup({ home: s.home, platform: "darwin", pluginDirectory: s.plugin, run: s.run });
  assert.deepEqual(second.launcher, { removed: [], kept: [] }, "the command is already gone");
  assert.deepEqual(second.skill, { removed: [], kept: [] }, "and so is the skill");
});

test("without skillshare, one Remove takes the agent folders' links and leaves the rest", async (t) => {
  const home = await tempHome(t);
  const plugin = await tempPlugin(t, home);
  const paths = defaultSkillPaths(home);
  await installSkill(paths, plugin);
  await installLauncher(defaultLauncherPath(home), "darwin");
  const missing: SkillshareRun = async () => ({ code: -1, stdout: "", stderr: "spawn skillshare ENOENT" });

  const removal = await removeSetup({ home, platform: "darwin", pluginDirectory: plugin, run: missing });
  assert.deepEqual(removal.launcher.removed, [defaultLauncherPath(home)]);
  assert.deepEqual(removal.skill.removed, paths);
});
