// "Progress: Open panel" in Orca's command palette. A worker can't open a panel
// through the host API, so it asks Orca's CLI, as a person would.
import { runProgramResult } from "../server/system.ts";
import { PLUGIN_HASH_PATH_RE, PLUGIN_ID } from "../shared/plugin-id.ts";

export type Run = (command: string, args: string[]) => Promise<string>;

// Ask one candidate place for the CLI. Only a clean answer opens the panel:
// anything else — no such program, a non-zero exit, a hang stopped at its
// 10 s — throws so the loop tries the next place. The throw lives here,
// deliberately: runProgramResult never throws (#297), and falling through
// to the next candidate is this caller's choice, not the runner's.
const runCli: Run = async (command, args) => {
  const { code, stdout } = await runProgramResult(command, args, { timeout: 10_000 });
  if (code !== 0) throw new Error(`${command} did not open the panel (exit ${code}).`);
  return stdout;
};

// Orca installs a plugin under plugins/<key>/<content hash>; a development
// folder loads as local.<id>.
// Exported for tests.
export function pluginKey(root: string): string {
  // PLUGIN_HASH_PATH_RE captures "/plugins/<key>"; the key is its last part.
  return PLUGIN_HASH_PATH_RE.exec(root)?.[1]?.split(/[\\/]/).at(-1) ?? `local.${PLUGIN_ID}`;
}

// Where Orca's CLI may be, in order. Orca names it in ORCA_CLI_COMMAND when it
// sets that.
function cliCandidates(platform: NodeJS.Platform, env: Record<string, string | undefined> = process.env): string[] {
  const own = env.ORCA_CLI_COMMAND ? [env.ORCA_CLI_COMMAND] : [];
  if (platform === "win32") return [...own, "orca", ...(env.LOCALAPPDATA ? [`${env.LOCALAPPDATA}\\Programs\\Orca\\resources\\bin\\orca.cmd`] : [])];
  return [...own, "orca", ...(platform === "darwin" ? ["/Applications/Orca.app/Contents/Resources/bin/orca"] : [])];
}

export async function openPanel(
  root: string,
  run: Run = runCli,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const args = ["plugin", "open", pluginKey(root), "--panel", PLUGIN_ID, "--json"];
  const commands = cliCandidates(platform, env);
  for (const command of commands) {
    try {
      await run(command, args);
      return "Opened fishbone Progress.";
    } catch {
      // Try the next place Orca's CLI may be.
    }
  }
  return "Couldn't reach Orca's command line. Open fishbone Progress from the sidebar instead.";
}
