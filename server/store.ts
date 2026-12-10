// Where a worktree's progress files live, and the run history a repo can opt
// in to saving. The working files never touch the repo: they live outside it,
// one folder per worktree, so git never sees them and nothing needs hiding.
// Only runs the user asks to save are written into the repo, one file per run.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, normalize, resolve } from "node:path";
import * as z from "zod";
import { latestRun, parseProgress } from "../shared/dashboard.ts";
import { PLUGIN_ID } from "../shared/plugin-id.ts";
import type { SaveStatus } from "../shared/rpc.ts";
import { readJsonState, writeJsonState } from "./json-state.ts";
import { hasGitEntry, inGitFolder, outside } from "./paths.ts";
import { makeFolder, makeFoldersIn, removeIn, runProgramResult, writeFileIn } from "./system.ts";

const SAVE_RUNS_KEY = `${PLUGIN_ID}.saveRuns`;
// Orca (#58): the result of the last save of the run, beside the working file
// and outside the repo, so the panel can say what actually happened.
const SAVE_STATUS_NAME = "history-save.json";

// `directory` holds the working files. `shown` names it for people.
export type Store = { directory: string; shown: string };

// Git runs in the worktree through -C, never from it: a cloned repo can commit a git.exe.
// #293: bounded like every other subprocess — local git answers in
// milliseconds, so 10 s (over the 8 s `orca agent show` precedent) is generous
// headroom that still stops a hung git from stalling a panel poll or a save.
const GIT_TIMEOUT_MS = 10_000;

export async function git(root: string, args: string[]): Promise<{ code: number; stdout: string }> {
  const { code, stdout } = await runProgramResult("git", ["-C", resolve(root), ...args], { timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024 });
  return { code, stdout };
}

// The plugin's per-user folder on this computer. Deliberately not
// $XDG_STATE_HOME (#293): existing installs already live here, and the CLI,
// panel worker and launcher must all name the same folder — honouring XDG
// now would move the state out from under upgraded installs and read as
// data loss. Adding XDG support later must arrive as a migration, not a
// path change.
export function stateRoot(home = homedir()): string {
  return join(home, ".local", "state", PLUGIN_ID);
}

// One folder per worktree on this computer, named so a person can tell which
// worktree it belongs to.
export function outsideDirectory(root: string, home = homedir()): string {
  let real = root;
  try {
    real = realpathSync(root);
  } catch {}
  const hash = createHash("sha1").update(real).digest("hex").slice(0, 8);
  return join(stateRoot(home), `${basename(real)}-${hash}`);
}

// The worktree's working files, always outside the repo. Progress never reads
// a repo's .scratch, where 0.1.x kept them: a cloned repo could put anything there.
export function findStore(root: string, home = homedir()): Store {
  const directory = outsideDirectory(root, home);
  return { directory, shown: directory.startsWith(home) ? `~${directory.slice(home.length)}` : directory };
}

// The repo's saved-history folder, kept in its local git config, which every
// worktree of the repo shares and nothing commits. Polls cost one stat; git
// runs again only when the config file changes. A worktree with no .git
// entry is no repo; when git fails in one that has it, the next poll asks again.
const configFiles = new Map<string, string>();
const savedFolders = new Map<string, { mtimeMs: number; folder: string | null }>();

async function configFile(root: string): Promise<string | null> {
  if (!hasGitEntry(root)) return null;
  if (!configFiles.has(root)) {
    const { code, stdout } = await git(root, ["rev-parse", "--git-common-dir"]);
    if (code !== 0) return null;
    configFiles.set(root, join(resolve(root, stdout.trim()), "config"));
  }
  return configFiles.get(root)!;
}

// Whether git answers for the worktree's repo, which saving run history needs.
export async function inGitRepo(root: string): Promise<boolean> {
  return (await configFile(root)) !== null;
}

// The folder runs are saved to, relative to the worktree root, or null. A
// folder set outside Orca gets the same check as one picked in it.
export async function historyFolder(root: string): Promise<string | null> {
  const file = await configFile(root);
  if (file === null) return null;
  const mtimeMs = (await stat(file).catch(() => null))?.mtimeMs ?? 0;
  const cached = savedFolders.get(file);
  if (cached && cached.mtimeMs === mtimeMs) return cached.folder;
  const { stdout } = await git(root, ["config", "--get", SAVE_RUNS_KEY]);
  const checked = checkFolder(stdout);
  const folder = "folder" in checked ? checked.folder : null;
  savedFolders.set(file, { mtimeMs, folder });
  return folder;
}

// A folder the user picked, as a clean path inside the worktree, or why not.
function checkFolder(raw: string): { folder: string } | { error: string } {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return { error: "Choose a folder" };
  const folder = normalize(trimmed);
  if (outside(folder) || folder === ".") return { error: "Choose a folder inside the repo" };
  if (inGitFolder(folder)) return { error: "Choose a folder outside .git" };
  return { folder };
}

