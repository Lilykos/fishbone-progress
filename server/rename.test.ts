// Fishbone Progress: the command and the skill are `fishbone-progress`, their only name.
// Their earlier names, `tidemark` and `orca-progress` (before #252), are retired: nothing
// answers to them, and the panel's Update command and Install skill remove the launchers
// and skill links this plugin left under them, never anything someone else put there.
// Every test builds its own HOME; nothing here reaches the real global folders.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { dashboardFromEnv, programName, runCli } from "./cli.ts";
import { COMMAND_NAME, defaultLauncherPath, installLaunchers, launcherScript, launcherStatus, RETIRED_COMMAND_NAMES, retiredLauncherPaths } from "./launcher.ts";
import { defaultSkillPaths, installSkill, isLegacyLink, legacySkillPaths, removeLegacyLinks, SKILL_NAME, skillSource, skillStatus } from "./skill.ts";

const PLUGIN = fileURLToPath(new URL("..", import.meta.url));

async function home(t: TestContext): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-rename-home-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// A launcher an earlier version wrote under a retired name. 1.0.0 wrote orca-progress
// while the plugin's id was "progress"; later versions wrote tidemark.
function retiredLauncher(name: string, directory: string): string {
  const script = launcherScript(directory, name);
  return name === "orca-progress" ? script.replace("Written by the tidemark Orca plugin", "Written by the progress Orca plugin") : script;
}

test("the command and the skill are fishbone-progress, with no second name", async () => {
  assert.equal(COMMAND_NAME, "fishbone-progress");
  assert.equal(SKILL_NAME, "fishbone-progress");
  assert.equal(programName(), "fishbone-progress");
  assert.deepEqual([...RETIRED_COMMAND_NAMES], ["tidemark", "orca-progress"]);
  const lines: string[] = [];
  await runCli(["--help"], { cwd: tmpdir(), out: (line) => lines.push(line) });
  assert.match(lines.join("\n"), /^Usage: fishbone-progress <command>/);
  const pkg = JSON.parse(await readFile(join(PLUGIN, "package.json"), "utf8")) as { bin: Record<string, string> };
  assert.deepEqual(Object.keys(pkg.bin), ["fishbone-progress"], "the package installs only the current name");
  assert.ok(existsSync(join(PLUGIN, "skills", "fishbone-progress", "SKILL.md")));
  assert.equal(existsSync(join(PLUGIN, "skills", "tidemark")), false);
  assert.match(await readFile(join(PLUGIN, "skills", "fishbone-progress", "SKILL.md"), "utf8"), /^---\nname: fishbone-progress\n/);
});

test("the retired variables are not read: TIDEMARK_* and ORCA_PROGRESS_* name nothing", () => {
  assert.equal(dashboardFromEnv({ TIDEMARK_DASHBOARD: "/x", ORCA_PROGRESS_DASHBOARD: "/y" }), undefined);
  assert.equal(dashboardFromEnv({ FISHBONE_PROGRESS_DASHBOARD: "/z" }), "/z");
  const script = launcherScript("/plugin");
  assert.match(script, /FISHBONE_PROGRESS_PLUGIN_DIR/);
  assert.doesNotMatch(script, /TIDEMARK_|ORCA_PROGRESS_/);
});

test("a fresh Install command writes fishbone-progress only", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  assert.equal(path, join(where, ".local", "bin", "fishbone-progress"));
  assert.equal((await launcherStatus(path, "", "darwin")).state, "missing");
  assert.equal(await installLaunchers(path, "darwin"), true);
  assert.equal(existsSync(path), true);
  for (const retired of retiredLauncherPaths(path)) assert.equal(existsSync(retired), false, `nothing is written under ${basename(retired)}`);
  assert.deepEqual(await launcherStatus(path, "", "darwin"), { path, state: "current", onPath: false });
});

