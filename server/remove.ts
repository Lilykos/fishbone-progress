// #291: the plugin writes outside itself when the user presses Install: the
// command into ~/.local/bin, and the skill into each agent's skills folder (or
// skillshare's source). The Orca directory's review asks for a removal path for
// exactly those files, so this is the one place that takes them away again.
import { homedir } from "node:os";
import { defaultLauncherPath, launcherStatus, removeLauncher, type LauncherRemoval } from "./launcher.ts";
import { defaultSkillPaths, findPluginDirectory, removeSkill, skillStatus, type SkillRemoval } from "./skill.ts";
import { removeWithSkillshare, runSkillshare, skillshareStatus, type SkillshareRun } from "./skillshare.ts";

export type SetupRemoval = { launcher: LauncherRemoval; skill: SkillRemoval };

// Removes the command and the skill this plugin wrote, and nothing else. Each
// piece is judged on its own: a file another tool put there stays, and so does
// another tool's fishbone-progress skill.
export async function removeSetup(
  {
    home = homedir(),
    platform = process.platform,
    launcherPath = defaultLauncherPath(home),
    pluginDirectory,
    run = runSkillshare,
  }: { home?: string; platform?: NodeJS.Platform; launcherPath?: string; pluginDirectory?: string; run?: SkillshareRun } = {},
): Promise<SetupRemoval> {
  const launcher = await removeLauncher(launcherPath, platform);
  const directory = pluginDirectory ?? (await findPluginDirectory());
  // Orca (#1): with skillshare on this computer, the skill is its business.
  const skill = (await skillshareStatus(directory, run))
    ? await removeWithSkillshare(directory, run)
    : await removeSkill(defaultSkillPaths(home), directory);
  return { launcher, skill };
}

// The panel's Remove: what it removed, and the state each piece is in now, so
// the setup card shows Install again afterwards.
export async function handleRemoveSetup() {
  const { launcher, skill } = await removeSetup();
  const directory = await findPluginDirectory();
  return {
    launcher: await launcherStatus(),
    skill: (await skillshareStatus(directory)) ?? (await skillStatus(defaultSkillPaths(), directory)),
    removed: [...launcher.removed, ...skill.removed],
  };
}
