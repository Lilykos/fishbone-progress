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
// Exported for tests.
export function paseoStateRoot(home = homedir()): string {
  return join(home, ".local", "state", "paseo-progress");
}

// Path names match in any case on the platforms that match them in the file
// system, so a typed `Paseo-Progress` can't slip past the refusal.
function caseFolded(path: string): string {
  return process.platform === "darwin" || process.platform === "win32" ? path.toLowerCase() : path;
}

// The one containment predicate (#296): whether `path` is `root` itself or
// inside it. Every caller used to spell this `!outside(relative(root, path))`
// by hand, and only the Paseo refusal folded case, so the same folder could
// be inside in one module and out in another. Both paths are folded here, the
// one place that decides case; callers pass resolved paths, so a symlink has
// already been settled by the time this runs -- this says nothing about links.
// The fold follows the platform, not the volume: on a case-sensitive volume
// under darwin/win32, differently-cased spellings still count as inside
// (`/w/Foo` contains `/w/foo/x`). That is the #296 decision -- one rule
// everywhere -- recorded here so it is never mistaken for exact matching.
export function isInside(root: string, path: string): boolean {
  return !outside(relative(caseFolded(root), caseFolded(path)));
}

// A path as the filesystem means it, for comparing two spellings by string:
// links resolved when the path is there, trailing separators gone, and the
// same case on a volume that ignores case. This is what lets a claim's pane
// path meet the path `workspace.list` names (#96 F3). The cache is small and
// cleared rather than grown: a claim names one workspace, and a scan lists a
// few. Only a resolved path is cached -- a lexical fallback for a path that
// isn't there yet would keep comparing it as its own spelling after it is
// created, which is how a symlink spelling probed early used to mismatch the
// folder it later named (#296).
const canonicalPaths = new Map<string, string>();
export function canonicalForCompare(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "") || path;
  const cached = canonicalPaths.get(trimmed);
  if (cached !== undefined) return cached;
  let resolved = trimmed;
  let real = false;
  try {
    resolved = realpathSync(trimmed);
    real = true;
  } catch {
    // A worktree that is gone, or a path this worker can't read: compare what
    // was recorded, which only ever matches an identical record.
  }
  const compared = caseFolded(resolved.replace(/[\\/]+$/, "") || resolved);
  if (real) {
    if (canonicalPaths.size >= 512) canonicalPaths.clear();
    canonicalPaths.set(trimmed, compared);
  }
  return compared;
}

// A leading `~` alone or before a slash names the home folder; `~user` and a
// `~` anywhere else are left as written. The one spelling of this (#296):
// the dashboard, install and uninstall paths all expand it here.
export function expandHome(target: string, home: string = homedir()): string {
  return target.replace(/^~(?=$|\/)/, () => home);
}

// Where `target` is rooted for a containment check, when the target may not
// exist yet and so has no canonical path of its own: the spelling of the
// worktree that contains `cwd`, even when an ancestor of that spelling is a
// symlink (for example /tmp on macOS), resolved under the root's canonical
// path. Outside that root, the target rooted at the cwd's canonical path --
// an absolute target is itself. This is the loop `recordPath` in cli.ts used
// to hand-roll (#296); the caller still checks the result with `isInside`,
// and a target that does exist is judged by its real path instead.
export function rootedPath(root: string, cwd: string, target: string): string {
  const canonicalRoot = realpathSync(root);
  const absolute = resolve(cwd, target);
  let lexicalRoot = resolve(cwd);
  while (canonicalForCompare(lexicalRoot) !== caseFolded(canonicalRoot)) {
    const parent = dirname(lexicalRoot);
    if (parent === lexicalRoot) return resolve(realpathSync(cwd), target);
    lexicalRoot = parent;
  }
  const fromRoot = relative(lexicalRoot, absolute);
  return outside(fromRoot) ? resolve(realpathSync(cwd), target) : resolve(canonicalRoot, fromRoot);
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
  const wanted = resolve(cwd, expandHome(target));
  let real: string;
  try {
    real = realpathSync(wanted);
  } catch {
    throw new Error(`No dashboard at "${wanted}": that path does not exist. Give the coordinator's worktree path.`);
  }
  if (!statSync(real).isDirectory()) throw new Error(`No dashboard at "${wanted}": it is not a folder. Give the coordinator's worktree path.`);
  const paseo = paseoStateRoot();
  if (isInside(paseo, real)) {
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
