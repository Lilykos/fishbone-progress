// "Open Progress" in Orca's command palette. A worker can't open a panel
// through the host API, so it asks Orca's CLI, as a person would.
import { execFile } from "node:child_process";

export type Run = (command: string, args: string[]) => Promise<string>;

const runProgram: Run = (command, args) =>
  new Promise((resolve, reject) => execFile(command, args, { timeout: 10_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout))));

// Orca installs a plugin under plugins/<key>/<content hash>, with `current`
// naming the one it runs; a development folder loads as local.<id>.
export function pluginKey(root: string): string {
  return /[\\/]plugins[\\/]([^\\/]+)[\\/](?:[0-9a-f]{64}|current)$/.exec(root)?.[1] ?? "local.progress";
}

// Where Orca's CLI may be, in order. Orca names it in ORCA_CLI_COMMAND when it
// sets that. On Linux a bare `orca` is usually the GNOME screen reader, so only
// Orca's own `orca-ide` is tried there (#18).
export function cliCandidates(platform: NodeJS.Platform, env: Record<string, string | undefined> = process.env): string[] {
  const own = env.ORCA_CLI_COMMAND ? [env.ORCA_CLI_COMMAND] : [];
  if (platform === "linux") return [...own, "orca-ide"];
  if (platform === "win32") return [...own, "orca", ...(env.LOCALAPPDATA ? [`${env.LOCALAPPDATA}\\Programs\\Orca\\resources\\bin\\orca.cmd`] : [])];
  return [...own, "orca", ...(platform === "darwin" ? ["/Applications/Orca.app/Contents/Resources/bin/orca"] : [])];
}

export async function openPanel(
  root: string,
  run: Run = runProgram,
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const args = ["plugin", "open", pluginKey(root), "--panel", "progress", "--json"];
  const commands = cliCandidates(platform, env);
  for (const command of commands) {
    try {
      await run(command, args);
      return "Opened Progress.";
    } catch {
      // Try the next place Orca's CLI may be.
    }
  }
  return "Couldn't reach Orca's command line. Open Progress from the sidebar instead.";
}