for (const name of RETIRED_COMMAND_NAMES) {
  test(`a ${name} launcher this plugin wrote shows as outdated, and Update command writes fishbone-progress and removes it`, async (t) => {
    const where = await home(t);
    const path = defaultLauncherPath(where);
    const retired = join(dirname(path), name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(retired, retiredLauncher(name, join(where, "orca", "plugins", "local.tidemark", "current")), { mode: 0o755 });
    assert.equal((await launcherStatus(path, "", "darwin")).state, "outdated", "the panel offers Update command");
    assert.equal(await installLaunchers(path, "darwin"), true);
    assert.equal(existsSync(retired), false, `${name} is gone`);
    assert.equal(existsSync(path), true);
    assert.deepEqual(await launcherStatus(path, "", "darwin"), { path, state: "current", onPath: false });
    assert.equal(await installLaunchers(path, "darwin"), false, "a second press finds nothing to do");
  });
}

test("on Windows the retired launchers' .cmd files go too", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  const retired = join(dirname(path), "tidemark");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(retired, retiredLauncher("tidemark", "C:\\plugins\\local.tidemark\\current"));
  await writeFile(`${retired}.cmd`, "@echo off\r\nrem Written by the tidemark Orca plugin. Lets PowerShell and cmd run tidemark.\r\n");
  await installLaunchers(path, "win32");
  assert.equal(existsSync(retired), false);
  assert.equal(existsSync(`${retired}.cmd`), false);
  assert.equal(existsSync(`${path}.cmd`), true, "the current name gets its own .cmd");
});

test("someone else's tidemark or orca-progress is never touched, and doesn't make the command look outdated", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  await mkdir(dirname(path), { recursive: true });
  for (const name of RETIRED_COMMAND_NAMES) await writeFile(join(dirname(path), name), `#!/bin/sh\necho ${name} is mine\n`);
  await installLaunchers(path, "darwin");
  for (const name of RETIRED_COMMAND_NAMES) assert.equal(await readFile(join(dirname(path), name), "utf8"), `#!/bin/sh\necho ${name} is mine\n`);
  assert.equal((await launcherStatus(path, "", "darwin")).state, "current");
});

test("the launcher runs the command under its one name", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  await installLaunchers(path, "darwin");
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where, FISHBONE_PROGRESS_PLUGIN_DIR: PLUGIN };
  const help = (await promisify(execFile)(process.execPath, [path, "--help"], { env, cwd: where })).stdout;
  assert.match(help, /^Usage: fishbone-progress /);
});

test("a launcher whose plugin copy is gone says to install the command again from the Fishbone Progress panel", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, launcherScript(join(where, "gone")));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where };
  delete env.FISHBONE_PROGRESS_PLUGIN_DIR;
  await assert.rejects(promisify(execFile)(process.execPath, [path, "show"], { env, cwd: where }), /Install the command again from the Fishbone Progress panel/);
});

// The skill: links an earlier version left under a retired name.
async function retiredSkill(where: string, name: string, plugin: string) {
  const at = legacySkillPaths(where).find((path) => basename(path) === name)!;
  await mkdir(dirname(at), { recursive: true });
  await symlink(join(plugin, "skills", name), at);
  return at;
}

test("the skill's retired paths are tidemark and orca-progress in each agent folder", async (t) => {
  const where = await home(t);
  const paths = legacySkillPaths(where);
  assert.equal(paths.length, 6);
  for (const folder of [".agents", ".claude", ".codex"]) {
    for (const name of ["tidemark", "orca-progress"]) assert.ok(paths.includes(join(where, folder, "skills", name)), `${folder}/skills/${name}`);
  }
});

