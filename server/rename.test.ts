// #252: Progress for Orca is now Tidemark. The command is `tidemark` and
// `orca-progress` stays its permanent second name; the launcher and the skill
// an earlier version installed are found and repaired from the panel. Every
// test builds its own HOME; nothing here reaches the real global folders.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { programName, runCli } from "./cli.ts";
import { defaultLauncherPath, installLauncher, installLaunchers, launcherScript, launcherStatus, legacyLauncherPath } from "./launcher.ts";
import { defaultSkillPaths, installSkill, isLegacyLink, legacySkillPaths, removeLegacyLinks, skillSource, skillStatus } from "./skill.ts";

const PLUGIN = fileURLToPath(new URL("..", import.meta.url));

async function home(t: TestContext): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "tidemark-rename-home-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// The launcher 1.0.0 wrote: the plugin's id was "progress", and it names the
// folder Orca installed that copy in.
function oldLauncher(directory: string): string {
  return launcherScript(directory, "orca-progress").replace("Written by the tidemark Orca plugin", "Written by the progress Orca plugin");
}

test("the command answers to tidemark and to orca-progress, and only the usage name differs", async () => {
  const help = async (program: "tidemark" | "orca-progress") => {
    const lines: string[] = [];
    await runCli(["--help"], { cwd: tmpdir(), out: (line) => lines.push(line), program });
    return lines.join("\n");
  };
  const tidemark = await help("tidemark");
  const legacy = await help("orca-progress");
  assert.match(tidemark, /^Usage: tidemark <command>/);
  assert.match(legacy, /^Usage: orca-progress <command>/);
  assert.equal(legacy.replaceAll("Usage: orca-progress", "Usage: tidemark"), tidemark);
});

test("the name comes from the launcher, else from the file it was started as, else tidemark", () => {
  assert.equal(programName({ TIDEMARK_PROGRAM: "orca-progress" }, "/x/dist/server/cli.js"), "orca-progress");
  assert.equal(programName({}, "/usr/local/bin/orca-progress"), "orca-progress");
  assert.equal(programName({}, "/usr/local/bin/tidemark"), "tidemark");
  assert.equal(programName({}, "/x/dist/server/cli.js"), "tidemark");
  assert.equal(programName({ TIDEMARK_PROGRAM: "something-else" }, ""), "tidemark");
});

test("a fresh Install command writes tidemark only", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  assert.equal(path, join(where, ".local", "bin", "tidemark"));
  assert.equal((await launcherStatus(path, "", "darwin")).state, "missing");
  assert.equal(await installLaunchers(path, "darwin"), true);
  assert.equal(existsSync(path), true);
  assert.equal(existsSync(legacyLauncherPath(path)), false, "no second name is added where there was none");
  assert.deepEqual(await launcherStatus(path, "", "darwin"), { path, state: "current", onPath: false });
});

test("an orca-progress launcher from 1.0.0 shows as stale, and Update command repairs it and adds tidemark", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  const legacy = legacyLauncherPath(path);
  await mkdir(dirname(path), { recursive: true });
  // Orca kept the old copy under the old id's folder.
  await writeFile(legacy, oldLauncher(join(where, "orca", "plugins", "local.progress", "current")), { mode: 0o755 });
  assert.equal((await launcherStatus(path, "", "darwin")).state, "outdated", "the panel offers Update command, not a refusal");
  assert.equal(await installLaunchers(path, "darwin"), true);
  assert.deepEqual(await launcherStatus(path, "", "darwin"), { path, state: "current", onPath: false });
  const alias = await readFile(legacy, "utf8");
  assert.equal(alias, launcherScript(undefined, "orca-progress"), "the alias now runs the copy Orca runs");
  assert.doesNotMatch(alias, /local\.progress/);
  assert.equal(await installLaunchers(path, "darwin"), false, "a second press finds both current");
});

test("someone else's orca-progress is never touched", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  const legacy = legacyLauncherPath(path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(legacy, "#!/bin/sh\necho mine\n");
  await installLaunchers(path, "darwin");
  assert.equal(await readFile(legacy, "utf8"), "#!/bin/sh\necho mine\n");
  assert.equal((await launcherStatus(path, "", "darwin")).state, "current");
});

test("both launchers run the same command, each under its own name", async (t) => {
  const where = await home(t);
  const path = defaultLauncherPath(where);
  await installLauncher(path, "darwin");
  await installLauncher(legacyLauncherPath(path), "darwin");
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where, TIDEMARK_PLUGIN_DIR: PLUGIN };
  delete env.TIDEMARK_PROGRAM;
  const run = async (file: string) => (await promisify(execFile)(process.execPath, [file, "--help"], { env, cwd: where })).stdout;
  const tidemark = await run(path);
  const legacy = await run(legacyLauncherPath(path));
  assert.match(tidemark, /^Usage: tidemark /);
  assert.match(legacy, /^Usage: orca-progress /);
  assert.equal(legacy.replaceAll("Usage: orca-progress", "Usage: tidemark"), tidemark);
});

