// Orca: the skill through skillshare (https://github.com/runkids/skillshare),
// when it's on this computer. skillshare keeps one source of skills and links it
// into every agent it manages, so the skill goes into that source, installed
// from Orca's `current` copy of the plugin (updates follow it), and a sync links
// it everywhere. Only skillshare's CLI is used, never its files or config.
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isCopyOfThisPlugin, LEGACY_SKILL_NAMES, SKILL_NAME, type SkillState, skillSource } from "./skill.ts";
import { runProgram } from "./system.ts";

export type SkillshareRun = (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
export type SkillshareStatus = { state: SkillState; targets: { path: string; state: SkillState }[]; manager: "skillshare" };
type SyncDiff = { state: "current" | "outdated" | "unknown"; paths: string[] };

export const runSkillshare: SkillshareRun = async (args) => {
  try {
    const { stdout, stderr } = await runProgram("skillshare", args, { timeout: 60_000 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return { code: typeof failed.code === "number" ? failed.code : -1, stdout: failed.stdout ?? "", stderr: failed.stderr || failed.message || "" };
  }
};

function json(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

// The global source folder, or null when skillshare isn't there or isn't set up.
async function sourceFolder(run: SkillshareRun): Promise<string | null> {
  const { code, stdout } = await run(["status", "--json", "-g"]);
  const path = code === 0 ? (json(stdout) as { source?: { path?: unknown } } | null)?.source?.path : null;
  return typeof path === "string" && path ? path : null;
}

async function recordedSource(run: SkillshareRun, name: string = SKILL_NAME): Promise<string | null | undefined> {
  const { code, stdout } = await run(["list", "--json", "-g"]);
  if (code !== 0) return undefined;
  const entries = json(stdout);
  if (!Array.isArray(entries)) return undefined;
  const entry = entries.find((item: { name?: unknown }) => item?.name === name) as { source?: unknown } | undefined;
  return entry ? (typeof entry.source === "string" ? entry.source : "") : null;
}

// The skill's retired names (tidemark, orca-progress) that skillshare holds from a copy
// of this plugin. Another skill that happens to use one of those names is left alone.
async function retiredEntries(pluginDirectory: string, run: SkillshareRun): Promise<string[]> {
  const found: string[] = [];
  for (const name of LEGACY_SKILL_NAMES) {
    const recorded = await recordedSource(run, name);
    if (recorded && basename(recorded) === name && (await isCopyOfThisPlugin(dirname(dirname(recorded)), pluginDirectory))) found.push(name);
  }
  return found;
}

async function sameSkill(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([a, b].map((folder) => readFile(join(folder, "SKILL.md"), "utf8").catch(() => null)));
  return left !== null && left === right;
}

// Read only skillshare's proposed synchronization changes. A malformed or
// failed response cannot prove that installed skills reached their targets.
async function syncDiff(run: SkillshareRun): Promise<SyncDiff> {
  const { code, stdout } = await run(["diff", "--json", "-g"]);
  if (code !== 0) return { state: "unknown", paths: [] };
  const value = json(stdout) as { targets?: unknown } | null;
  if (!value || !Array.isArray(value.targets)) return { state: "unknown", paths: [] };
  const paths = new Set<string>();
  for (const target of value.targets) {
    if (!target || typeof target !== "object") return { state: "unknown", paths: [] };
    const { path, items } = target as { path?: unknown; items?: unknown };
    if (!Array.isArray(items)) return { state: "unknown", paths: [] };
    for (const item of items) {
      if (!item || typeof item !== "object") return { state: "unknown", paths: [] };
      const entry = item as { name?: unknown; kind?: unknown; action?: unknown; is_sync?: unknown };
      if (typeof entry.name !== "string" || entry.name.length === 0) return { state: "unknown", paths: [] };
      if (entry.name !== SKILL_NAME) continue;
      if (typeof entry.kind !== "string") return { state: "unknown", paths: [] };
      if (entry.kind !== "skill") continue;
      if (typeof entry.is_sync !== "boolean" || typeof entry.action !== "string") return { state: "unknown", paths: [] };
      if (entry.is_sync && entry.action.length > 0) {
        if (typeof path !== "string") return { state: "unknown", paths: [] };
        paths.add(path);
      }
    }
  }
  return { state: paths.size ? "outdated" : "current", paths: [...paths] };
}

// null when skillshare isn't available: the agent-folder install applies then.
export async function skillshareStatus(pluginDirectory: string, run: SkillshareRun = runSkillshare): Promise<SkillshareStatus | null> {
  const source = await sourceFolder(run);
  if (!source) return null;
  const path = join(source, SKILL_NAME);
  const recorded = await recordedSource(run);
  const result = (state: SkillState): SkillshareStatus => ({ state, targets: [{ path, state }], manager: "skillshare" });
  if (recorded === undefined) return null;
  if (recorded === null) {
    // Something by that name that skillshare didn't install is someone else's.
    const there = await readFile(join(path, "SKILL.md")).then(
      () => true,
      () => false,
    );
    return result(there ? "foreign" : "missing");
  }
  const ours = recorded === skillSource(pluginDirectory) || (recorded !== "" && (await isCopyOfThisPlugin(dirname(dirname(recorded)), pluginDirectory)));
  if (!ours) return result("foreign");
  const retired = await retiredEntries(pluginDirectory, run);
  const sourceCurrent = recorded === skillSource(pluginDirectory) && (await sameSkill(path, skillSource(pluginDirectory)));
  const diff = await syncDiff(run);
  const targets = [{ path, state: sourceCurrent ? "current" as const : "outdated" as const }];
  if (diff.state === "outdated") targets.push(...diff.paths.map((targetPath) => ({ path: targetPath, state: "outdated" as const })));
  if (diff.state === "unknown" && sourceCurrent) targets[0] = { path, state: "outdated" };
  targets.push(...retired.map((name) => ({ path: join(source, name), state: "outdated" as const })));
  return { state: sourceCurrent && diff.state === "current" && !retired.length ? "current" : "outdated", targets, manager: "skillshare" };
}

// Uninstalls the entries skillshare holds under the skill's retired names from a copy of
// this plugin. skillshare moves them to its trash for 7 days rather than deleting them.
async function removeRetired(pluginDirectory: string, run: SkillshareRun): Promise<void> {
  for (const name of await retiredEntries(pluginDirectory, run)) {
    const removed = await run(["uninstall", name, "-g", "--json"]);
    if (removed.code !== 0) throw new Error(`skillshare uninstall ${name} failed: ${(removed.stderr || removed.stdout).trim()}`);
  }
}

async function installAndSync(pluginDirectory: string, run: SkillshareRun): Promise<void> {
  // --update replaces an earlier install of this skill; never --force, which
  // would also override skillshare's security audit.
  const install = await run(["install", skillSource(pluginDirectory), "--name", SKILL_NAME, "--update", "-g", "--json"]);
  if (install.code !== 0) throw new Error(`skillshare install failed: ${(install.stderr || install.stdout).trim()}`);
  const sync = await run(["sync", "-g", "--json"]);
  if (sync.code !== 0) throw new Error(`skillshare sync failed: ${(sync.stderr || sync.stdout).trim()}`);
}

async function sourceIsCurrent(pluginDirectory: string, run: SkillshareRun, status: SkillshareStatus): Promise<boolean> {
  const path = status.targets[0]?.path;
  return Boolean(path && (await recordedSource(run)) === skillSource(pluginDirectory) && await sameSkill(path, skillSource(pluginDirectory)));
}

async function syncOnly(run: SkillshareRun): Promise<void> {
  const sync = await run(["sync", "-g", "--json"]);
  if (sync.code !== 0) throw new Error(`skillshare sync failed: ${(sync.stderr || sync.stdout).trim()}`);
}

// Install skill, with skillshare.
export async function installWithSkillshare(pluginDirectory: string, run: SkillshareRun = runSkillshare): Promise<SkillshareStatus> {
  const status = await skillshareStatus(pluginDirectory, run);
  if (!status) throw new Error("skillshare isn't available.");
  if (status.state === "foreign") throw new Error(`skillshare already has a ${SKILL_NAME} skill that this plugin didn't install (${status.targets[0].path}).`);
  if (status.state !== "current") {
    await removeRetired(pluginDirectory, run);
    if (await sourceIsCurrent(pluginDirectory, run, status)) await syncOnly(run);
    else await installAndSync(pluginDirectory, run);
  }
  return (await skillshareStatus(pluginDirectory, run)) ?? status;
}

// At start: an install the user asked for follows the plugin's updates.
// Returns whether it wrote.
export async function refreshSkillshare(pluginDirectory: string, run: SkillshareRun = runSkillshare): Promise<boolean> {
  const status = await skillshareStatus(pluginDirectory, run);
  if (status?.state !== "outdated") return false;
  if (await sourceIsCurrent(pluginDirectory, run, status)) await syncOnly(run);
  else await installAndSync(pluginDirectory, run);
  return true;
}
