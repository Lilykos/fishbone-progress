import { lstat, readFile, readlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launcherPluginDirectory, pluginRoot } from "./launcher.ts";
import { installWithSkillshare, refreshSkillshare, skillshareStatus } from "./skillshare.ts";
import { linkFolderIn, removeLinkIn } from "./system.ts";

export const SKILL_NAME = "fishbone-progress";
// The skill's retired names: tidemark, and orca-progress before #252. A link by
// either name that this plugin made is removed by Install skill.
export const LEGACY_SKILL_NAMES = ["tidemark", "orca-progress"] as const;
// The plugin's manifest id now, and before #252.
const PLUGIN_IDS = ["tidemark", "progress"];

// The same three folders Paseo installs its own skills into: the shared
// ~/.agents folder plus Claude Code's and Codex's own.
export function defaultSkillPaths(home = homedir()): string[] {
  return [".agents", ".claude", ".codex"].map((folder) => join(home, folder, "skills", SKILL_NAME));
}

// Where Install skill put the skill under its retired names.
export function legacySkillPaths(home = homedir()): string[] {
  return defaultSkillPaths(home).flatMap((path) => LEGACY_SKILL_NAMES.map((name) => join(dirname(path), name)));
}

export function skillSource(pluginDirectory: string): string {
  return join(pluginDirectory, "skills", SKILL_NAME);
}

// The skill is a link into the copy of the plugin Paseo runs, so plugin
// updates reach agents without reinstalling. "outdated" is a link this plugin
// made to a copy Paseo no longer runs; "foreign" is anything else.
export type SkillState = "missing" | "current" | "outdated" | "foreign";

export async function skillState(path: string, pluginDirectory: string): Promise<SkillState> {
  const stats = await lstat(path).catch(() => null);
  if (!stats) return "missing";
  if (!stats.isSymbolicLink()) return "foreign";
  const target = resolve(dirname(path), await readlink(path));
  if (target === skillSource(pluginDirectory)) return "current";
  if (basename(target) !== SKILL_NAME || basename(dirname(target)) !== "skills") return "foreign";
  return (await isCopyOfThisPlugin(dirname(dirname(target)), pluginDirectory)) ? "outdated" : "foreign";
}

// Orca: a link is this plugin's only when it leads into a copy of it: a folder
// whose manifest is this plugin's (Tidemark's, or Progress's before #252), or an
// earlier version beside Orca's `current` copy (Orca deletes those, so their
// manifest may be gone). Another tool's skills/tidemark folder, a skill
// manager's say, is never taken over.
export async function isCopyOfThisPlugin(root: string, pluginDirectory: string): Promise<boolean> {
  if (basename(pluginDirectory) === "current" && dirname(root) === dirname(pluginDirectory)) return true;
  const manifest = await readFile(join(root, "orca-plugin.json"), "utf8").catch(() => null);
  try {
    return manifest !== null && PLUGIN_IDS.includes((JSON.parse(manifest) as { id?: unknown }).id as string);
  } catch {
    return false;
  }
}

// Repoints each link this plugin made to an old copy at the copy Paseo runs
// now. Paseo puts every update in a new folder, so this follows each update.
// Returns whether it wrote.
export async function relinkSkill(paths: string[], pluginDirectory: string): Promise<boolean> {
  let wrote = false;
  for (const path of paths) {
    if ((await skillState(path, pluginDirectory)) !== "outdated") continue;
    await removeLinkIn(dirname(path), basename(path));
    await link(path, pluginDirectory);
    wrote = true;
  }
  return wrote;
}

// Links the skill wherever it is missing or points at an old copy of the
// plugin. Leaves alone anything else at those paths. Returns whether it wrote.
export async function installSkill(paths: string[], pluginDirectory: string): Promise<boolean> {
  const states = await Promise.all(paths.map((path) => skillState(path, pluginDirectory)));
  if (states.every((state) => state === "foreign")) throw new Error(`${paths.join(", ")} already exist and were not linked by this plugin.`);
  let wrote = await relinkSkill(paths, pluginDirectory);
  for (const [index, path] of paths.entries()) {
    if (states[index] !== "missing") continue;
    await link(path, pluginDirectory);
    wrote = true;
  }
  return wrote;
}

async function link(path: string, pluginDirectory: string) {
  await linkFolderIn(dirname(path), basename(path), skillSource(pluginDirectory));
}