test("an old launcher whose plugin copy is gone says to install the command again from the Tidemark panel", async (t) => {
  const where = await home(t);
  const legacy = join(where, ".local", "bin", "orca-progress");
  await mkdir(dirname(legacy), { recursive: true });
  await writeFile(legacy, launcherScript(join(where, "gone"), "orca-progress"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where };
  delete env.TIDEMARK_PLUGIN_DIR;
  delete env.ORCA_PROGRESS_PLUGIN_DIR;
  await assert.rejects(promisify(execFile)(process.execPath, [legacy, "show"], { env, cwd: where }), /Install the command again from the Tidemark panel/);
});

// The skill: what a link left by 1.0.0 at skills/orca-progress does now.
async function legacySkill(where: string, plugin: string) {
  const [agents] = legacySkillPaths(where);
  await mkdir(dirname(agents), { recursive: true });
  await symlink(join(plugin, "skills", "orca-progress"), agents);
  return agents;
}

test("an old orca-progress skill link is this plugin's: Install skill links tidemark and removes it", async (t) => {
  const where = await home(t);
  // The copy Orca ran before the rename, with its manifest still there.
  const old = join(where, "orca", "plugins", "local.progress", "current");
  await mkdir(join(old, "skills", "orca-progress"), { recursive: true });
  await writeFile(join(old, "orca-plugin.json"), JSON.stringify({ id: "progress" }));
  const link = await legacySkill(where, old);
  const status = await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where));
  assert.equal(status.state, "missing", "the panel offers Install skill again");
  assert.deepEqual(status.targets.at(-1), { path: link, state: "outdated" });
  await installSkill(defaultSkillPaths(where), PLUGIN);
  assert.equal(await removeLegacyLinks(legacySkillPaths(where), PLUGIN), true);
  assert.equal(existsSync(link) || Boolean(lstatSync(link, { throwIfNoEntry: false })), false, "the old link is gone");
  assert.equal(await readlink(defaultSkillPaths(where)[0]), skillSource(PLUGIN));
  assert.equal((await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where))).state, "current");
});

test("an old link whose plugin copy Orca already removed is still recognized", async (t) => {
  const where = await home(t);
  const link = await legacySkill(where, join(where, "orca", "plugins", "local.progress", "current"));
  assert.equal(await isLegacyLink(link, PLUGIN), true);
  await installSkill(defaultSkillPaths(where), PLUGIN);
  const status = await skillStatus(defaultSkillPaths(where), PLUGIN, legacySkillPaths(where));
  assert.equal(status.state, "outdated", "with tidemark linked, the old link alone still asks for Update skill");
  await removeLegacyLinks(legacySkillPaths(where), PLUGIN);
  assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined);
});

test("an orca-progress skill that isn't this plugin's, and Paseo's links, are never removed", async (t) => {
  const where = await home(t);
  const [agents, claude] = legacySkillPaths(where);
  await mkdir(agents, { recursive: true });
  await writeFile(join(agents, "SKILL.md"), "mine\n");
  const elsewhere = join(where, "tools", "skills", "orca-progress");
  await mkdir(elsewhere, { recursive: true });
  await mkdir(dirname(claude), { recursive: true });
  await symlink(elsewhere, claude);
  const paseo = join(where, ".claude", "skills", "paseo-progress");
  await symlink(join(where, ".paseo", "plugins", "progress", "x", "skills", "paseo-progress"), paseo);
  assert.equal(await removeLegacyLinks([agents, claude, paseo], PLUGIN), false);
  assert.equal(await readFile(join(agents, "SKILL.md"), "utf8"), "mine\n");
  assert.equal(await readlink(claude), elsewhere);
  assert.ok(lstatSync(paseo).isSymbolicLink());
});

// Review of #263: only a dangling link into this plugin's own Orca folder is
// taken as ours; another plugin's folder, or another skill's name, is not.
test("a dangling orca-progress link into another plugin's folder, or to another skill, is left alone", async (t) => {
  const where = await home(t);
  const [agents, claude, codex] = legacySkillPaths(where);
  await mkdir(dirname(agents), { recursive: true });
  await mkdir(dirname(claude), { recursive: true });
  await mkdir(dirname(codex), { recursive: true });
  const plugins = join(where, "orca", "plugins");
  await symlink(join(plugins, "someone.else", "current", "skills", "orca-progress"), agents);
  await symlink(join(plugins, "local.progress", "current", "skills", "paseo-progress"), claude);
  await symlink(join(plugins, "lilykos.progress", "current", "skills", "orca-progress"), codex);
  assert.equal(await isLegacyLink(agents, PLUGIN), false, "another plugin's folder");
  assert.equal(await isLegacyLink(claude, PLUGIN), false, "another skill's name");
  assert.equal(await isLegacyLink(codex, PLUGIN), true, "this plugin's installed folder, by its old id");
  await removeLegacyLinks([agents, claude, codex], PLUGIN);
  assert.ok(lstatSync(agents).isSymbolicLink() && lstatSync(claude).isSymbolicLink());
  assert.equal(lstatSync(codex, { throwIfNoEntry: false }), undefined);
});
