// #282: an installed copy of the plugin, laid out as Orca lays it out on the owner's
// Mac (test-support/orca-install.ts): plugins/<key>/<hash>/ plus a `current` FILE.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { HASH, installCopy, keyFolder, removeCopy, setCurrent } from "../test-support/orca-install.ts";
import { installLauncher, launcherPluginDirectory, launcherScript, launcherStatus } from "./launcher.ts";
import { defaultSkillPaths, installSkill, readSkill, relinkSkill, skillStatus } from "./skill.ts";
import { readRelease } from "./whats-new.ts";

const run = promisify(execFile);

// The launcher's environment without the development override.
const { FISHBONE_PROGRESS_PLUGIN_DIR: _override, ...env } = process.env;

async function tempHome(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-installed-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test("the launcher Orca's install writes runs the copy `current` names, and still runs it after an update", async (t) => {
  const home = await tempHome(t);
  const launcher = join(home, "bin", "fishbone-progress");
  await installCopy(home, HASH.a);
  await setCurrent(home, HASH.a);
  const directory = launcherPluginDirectory(join(keyFolder(home), HASH.a));
  assert.equal(directory, keyFolder(home), "the launcher names the plugin's folder, not one version");
  assert.equal(await installLauncher(launcher, "darwin", directory), true);
  assert.equal((await launcherStatus(launcher, "", "darwin", directory)).state, "current");
  const first = await run(process.execPath, [launcher, "--help"], { env });
  assert.equal(first.stdout.trim(), JSON.stringify({ copy: HASH.a, args: ["--help"] }));

  // An update: a new version folder, `current` rewritten, the old folder deleted.
  await installCopy(home, HASH.b, { version: "1.0.3" });
  await setCurrent(home, HASH.b);
  await removeCopy(home, HASH.a);
  assert.equal((await launcherStatus(launcher, "", "darwin", directory)).state, "current", "the launcher file is the same after an update, so the panel shows it current");
  assert.equal(await installLauncher(launcher, "darwin", directory), false, "nothing to rewrite");
  const second = await run(process.execPath, [launcher, "--help"], { env });
  assert.equal(second.stdout.trim(), JSON.stringify({ copy: HASH.b, args: ["--help"] }), "the same launcher file runs the new copy");
});

test("the launcher text names the plugin folder, so every version of the copy gets the same text", () => {
  const home = "/Users/j/Library/Application Support/orca";
  assert.equal(
    launcherScript(launcherPluginDirectory(join(home, "plugins", "lilykos.fishbone-progress", HASH.a)), "fishbone-progress"),
    launcherScript(launcherPluginDirectory(join(home, "plugins", "lilykos.fishbone-progress", HASH.b)), "fishbone-progress"),
  );
});

test("a launcher whose `current` names a copy that is gone says where it looked", async (t) => {
  const home = await tempHome(t);
  const launcher = join(home, "bin", "fishbone-progress");
  await installCopy(home, HASH.a);
  await setCurrent(home, HASH.a);
  await installLauncher(launcher, "darwin", keyFolder(home));
  await setCurrent(home, HASH.c);
  const failure = await run(process.execPath, [launcher, "--help"], { env }).then(
    () => assert.fail("the launcher should fail"),
    (error: { code: number; stderr: string }) => error,
  );
  assert.equal(failure.code, 1);
  assert.match(failure.stderr, new RegExp(`isn't installed in Orca any more \\(looked in .*${HASH.c}\\)`));
});

test("a `current` that doesn't hold a content hash never runs another folder's command", async (t) => {
  const home = await tempHome(t);
  const launcher = join(home, "bin", "fishbone-progress");
  // A sibling folder with a working command, which a path in `current` must not reach.
  await mkdir(join(home, "plugins", "other", "dist", "server"), { recursive: true });
  await writeFile(join(home, "plugins", "other", "dist", "server", "cli.js"), `console.log("wrong copy");\n`);
  await installCopy(home, HASH.a);
  await installLauncher(launcher, "darwin", keyFolder(home));
  await writeFile(join(keyFolder(home), "current"), "../other");
  const failure = await run(process.execPath, [launcher, "--help"], { env }).then(
    () => assert.fail("the launcher should not run another folder's command"),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
  assert.equal(failure.code, 1);
  assert.equal(failure.stdout, "", "the other folder's command did not run");
  assert.match(failure.stderr, new RegExp(`isn't installed in Orca any more \\(looked in ${keyFolder(home).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`));
});

test("a `current` file with a trailing newline or spaces around the hash runs the copy", async (t) => {
  const home = await tempHome(t);
  const launcher = join(home, "bin", "fishbone-progress");
  await installCopy(home, HASH.a);
  await installLauncher(launcher, "darwin", keyFolder(home));
  for (const content of [`${HASH.a}\n`, `  ${HASH.a} \r\n`]) {
    await writeFile(join(keyFolder(home), "current"), content);
    const { stdout } = await run(process.execPath, [launcher, "--help"], { env });
    assert.equal(stdout.trim(), JSON.stringify({ copy: HASH.a, args: ["--help"] }), `current holding ${JSON.stringify(content)}`);
  }
});

test("a `current` folder is taken as the copy itself, for layouts Orca doesn't make", async (t) => {
  // Orca never makes `current` a folder (#282). It is a folder here on purpose: a
  // folder named current is kept as the copy so that other layouts keep working.
  const home = await tempHome(t);
  const launcher = join(home, "bin", "fishbone-progress");
  await mkdir(join(keyFolder(home), "current", "dist", "server"), { recursive: true });
  await writeFile(join(keyFolder(home), "current", "dist", "server", "cli.js"), `console.log("folder copy");\n`);
  await installLauncher(launcher, "darwin", keyFolder(home));
  assert.equal((await run(process.execPath, [launcher], { env })).stdout.trim(), "folder copy");
});

test("Install skill links resolve to the installed copy's SKILL.md, and follow an update after the old copy is deleted", async (t) => {
  const home = await tempHome(t);
  const paths = defaultSkillPaths(home);
  const first = await installCopy(home, HASH.a, { skill: "first" });
  await setCurrent(home, HASH.a);
  assert.equal(await installSkill(paths, first), true);
  for (const path of paths) assert.match(await readFile(join(path, "SKILL.md"), "utf8"), /# Skill first/);

  await installCopy(home, HASH.b, { version: "1.0.3", skill: "second" });
  await setCurrent(home, HASH.b);
  await removeCopy(home, HASH.a);
  const next = join(keyFolder(home), HASH.b);
  assert.equal((await skillStatus(paths, next)).state, "outdated", "the links name a deleted copy of this plugin");
  assert.equal(await relinkSkill(paths, next), true);
  assert.equal((await skillStatus(paths, next)).state, "current");
  for (const path of paths) assert.match(await readFile(join(path, "SKILL.md"), "utf8"), /# Skill second/);
});

test("reading the skill and the release notes works from an installed copy", async (t) => {
  const home = await tempHome(t);
  const copy = await installCopy(home, HASH.a, { version: "1.0.3" });
  const skill = await readSkill(copy);
  assert.equal(skill.description, "Installed copy 1.0.3");
  assert.match(skill.markdown, /^# Skill first\n/);
  const release = await readRelease(copy);
  assert.equal(release.version, "1.0.3");
  assert.match(release.readme ?? "", /\*\*Installed copy\.\*\* Version 1\.0\.3\./);
});