// Starts or stops saving runs for the whole repo. Files already saved stay.
export async function setHistoryFolder(root: string, raw: string | null): Promise<string | null> {
  if (raw === null) {
    const { code } = await git(root, ["config", "--local", "--unset-all", SAVE_RUNS_KEY]);
    // 5: it wasn't set, which is what was asked for.
    if (code !== 0 && code !== 5) throw new Error("Could not change this repo's git settings.");
    // Orca (#58): stopping forgets the last save, so picking the folder again
    // doesn't show an old result until a save actually happens again.
    await forgetSave(root);
    return null;
  }
  const checked = checkFolder(raw);
  if ("error" in checked) throw new Error(checked.error);
  const { code } = await git(root, ["config", "--local", SAVE_RUNS_KEY, checked.folder]);
  if (code !== 0) throw new Error("Could not save this in the repo's git settings. Is it a git repo?");
  return checked.folder;
}

// "20261001-064512-warn-when-scratch.jsonl": when the run started, then its
// title as it was at the start, so the name never changes and two runs never
// share one.
// Exported for tests.
export function runFileName(startedAt: string, title: string): string {
  const stamp = startedAt
    .replace(/\.\d+Z$/, "")
    .replace(/[-:]/g, "")
    .replace("T", "-");
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${stamp}${slug ? `-${slug}` : ""}.jsonl`;
}

// After each change: when the repo saves runs, rewrite the current run's file
// with every event from its start. Runs before the first start aren't saved.
// A save that can't happen is recorded, never thrown: the event itself is
// already in the working file, and the agent's command must not fail for it.
export async function saveRunCopy(root: string, text: string): Promise<void> {
  const folder = await historyFolder(root);
  if (!folder) return;
  // The run the dashboard shows. A start line it can't read is no run.
  const [start] = latestRun(parseProgress(text).events);
  if (start?.event.type !== "run.start") return;
  const at = new Date().toISOString();
  const lines = text
    .split("\n")
    .slice(start.line - 1)
    .filter((line) => line.trim());
  // The saved-runs folder in the real worktree, made one step at a time. None
  // when any step is a link or a file: a cloned repo can commit a link that
  // leads out of it. A folder that can't be made (a read-only parent, a full
  // disk) is a failed save like any other: recorded, never thrown, so the
  // agent's command still succeeds with its event already saved.
  let directory: string | null = null;
  try {
    directory = await makeFoldersIn(await realpath(root), folder);
  } catch (error) {
    return recordSave(root, { folder, ok: false, at, problem: saveProblem(error) });
  }
  if (!directory) return recordSave(root, { folder, ok: false, at, problem: "folderUnusable" });
  try {
    // A rename replaces a link at the run's file instead of writing through it.
    await writeFileIn(directory, runFileName(start.event.ts, start.event.title), `${lines.join("\n")}\n`, { atomic: true });
  } catch {
    return recordSave(root, { folder, ok: false, at, problem: "writeFailed" });
  }
  await recordSave(root, { folder, ok: true, at });
}

// A step that is a file, or a folder something else made first, says the folder
// can't be used; anything else (a read-only parent, a full disk) is a write
// that failed.
function saveProblem(error: unknown): NonNullable<SaveStatus["problem"]> {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOTDIR" || code === "EEXIST" ? "folderUnusable" : "writeFailed";
}

// The last save's status as its schema (#297, replacing the hand-rolled
// field checks with the same accept/reject line, pinned in store.test.ts):
// folder a string, ok a boolean, at a string a date parses — anything else
// is no status. The problem is read loosely on purpose: on a failed save an
// unknown problem (an older or newer version's, a hand edit) is dropped and
// the failure still counts, and a success never carries one. Unknown fields
// are left out either way.
const saveStatusSchema = z
  .object({
    folder: z.string(),
    ok: z.boolean(),
    at: z.string().refine((at) => !Number.isNaN(Date.parse(at))),
    problem: z.unknown().optional(),
  })
  .transform(({ folder, ok, at, problem }): SaveStatus => {
    if (ok) return { folder, ok: true, at };
    return problem === "folderUnusable" || problem === "writeFailed" ? { folder, ok: false, at, problem } : { folder, ok: false, at };
  });

// The last save of a run into the chosen folder, as the panel shows it. A
// status file we can't read (an older or newer version's, a hand edit) is no
// status rather than a crash.
export async function lastSaveStatus(root: string): Promise<SaveStatus | null> {
  return readJsonState(join(findStore(root).directory, SAVE_STATUS_NAME), saveStatusSchema, null);
}

// Drops the record of the last save. Nothing is saved after a stop, so the
// next pick starts clean.
async function forgetSave(root: string): Promise<void> {
  try {
    await removeIn(findStore(root).directory, SAVE_STATUS_NAME);
  } catch {}
}

// Kept beside the working files. A status nobody can read must never make a
// command fail, so this swallows its own errors.
async function recordSave(root: string, status: SaveStatus): Promise<void> {
  const { directory } = findStore(root);
  try {
    await makeFolder(directory, { mode: 0o700 });
    await writeJsonState(directory, SAVE_STATUS_NAME, status, { mode: 0o600 });
  } catch {}
}

// The folders directly inside one folder of the worktree ("" is the top), for
// the folder picker. .git folders are left out; so are links, which could leave the repo.
export async function listFolders(root: string, folder: string): Promise<{ folder: string; folders: string[] }> {
  const checked = folder === "" ? { folder: "" } : checkFolder(folder);
  if ("error" in checked) throw new Error(checked.error);
  const entries = await readdir(join(root, checked.folder), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const folders = entries.filter((entry) => entry.isDirectory() && !inGitFolder(entry.name)).map((entry) => entry.name);
  return { folder: checked.folder, folders: folders.toSorted((a, b) => a.localeCompare(b)) };
}