// Whether a link at a retired path (skills/tidemark, skills/orca-progress) is one
// this plugin made under that name. It leads into a copy of this plugin, or, once
// Orca has removed that copy, into this plugin's folder where Orca keeps plugins. A link elsewhere
// or a real folder is someone else's and is never removed.
export async function isLegacyLink(path: string, pluginDirectory: string): Promise<boolean> {
  const stats = await lstat(path).catch(() => null);
  if (!stats?.isSymbolicLink()) return false;
  const target = resolve(dirname(path), await readlink(path));
  if (!(LEGACY_SKILL_NAMES as readonly string[]).includes(basename(target)) || basename(dirname(target)) !== "skills") return false;
  const root = dirname(dirname(target));
  if (await isCopyOfThisPlugin(root, pluginDirectory)) return true;
  // Once Orca has removed that copy, only its folder name is left to go by:
  // Orca keys a plugin folder by its id (`progress` before #252, `tidemark`
  // now), alone or after a source (`local.`, a catalog owner's `<owner>.`).
  const gone = !(await lstat(target).catch(() => null));
  const folder = /[\\/]plugins[\\/]([^\\/]+)[\\/](?:[0-9a-f]{64}|current)$/.exec(root);
  return gone && Boolean(folder && PLUGIN_IDS.includes(folder[1].split(".").at(-1)!));
}

// "current" once every folder that can take the link has it, and no link by
// the skill's earlier name that this plugin made is left beside it.
export async function skillStatus(paths: string[], pluginDirectory: string, legacy: string[] = []) {
  const targets = await Promise.all(paths.map(async (path) => ({ path, state: await skillState(path, pluginDirectory) })));
  const states = targets.map((target) => target.state);
  let state: SkillState = states.includes("outdated")
    ? "outdated"
    : states.includes("missing")
      ? "missing"
      : states.includes("current")
        ? "current"
        : "foreign";
  const old = [];
  for (const path of legacy) if (await isLegacyLink(path, pluginDirectory)) old.push({ path, state: "outdated" as const });
  if (old.length && state === "current") state = "outdated";
  return { state, targets: [...targets, ...old] };
}

// Install skill removes the links this plugin made under the skill's earlier
// name, so agents don't load two copies. Returns whether it removed one.
export async function removeLegacyLinks(legacy: string[], pluginDirectory: string): Promise<boolean> {
  let removed = false;
  for (const path of legacy) {
    if (!(await isLegacyLink(path, pluginDirectory))) continue;
    await removeLinkIn(dirname(path), basename(path));
    removed = true;
  }
  return removed;
}

// The copy of the plugin Orca runs. An installed copy is named by Orca's
// `current` folder, which follows updates, so links made once stay current.
export async function findPluginDirectory(): Promise<string> {
  return launcherPluginDirectory(pluginRoot());
}

// Runs once per load, when the server starts: an update reloads the bundle.
// Only repoints links the user already asked for; new ones wait for Install
// skill. A failure leaves the links as they were, and status says so.
let repair: Promise<unknown> | null = null;

export function repairSkill(): Promise<unknown> {
  repair ??= findPluginDirectory()
    // Orca: a skillshare install follows the update too (#1).
    .then(async (directory) => [await relinkSkill(defaultSkillPaths(), directory), await refreshSkillshare(directory).catch(() => false)])
    .catch(() => {});
  return repair;
}

// Orca: with skillshare on this computer, the skill is its business (#1).
export async function handleSkillStatus() {
  await repairSkill();
  const directory = await findPluginDirectory();
  return (await skillshareStatus(directory)) ?? skillStatus(defaultSkillPaths(), directory, legacySkillPaths());
}

// SKILL.md's frontmatter holds one-line fields; only the description is shown.
export function skillDocument(text: string): { markdown: string; description: string } {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  const description =
    /^description:[ \t]*(.*)$/m
      .exec(frontmatter?.[1] ?? "")?.[1]
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2") ?? "";
  return { markdown: text.slice(frontmatter?.[0].length ?? 0).trimStart(), description };
}

export async function handleReadSkill() {
  return skillDocument(await readFile(join(skillSource(await findPluginDirectory()), "SKILL.md"), "utf8"));
}

// Runs only when the user presses Install skill. Links that only need to
// follow an update are repointed on their own (repairSkill), which must finish
// first: both would unlink the same outdated link.
export async function handleInstallSkill() {
  await repairSkill();
  const pluginDirectory = await findPluginDirectory();
  if (await skillshareStatus(pluginDirectory)) return installWithSkillshare(pluginDirectory);
  await installSkill(defaultSkillPaths(), pluginDirectory);
  await removeLegacyLinks(legacySkillPaths(), pluginDirectory);
  return skillStatus(defaultSkillPaths(), pluginDirectory, legacySkillPaths());
}
