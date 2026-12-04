import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

// Whether a path from relative(root, target) leaves the root. "..notes" is a
// name inside it, not a step out.
export function outside(inside: string): boolean {
  return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
}

// Whether a path from relative(root, target) is in a .git folder, a nested
// checkout's included. Windows writes either separator, and Windows and macOS
// match names in any case.
export function inGitFolder(inside: string): boolean {
  return inside.split(/[\\/]/).some((name) => name.toLowerCase() === ".git");
}

// A `.git` entry: a folder in a checkout, a file in a linked worktree.
export function hasGitEntry(directory: string): boolean {
  return existsSync(join(directory, ".git"));
}

// The worktree root is the nearest directory with a `.git` entry. Outside git,
// use the directory. The command and the panel both start from here, so a
// Paseo project set at a subfolder of the repo still reads the file the agent
// writes.
export function findRoot(cwd: string): string {
  let directory = resolve(cwd);
  while (true) {
    if (hasGitEntry(directory)) return directory;
    const parent = dirname(directory);
    if (parent === directory) return resolve(cwd);
    directory = parent;
  }
}

// Paseo's own state, which this plugin never touches (#9, #90).
export function paseoStateRoot(home = homedir()): string {
  return join(home, ".local", "state", "paseo-progress");
}

// Path names match in any case on the platforms that match them in the file
// system, so a typed `Paseo-Progress` can't slip past the refusal.
function caseFolded(path: string): string {
  return process.platform === "darwin" || process.platform === "win32" ? path.toLowerCase() : path;
}

// The worktree a command records progress for (#90): an explicit --dashboard
// or FISHBONE_PROGRESS_DASHBOARD names the dashboard, so a worker in its own
// worktree can record on the coordinator's without cd-ing there. The path is
// resolved from where the command runs and may name a subfolder. A typo must
// never create an orphan dashboard, so the path has to exist as a folder and
// may not point into Paseo's state; the caller also checks it is a worktree or
// already has a Progress log.
export function dashboardRoot(cwd: string, dashboard: string | undefined): string | undefined {
  const target = dashboard?.trim();
  if (!target) return undefined;
  const wanted = resolve(cwd, target.replace(/^~(?=$|\/)/, homedir()));
  let real: string;
  try {
    real = realpathSync(wanted);
  } catch {
    throw new Error(`No dashboard at "${wanted}": that path does not exist. Give the coordinator's worktree path.`);
  }
  if (!statSync(real).isDirectory()) throw new Error(`No dashboard at "${wanted}": it is not a folder. Give the coordinator's worktree path.`);
  const paseo = paseoStateRoot();
  const fromPaseo = relative(caseFolded(paseo), caseFolded(real));
  if (!outside(fromPaseo)) {
    throw new Error(`Refusing dashboard "${wanted}": it is inside Paseo's state (${paseo}), which this plugin never touches. Give the coordinator's Orca worktree path.`);
  }
  return findRoot(real);
}

// The checkout a Claude Code subagent works in, `<repo>/.claude/worktrees/<name>`,
// or undefined for any other checkout. Claude Code gives an isolated subagent
// its own checkout there, in the repo's main checkout unless a WorktreeCreate
// hook moves it.
export function subagentCheckoutOf(cwd: string): string | undefined {
  const root = findRoot(cwd);
  const folder = dirname(root);
  return basename(folder) === "worktrees" && basename(dirname(folder)) === ".claude" ? root : undefined;
}

// The worktree a command records progress for when it names no dashboard.
// The user watches the dashboard of the Orca agent's workspace, which the
// launch hook names in PROGRESS_AGENT_CWD (#162), so progress from a
// subagent's checkout goes there.
export function progressRoot(cwd: string, agentCwd: string | undefined): string {
  return agentCwd && subagentCheckoutOf(cwd) ? findRoot(agentCwd) : findRoot(cwd);
}
