import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileIn } from "./system.ts";

export const PLUGIN_ID = "tidemark";
// Tidemark (#252): the command's name, and its earlier name, which stays a
// permanent second name for agents and launchers that already call it.
export const COMMAND_NAME = "tidemark";
export const LEGACY_COMMAND_NAME = "orca-progress";

// The plugin folder this code runs from: the nearest folder above it with an
// orca-plugin.json. The worker runs from dist/worker.mjs, the bundled command
// from dist/server/cli.js, and tests from server/.
export function pluginRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  let directory = from;
  while (!existsSync(join(directory, "orca-plugin.json"))) {
    const parent = dirname(directory);
    if (parent === directory) return dirname(from);
    directory = parent;
  }
  return directory;
}

// Orca installs each version of a plugin in its own folder, named by a content
// hash, beside a `current` that always names the one Orca runs. The launcher
// names `current`, so updates keep working. A development folder is named as is.
export function launcherPluginDirectory(root: string): string {
  return root.replace(/([\\/]plugins[\\/][^\\/]+[\\/])[0-9a-f]{64}$/, "$1current");
}

// Orca's CLI doesn't say where a plugin lives, so unlike Paseo's launcher this
// one names the plugin folder, from when it was installed. If the folder moves
// (a development folder, or an install from another source), the panel shows
// the launcher as out of date and Install writes it again.
// `name` is the command it is installed as: tidemark, or orca-progress, which
// runs the same command and only names itself in usage lines.
export function launcherScript(directory = launcherPluginDirectory(pluginRoot()), name = COMMAND_NAME): string {
  return `#!/usr/bin/env node
// Written by the ${PLUGIN_ID} Orca plugin. Runs the ${name} command from the
// copy of the plugin Orca runs.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error("${name} needs Node.js 22.18 or later; this is " + process.version + ".");
  process.exit(1);
}
// Not require: a package.json with "type": "module" above this folder makes Node load it as ESM.
const { spawnSync } = process.getBuiltinModule("node:child_process");
const { existsSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

const directory = process.env.TIDEMARK_PLUGIN_DIR || process.env.ORCA_PROGRESS_PLUGIN_DIR || ${JSON.stringify(directory)};
// Orca installs plugins from Git with the command already built in dist/.
const entry = [join(directory, "dist", "server", "cli.js"), join(directory, "server", "cli.ts")].find((path) => existsSync(path));
if (!entry) {
  console.error("The ${PLUGIN_ID} plugin isn't installed in Orca any more (looked in " + directory + "). Install the command again from the Tidemark panel in Orca.");
  process.exit(1);
}
const run = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, TIDEMARK_PROGRAM: ${JSON.stringify(name)} } });
process.exit(run.status === null ? 1 : run.status);
`;
}

const MARKER = `Written by the ${PLUGIN_ID} Orca plugin`;
// What a launcher written before #252 says, when the plugin's id was
// "progress": still this plugin's, so Update command rewrites it.
const MARKERS = [MARKER, "Written by the progress Orca plugin"];

export function defaultLauncherPath(home = homedir()): string {
  return join(home, ".local", "bin", COMMAND_NAME);
}

// The launcher under the command's earlier name, beside the new one.
export function legacyLauncherPath(path: string): string {
  return join(dirname(path), LEGACY_COMMAND_NAME);
}

export type LauncherState = "missing" | "current" | "outdated" | "foreign";

type LauncherFile = { path: string; content: string };

