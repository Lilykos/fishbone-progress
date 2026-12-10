// Shared helpers for starting programs and changing files. CLI, snapshot, and
// open entry points also perform I/O and enforce their own boundaries.
//
// A program starts in LAUNCH_FOLDER unless the caller names a folder it has a
// reason for. Windows looks for a program in the folder it starts in before
// PATH, and a relative PATH entry resolves against that folder, so a bare name
// started in a worktree could run a program the repo committed.
//
// A file change names a folder the caller trusts (the plugin's state folder, a
// folder in the user's home, a worktree's real path) and a relative name
// inside it. The name can't climb out with `..`, and no folder between the two
// may be a link, which a cloned repo could commit to lead the change elsewhere.
// For the writes that follow a final component (append, plain truncate) the
// final component may not be a link either (#293): they reject it instead of
// writing through it. An atomic write renames over the link, replacing it.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, chmod, lstat, mkdir, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, sep } from "node:path";
import { promisify } from "node:util";

// Exported for tests.
export const LAUNCH_FOLDER = dirname(process.execPath);

type RunOptions = { cwd?: string; timeout?: number; maxBuffer?: number };

// #293: every program started here is bounded. 30 s is a generous backstop for
// the local programs this file launches (plutil, open); a caller that has
// measured its program names its own limit instead (git 10 s in store.ts,
// `orca agent show` 8 s in cli.ts, skillshare 60 s).
const RUN_PROGRAM_TIMEOUT_MS = 30_000;

export function runProgram(program: string, args: readonly string[], { cwd = LAUNCH_FOLDER, timeout = RUN_PROGRAM_TIMEOUT_MS, ...options }: RunOptions = {}) {
  return promisify(execFile)(program, args, { ...options, timeout, cwd, encoding: "utf8" });
}

type ProgramResult = { code: number; stdout: string; stderr: string };

// #297: the one {code, stdout, stderr} unwrap. `code` is the program's exit
// code, or -1 when it never exited normally — it was missing, was stopped at
// its timeout, or printed past maxBuffer. Output the program produced before
// failing is kept; stderr falls back to the failure's own message when the
// program printed nothing there (a spawn failure explains itself that way).
//
// This helper never throws, and that is a deliberate split: callers for whom
// a failed program is data swallow here and read the code (store's git,
// skillshare), while callers that must not proceed on failure keep
// runProgram's throw — or turn a non-zero code back into one, as open-panel's
// candidate loop and the CLI's agent lookup do at their own layer.
export async function runProgramResult(program: string, args: readonly string[], options: RunOptions = {}): Promise<ProgramResult> {
  try {
    const { stdout, stderr } = await runProgram(program, args, options);
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code?: unknown; stdout?: unknown; stderr?: unknown; message?: unknown };
    return {
      code: typeof failed.code === "number" ? failed.code : -1,
      stdout: typeof failed.stdout === "string" ? failed.stdout : "",
      stderr: typeof failed.stderr === "string" && failed.stderr ? failed.stderr : typeof failed.message === "string" ? failed.message : "",
    };
  }
}

function stepsOf(folder: string, name: string): string[] {
  if (isAbsolute(name) || name.split(/[\\/]/).includes("..")) throw new Error(`${name} is not a name inside ${folder}.`);
  return name.split(sep);
}

async function placeIn(folder: string, name: string, { rejectFinalLink = false }: { rejectFinalLink?: boolean } = {}): Promise<string> {
  const steps = stepsOf(folder, name);
  let step = folder;
  for (const part of steps.slice(0, -1)) {
    step = join(step, part);
    if ((await lstat(step).catch(() => null))?.isSymbolicLink()) throw new Error(`${step} is a link, so nothing was written through it.`);
  }
  const path = join(folder, name);
  if (rejectFinalLink && (await lstat(path).catch(() => null))?.isSymbolicLink())
    throw new Error(`${path} is a link, so nothing was written through it.`);
  return path;
}

// `atomic` writes beside the file, then renames over it: readers see the old
// file or the new one, never half of one, and a link at the file is replaced
// instead of written through. A plain write refuses a link at the file
// (#293). `mode` is the file's permission on creation, and tightens an
// existing file to it afterwards (best effort: privacy must never fail the
// write that asked for it).
export async function writeFileIn(folder: string, name: string, text: string, { atomic = false, executable = false, mode }: { atomic?: boolean; executable?: boolean; mode?: number } = {}): Promise<void> {
  const path = await placeIn(folder, name, { rejectFinalLink: !atomic });
  await mkdir(dirname(path), { recursive: true });
  const fileOptions = mode === undefined ? undefined : { mode };
  if (!atomic) {
    await writeFile(path, text, fileOptions);
  } else {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, text, fileOptions);
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (mode !== undefined && !executable) await chmod(path, mode).catch(() => {});
  if (executable) await chmod(path, 0o755);
}

export async function appendFileIn(folder: string, name: string, text: string, { mode }: { mode?: number } = {}): Promise<void> {
  const path = await placeIn(folder, name, { rejectFinalLink: true });
  await appendFile(path, text, mode === undefined ? undefined : { mode });
  if (mode !== undefined) await chmod(path, mode).catch(() => {});
}

// The trusted folder itself, with any missing parents. With `mode`, folders
// are created private and an existing folder is tightened to it on open, so
// an upgrade closes a folder an older version left world-readable (#293).
// The tightening is best effort, like the file mode above.
export async function makeFolder(folder: string, { mode }: { mode?: number } = {}): Promise<void> {
  await mkdir(folder, { recursive: true, ...(mode === undefined ? {} : { mode }) });
  if (mode !== undefined) await chmod(folder, mode).catch(() => {});
}

// Fails with EEXIST when the folder is already there, so only one caller makes it.
export async function createFolderIn(folder: string, name: string): Promise<void> {
  await mkdir(await placeIn(folder, name));
}

// Makes each missing folder of `name` one at a time. Null when any of them is
// a link or a file.
export async function makeFoldersIn(folder: string, name: string): Promise<string | null> {
  let directory = folder;
  for (const part of stepsOf(folder, name)) {
    directory = join(directory, part);
    const info = await lstat(directory).catch(() => null);
    if (!info) await mkdir(directory);
    else if (!info.isDirectory()) return null;
  }
  return directory;
}

export async function removeIn(folder: string, name: string, { recursive = false } = {}): Promise<void> {
  await rm(await placeIn(folder, name), { recursive, force: true });
}

// A junction on Windows, where a folder symlink needs admin rights or
// Developer Mode. Other systems ignore the type and make a symlink.
export async function linkFolderIn(folder: string, name: string, target: string): Promise<void> {
  const path = await placeIn(folder, name);
  await mkdir(dirname(path), { recursive: true });
  await symlink(target, path, "junction");
}

export async function removeLinkIn(folder: string, name: string): Promise<void> {
  await unlink(await placeIn(folder, name));
}