for (const [name, id] of [["tidemark", "tidemark"], ["orca-progress", "progress"]] as const) {
  test(`an old ${name} skill link is this plugin's: Install skill links fishbone-progress and removes it`, async (t) => {
    const where = await home(t);
    // The copy Orca ran when the skill had that name, with its manifest still there.
    const old = join(where, "orca", "plugins", `local.${id}`, "current");
    await mkdir(join(old, "skills", name), { recursive: true });
    await writeFile(join(old, "orca-plugin.json"), JSON.stringify({ id }));
    const link = await retiredSkill(where, name, old);
    const status = await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where));
    assert.equal(status.state, "missing", "the panel offers Install skill");
    assert.deepEqual(status.targets.at(-1), { path: link, state: "outdated" });
    await installSkill(defaultSkillPaths(where), PLUGIN);
    assert.equal(await removeLegacyLinks(legacySkillPaths(where), PLUGIN), true);
    assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined, "the old link is gone");
    assert.equal(await readlink(defaultSkillPaths(where)[0]), skillSource(PLUGIN));
    assert.equal((await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where))).state, "current");
  });
}

test("a tidemark link whose plugin copy Orca already removed is still recognized as this plugin's", async (t) => {
  const where = await home(t);
  const link = await retiredSkill(where, "tidemark", join(where, "orca", "plugins", "local.tidemark", "current"));
  assert.equal(await isLegacyLink(link, PLUGIN), true);
  await installSkill(defaultSkillPaths(where), PLUGIN);
  const status = await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where));
  assert.equal(status.state, "outdated", "with fishbone-progress linked, the old link alone still asks for Update skill");
  await removeLegacyLinks(legacySkillPaths(where), PLUGIN);
  assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined);
});

test("a tidemark or orca-progress skill that isn't this plugin's, and Paseo's links, are never removed", async (t) => {
  const where = await home(t);
  const own = join(where, ".agents", "skills", "tidemark");
  await mkdir(own, { recursive: true });
  await writeFile(join(own, "SKILL.md"), "mine\n");
  const elsewhere = join(where, "tools", "skills", "orca-progress");
  await mkdir(elsewhere, { recursive: true });
  const claude = join(where, ".claude", "skills", "orca-progress");
  await mkdir(dirname(claude), { recursive: true });
  await symlink(elsewhere, claude);
  const paseo = join(where, ".claude", "skills", "paseo-progress");
  await symlink(join(where, ".paseo", "plugins", "progress", "x", "skills", "paseo-progress"), paseo);
  assert.equal(await removeLegacyLinks([own, claude, paseo], PLUGIN), false);
  assert.equal(await readFile(join(own, "SKILL.md"), "utf8"), "mine\n");
  assert.equal(await readlink(claude), elsewhere);
  assert.ok(lstatSync(paseo).isSymbolicLink());
});

// Review of #263: only a dangling link into this plugin's own Orca folder is taken as
// ours; another plugin's folder, or another skill's name, is not.
test("a dangling retired-name link into another plugin's folder, or to another skill, is left alone", async (t) => {
  const where = await home(t);
  const agents = join(where, ".agents", "skills", "tidemark");
  const claude = join(where, ".claude", "skills", "tidemark");
  const codex = join(where, ".codex", "skills", "orca-progress");
  for (const path of [agents, claude, codex]) await mkdir(dirname(path), { recursive: true });
  const plugins = join(where, "orca", "plugins");
  await symlink(join(plugins, "someone.else", "current", "skills", "tidemark"), agents);
  await symlink(join(plugins, "local.tidemark", "current", "skills", "paseo-progress"), claude);
  await symlink(join(plugins, "lilykos.tidemark", "current", "skills", "orca-progress"), codex);
  assert.equal(await isLegacyLink(agents, PLUGIN), false, "another plugin's folder");
  assert.equal(await isLegacyLink(claude, PLUGIN), false, "another skill's name");
  assert.equal(await isLegacyLink(codex, PLUGIN), true, "this plugin's installed folder, by its id");
  await removeLegacyLinks([agents, claude, codex], PLUGIN);
  assert.ok(lstatSync(agents).isSymbolicLink() && lstatSync(claude).isSymbolicLink());
  assert.equal(lstatSync(codex, { throwIfNoEntry: false }), undefined);
});