// PowerShell and cmd run only files with an extension like .cmd, so on
// Windows a .cmd file beside the launcher runs it with Node. It names the Node
// that installed it: cmd.exe would look for a bare "node" in the agent's
// folder first, where a repo could have put its own. Orca runs plugin
// workers on its own app in Node mode, which the variable turns on. A % in the
// path is doubled so cmd.exe reads it as written.
function launcherFiles(path: string, platform: NodeJS.Platform): LauncherFile[] {
  const files = [{ path, content: launcherScript(undefined, basename(path)) }];
  if (platform === "win32") {
    const node = process.execPath.replaceAll("%", "%%");
    const asNode = process.versions.electron ? `set "ELECTRON_RUN_AS_NODE=1"\r\n` : "";
    files.push({
      path: `${path}.cmd`,
      content: `@echo off\r\nrem ${MARKER}. Lets PowerShell and cmd run ${basename(path)}.\r\nsetlocal\r\n${asNode}"${node}" "%~dp0${basename(path)}" %*\r\nexit /b %errorlevel%\r\n`,
    });
  }
  return files;
}

async function fileState(file: LauncherFile): Promise<LauncherState> {
  const current = await readFile(file.path, "utf8").catch(() => null);
  if (current === null) return "missing";
  if (current === file.content) return "current";
  return MARKERS.some((marker) => current.includes(marker)) ? "outdated" : "foreign";
}

async function fileStates(path: string, platform: NodeJS.Platform) {
  const files = launcherFiles(path, platform);
  const states = await Promise.all(files.map(fileState));
  return files.map((file, index) => ({ ...file, state: states[index] }));
}

// Writes the launcher files that are missing or out of date. Never replaces a
// file something else put there. Returns whether it wrote.
export async function installLauncher(path: string, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  const files = await fileStates(path, platform);
  const foreign = files.find((file) => file.state === "foreign");
  if (foreign) throw new Error(`${foreign.path} already exists and was not written by this plugin. Move it, or pass another path.`);
  let wrote = false;
  for (const file of files) {
    if (file.state === "current") continue;
    await writeFileIn(dirname(file.path), basename(file.path), file.content, { executable: true });
    wrote = true;
  }
  return wrote;
}

// #252: the orca-progress launcher beside the tidemark one is kept as the
// command's second name. Install leaves it out when it isn't there, refreshes it
// when this plugin wrote it (an earlier version's, which names the plugin's old
// folder, included), and never touches one something else wrote.
async function legacyStates(path: string, platform: NodeJS.Platform) {
  if (basename(path) !== COMMAND_NAME) return [];
  const files = await fileStates(legacyLauncherPath(path), platform);
  return files.some((file) => file.state === "foreign") ? [] : files.filter((file) => file.state !== "missing");
}

export async function installLaunchers(path: string, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  const wrote = await installLauncher(path, platform);
  let alias = false;
  for (const file of await legacyStates(path, platform)) {
    if (file.state === "current") continue;
    await writeFileIn(dirname(file.path), basename(file.path), file.content, { executable: true });
    alias = true;
  }
  return wrote || alias;
}

// For the panel: whether agents on this computer can run `tidemark`, and its
// second name `orca-progress` when that launcher is there. When something else
// is in the way, path names that file.
export async function launcherStatus(path = defaultLauncherPath(), pathEnv = process.env.PATH ?? "", platform: NodeJS.Platform = process.platform) {
  const files = [...(await fileStates(path, platform)), ...(await legacyStates(path, platform))];
  const states = files.map((file) => file.state);
  const foreign = files.find((file) => file.state === "foreign");
  const state: LauncherState = foreign
    ? "foreign"
    : states.every((each) => each === "current")
      ? "current"
      : states.every((each) => each === "missing")
        ? "missing"
        : "outdated";
  // Windows paths ignore case and may end in either slash.
  const paths = platform === "win32" ? win32 : posix;
  const folder = (dir: string) => (platform === "win32" ? dir.replace(/[\\/]+$/, "").toLowerCase() : dir.replace(/\/+$/, ""));
  return {
    path: foreign?.path ?? path,
    state,
    onPath: pathEnv.split(paths.delimiter).some((entry) => folder(entry) === folder(paths.dirname(path))),
  };
}

export async function handleLauncherStatus() {
  return launcherStatus();
}

// Runs only when the user presses Install in the panel.
export async function handleInstallLauncher() {
  const path = defaultLauncherPath();
  await installLaunchers(path);
  return launcherStatus(path);
}
