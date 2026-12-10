import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileIn, removeIn } from "./system.ts";
import { COMMAND_NAME, HASH_FOLDER_RE, PLUGIN_HASH_PATH_RE, PLUGIN_ID } from "../shared/plugin-id.ts";

// The plugin's id and command name live once in shared/plugin-id.ts (#310);
// re-exported here for the launcher's existing importers.
export { COMMAND_NAME, HASH_FOLDER_RE, PLUGIN_HASH_PATH_RE, PLUGIN_ID };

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
// hash, under plugins/<key>. The launcher names the key folder, which every
// version shares, and finds the version Orca runs when it runs (see
// launcherScript). A development folder is named as is.
// Exported for tests.
export function launcherPluginDirectory(root: string): string {
  return root.replace(PLUGIN_HASH_PATH_RE, "$1");
}

// Orca's CLI doesn't say where a plugin lives, so unlike Paseo's launcher this
// one names the plugin folder, from when it was installed. If the folder moves
// (a development folder, or an install from another source), the panel shows
// the launcher as out of date and Install writes it again.
// `name` is the command it is installed as, which its messages use.
// Exported for tests.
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
const { existsSync, readFileSync, statSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

// Orca's \`current\` is a file holding the name of the version it runs, and is read
// on every run so an update needs no new launcher. A folder named \`current\` is
// taken as the copy itself. A development folder has no \`current\`: it is used as is.
function runningCopy(folder) {
  try {
    const current = join(folder, "current");
    if (statSync(current).isDirectory()) return current;
    const hash = readFileSync(current, "utf8").trim();
    return /${HASH_FOLDER_RE.source}/.test(hash) ? join(folder, hash) : folder;
  } catch {
    return folder;
  }
}

const directory = process.env.FISHBONE_PROGRESS_PLUGIN_DIR || runningCopy(${JSON.stringify(directory)});
// Orca installs plugins from Git with the command already built in dist/.
const entry = [join(directory, "dist", "server", "cli.js"), join(directory, "server", "cli.ts")].find((path) => existsSync(path));
if (!entry) {
  console.error("The ${PLUGIN_ID} plugin isn't installed in Orca any more (looked in " + directory + "). Install the command again from the fishbone Progress panel in Orca.");
  process.exit(1);
}
const run = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(run.status === null ? 1 : run.status);
`;
}

const MARKER = `Written by the ${PLUGIN_ID} Orca plugin`;

export function defaultLauncherPath(home = homedir()): string {
  return join(home, ".local", "bin", COMMAND_NAME);
}

type LauncherState = "missing" | "current" | "outdated" | "foreign";

type LauncherFile = { path: string; content: string };

// PowerShell and cmd run only files with an extension like .cmd, so on
// Windows a .cmd file beside the launcher runs it with Node. It names the Node
// that installed it: cmd.exe would look for a bare "node" in the agent's
// folder first, where a repo could have put its own. Orca runs plugin
// workers on its own app in Node mode, which the variable turns on. A % in the
// path is doubled so cmd.exe reads it as written.
function launcherFiles(path: string, platform: NodeJS.Platform, directory?: string): LauncherFile[] {
  const files = [{ path, content: launcherScript(directory, basename(path)) }];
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
  return current.includes(MARKER) ? "outdated" : "foreign";
}

async function fileStates(path: string, platform: NodeJS.Platform, directory?: string) {
  const files = launcherFiles(path, platform, directory);
  const states = await Promise.all(files.map(fileState));
  return files.map((file, index) => ({ ...file, state: states[index] }));
}

// Writes the launcher files that are missing or out of date. Never replaces a
// file something else put there. Returns whether it wrote.
export async function installLauncher(path: string, platform: NodeJS.Platform = process.platform, directory?: string): Promise<boolean> {
  const files = await fileStates(path, platform, directory);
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

// For the panel: whether agents on this computer can run `fishbone-progress`.
// When something else is in the way, path names that file.
export async function launcherStatus(path = defaultLauncherPath(), pathEnv = process.env.PATH ?? "", platform: NodeJS.Platform = process.platform, directory?: string) {
  const files = await fileStates(path, platform, directory);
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
  await installLauncher(path);
  return launcherStatus(path);
}

// #291: what Install wrote, and nothing else. "kept" names a file something
// else put at that path, which stays where it is.
export type LauncherRemoval = { removed: string[]; kept: string[] };

export async function removeLauncher(path: string, platform: NodeJS.Platform = process.platform, directory?: string): Promise<LauncherRemoval> {
  const files = await fileStates(path, platform, directory);
  const removal: LauncherRemoval = { removed: [], kept: [] };
  for (const file of files) {
    if (file.state === "missing") continue;
    if (file.state === "foreign") {
      removal.kept.push(file.path);
      continue;
    }
    await removeIn(dirname(file.path), basename(file.path));
    removal.removed.push(file.path);
  }
  return removal;
}
