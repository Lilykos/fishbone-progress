// A report recorded for another worktree. The panel reads a deliverable
// only inside the focused workspace, so a file an agent wrote in its own
// checkout, or in a scratchpad, could never preview there. Recording one copies
// it into the dashboard's own attachment folder, outside the repo: the panel
// reads that folder and the worktree, nothing else, and the copy is what the
// user sees, so the report outlives the worktree that wrote it.
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { constants, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { type FileHandle, link, open, realpath, rm, stat, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { outside } from "./paths.ts";
import { type ExpectedFile, openVerified, type OpenTrace } from "./safe-open.ts";
import { findStore, stateRoot } from "./store.ts";

export const SNAPSHOT_FOLDER = "attachments";

// The most one copy may add to the dashboard's folder. Reports, screenshots and
// specs are far below it; something bigger belongs in a worktree or a link.
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;

// Where a dashboard keeps the files it was given from outside its worktree, as
// the path to write through and the real path to trust.
export type AttachmentsFolder = { lexical: string; real: string };

// A folder the plugin owns inside a dashboard's store, proven to be the plugin's
// own: the store resolves to a folder directly inside the plugin's state root
// and under the name the store computed, and the folder entry is a real folder,
// not a link. A store that was replaced by a link, or an entry that links
// somewhere else, is no folder at all: nothing is read from it and nothing is
// written through it. A folder that doesn't exist yet is named by its intended
// real path, which is where creating it puts it.
export function ownedFolder(worktree: string, name: string): AttachmentsFolder | null {
  const store = findStore(worktree).directory;
  const root = stateRoot();
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = root;
  }
  // A store that is there must be the plugin's own: directly under its state
  // root, under the name this worktree's store has. One that isn't there yet is
  // named by where creating it puts it.
  const storeEntry = lstatSync(store, { throwIfNoEntry: false });
  if (storeEntry?.isSymbolicLink() || (storeEntry && !storeEntry.isDirectory())) return null;
  let realStore = join(realRoot, basename(store));
  if (storeEntry) {
    try {
      realStore = realpathSync(store);
    } catch {
      return null;
    }
    if (dirname(realStore) !== realRoot || basename(realStore) !== basename(store)) return null;
  }
  const lexical = join(store, name);
  const entry = lstatSync(lexical, { throwIfNoEntry: false });
  if (entry?.isSymbolicLink() || (entry && !entry.isDirectory())) return null;
  const real = join(realStore, name);
  if (entry) {
    let resolved: string;
    try {
      resolved = realpathSync(lexical);
    } catch {
      return null;
    }
    if (resolved !== real) return null;
  }
  return { lexical, real };
}

// The dashboard's own attachment folder, under the same proof.
export function attachmentsFolder(worktree: string): AttachmentsFolder | null {
  return ownedFolder(worktree, SNAPSHOT_FOLDER);
}

// The copy's name: the file's own, with a fingerprint of the recorded path, so
// two reports called `review.md` never overwrite each other. A copy is named
// for the run and deliverable it was made for as well (see `snapshotNameFor`),
// and a name derived from the path alone is only the compatibility name of a
// copy made before that scoping existed.
export function snapshotName(recorded: string): string {
  const hash = createHash("sha1").update(recorded).digest("hex").slice(0, 8);
  const extension = extname(recorded).replace(/[^A-Za-z0-9.]/g, "").slice(0, 12);
  const stem = basename(recorded, extname(recorded)).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60) || "report";
  return `${stem}-${hash}${extension}`;
}

// What a copy belongs to: the run's id in the progress file (the line its
// `run.start` sits on, which never moves) and the deliverable's id, unique
// within that run. Both are what every reader has — the live dashboard's newest
// run, a run browser row, or the command writing the record.
export type CopyScope = { runId: number; deliverableId: string };

// A copy's name for one run and deliverable: the file's own name, a fingerprint
// of the recorded path, then the run and the deliverable. Two runs recording the
// same source get two copies, so neither can overwrite the other's reviewed
// report, and a copy is found again from the record that names it.
export function snapshotNameFor(recorded: string, scope: CopyScope): string {
  const base = snapshotName(recorded);
  const run = Number.isFinite(scope.runId) && scope.runId > 0 ? String(Math.trunc(scope.runId)) : "0";
  const id = scope.deliverableId.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 24) || "D";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? `${base.slice(0, dot)}-r${run}-${id}${base.slice(dot)}` : `${base}-r${run}-${id}`;
}

// The names a copy may have for this recorded path: the run-scoped one first,
// then the path-only name older copies carry.
function copyNames(recorded: string, scope?: CopyScope): string[] {
  return scope ? [snapshotNameFor(recorded, scope), snapshotName(recorded)] : [snapshotName(recorded)];
}

// A seam for the destination side of a write: it runs after the destination
// folder's identity is anchored and before the new file is created, where a test
// can swap the folder for a link.
export type WriteTrace = { afterAnchor?(): void };

export type CopyResult =
  // The dashboard's own copy, at the path to record.
  | { state: "copied"; path: string; bytes: number; source: string }
  // Already in the dashboard's attachment folder: record it where it is.
  | { state: "inside"; path: string }
  | { state: "missing" }
  // A pipe, socket or device: not a file to copy.
  | { state: "special" }
  | { state: "folder" }
  | { state: "tooLarge"; bytes: number }
  // The source changed into a link or another file while it was being read.
  | { state: "changed" }
  // The dashboard's attachment folder is not the plugin's own any more (a link
  // where its store or its folder should be), so nothing is written there.
  | { state: "unavailable" };

// Copy one file into the dashboard's attachment folder. The source is opened
// once and the copy is made from that handle, of exactly the size the handle
// reported, so a file or folder swapped for a link mid-copy can neither widen
// the copy nor slip past the limit. The copy is written under a temporary name
// and linked into place only if its name is free, so a half-written report never
// looks finished, a link left at the name is never written through, and an
// existing copy is not rewritten. `name` is the name to give
// the copy, which a repair sets to what `resolveRecordedFile` looks up.
export async function copyIntoAttachments(
  worktree: string,
  source: string,
  options: { name?: string; expect?: ExpectedFile; trace?: OpenTrace & WriteTrace } = {},
): Promise<CopyResult> {
  const { name = snapshotName(source), expect, trace } = options;
  const opened = await openVerified(source, { expect, trace });
  if (opened.state === "missing") return { state: "missing" };
  if (opened.state === "outside" || opened.state === "changed") return { state: "changed" };
  if (opened.state === "directory") return { state: "folder" };
  if (opened.state === "special") return { state: "special" };
  const { handle, real, info } = opened;
  try {
    // Anything that isn't a regular file (a socket, a pipe, a device) has no
    // content to copy.
    if (!info.isFile()) return { state: "missing" };
    const folder = attachmentsFolder(worktree);
    if (!folder) return { state: "unavailable" };
    if (!outside(relative(folder.real, real))) return { state: "inside", path: real };
    if (info.size > MAX_SNAPSHOT_BYTES) return { state: "tooLarge", bytes: info.size };
    trace?.afterCheck?.();
    mkdirSync(folder.lexical, { recursive: true, mode: 0o700 });
    // The size the handle reported is the whole copy: content appended after the
    // check is not read, so the limit means what it says. A read that comes up
    // short is a source that changed under us, not a smaller report: nothing is
    // published.
    const content = Buffer.alloc(info.size);
    let read = 0;
    while (read < content.length) {
      const { bytesRead } = await handle.read(content, read, content.length - read, read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== info.size) return { state: "changed" };
    const target = await writeOwnedFile(folder, name, content, trace);
    if (!target) return { state: "unavailable" };
    return { state: "copied", path: target, bytes: read, source: real };
  } finally {
    await handle.close().catch(() => {});
  }
}

export type RecordedFile =
  // A file the panel may read: inside the worktree, the dashboard's own copy at
  // the recorded path, or the copy a repair made of a path it may not read.
  // `root` is the base relative links in it resolve from; `rootReal` is the same
  // root as the canonical path captured here, to hand to `openVerified` so it is
  // never resolved again (a root renamed and replaced by a link after this point
  // cannot widen the read).
  | { state: "present"; real: string; root: string; rootReal: string; copy: boolean; repaired: boolean }
  | { state: "missing" }
  | { state: "outside" };

// Where a recorded path may be read from: the worktree the dashboard belongs
// to, or the dashboard's own attachment folder. Nothing else, whatever the log
// says, and links are resolved first so neither can be stepped out of.
export function resolveRecordedFile(worktree: string, recorded: string, scope?: CopyScope): RecordedFile {
  let realWorktree: string;
  try {
    realWorktree = realpathSync(worktree);
  } catch {
    return { state: "missing" };
  }
  let realTarget: string | null = null;
  try {
    realTarget = realpathSync(resolve(worktree, recorded));
  } catch {
    realTarget = null;
  }
  if (realTarget && !outside(relative(realWorktree, realTarget)))
    return { state: "present", real: realTarget, root: worktree, rootReal: realWorktree, copy: false, repaired: false };
  const folder = attachmentsFolder(worktree)?.real ?? null;
  if (realTarget && folder && !outside(relative(folder, realTarget)))
    return { state: "present", real: realTarget, root: folder, rootReal: folder, copy: true, repaired: false };
  // The copy a repair made for a path outside the worktree: the run's record is
  // left as written, so the panel finds the file by the name the repair gave it.
  // That name carries the run and deliverable it was made for, so one run's
  // repaired report is never the bytes another run reads; a copy made before
  // that scoping is found under the path-only name, for compatibility.
  if (folder) {
    for (const name of copyNames(recorded, scope)) {
      let repaired: string | null = null;
      try {
        repaired = realpathSync(join(folder, name));
      } catch {
        repaired = null;
      }
      if (repaired && !outside(relative(folder, repaired)))
        return { state: "present", real: repaired, root: folder, rootReal: folder, copy: true, repaired: true };
    }
  }
  return realTarget ? { state: "outside" } : { state: "missing" };
}

// Write a new file into a folder the plugin owns, anchored by the folder itself:
// the folder is opened once and its identity checked, the new file is created
// without following a link or replacing anything, and before a single byte is
// written the file is proven to be inside the anchored folder. A folder swapped
// for a link mid-write is refused, and whatever was created through the link is
// removed. There is no `openat` here, so this is the bound rather than a proof:
// a destination swap is caught before any content is written, and again under
// the final name.
export async function writeOwnedFile(folder: AttachmentsFolder, name: string, content: Buffer, trace?: WriteTrace): Promise<string | null> {
  const directory = await open(folder.lexical, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null);
  if (!directory) return null;
  const temporary = join(folder.lexical, `.${name}.${randomUUID()}.tmp`);
  let file: FileHandle | null = null;
  let placed = false;
  try {
    const [info, current] = await Promise.all([directory.stat(), realpath(folder.lexical).catch(() => null)]);
    const anchor = current === folder.real ? await stat(folder.real).catch(() => null) : null;
    if (!info.isDirectory() || !anchor || anchor.dev !== info.dev || anchor.ino !== info.ino) return null;
    trace?.afterAnchor?.();
    file = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600).catch(() => null);
    if (!file) return null;
    // Before a single byte, the new file has to be inside the anchored folder:
    // a folder swapped for a link after the check above is caught here, and the
    // empty file created through the link is removed below.
    const created = await file.stat().catch(() => null);
    const where = await realpath(temporary).catch(() => null);
    const at = where ? await stat(where).catch(() => null) : null;
    if (!created || !where || outside(relative(folder.real, where)) || !at || at.dev !== created.dev || at.ino !== created.ino) return null;
    await file.writeFile(content);
    await file.close();
    file = null;
    const still = await realpath(temporary).catch(() => null);
    if (!still || outside(relative(folder.real, still))) return null;
    const target = join(folder.lexical, name);
    // Immutable: a name already taken is not rewritten. The first copy made for
    // that run and deliverable stays the copy — publishing again links the new
    // file into place, and a name that exists keeps its bytes.
    const took = await link(temporary, target).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
        return false;
      },
    );
    await unlink(temporary).catch(() => {});
    placed = true;
    const final = await realpath(target).catch(() => null);
    if (!final || outside(relative(folder.real, final))) return null;
    if (!took) {
      const existing = await stat(final).catch(() => null);
      if (!existing?.isFile()) return null;
    }
    return target;
  } finally {
    await file?.close().catch(() => {});
    if (!placed) await rm(temporary, { force: true }).catch(() => {});
    // The folder handle was only there to anchor the write; leaving it open
    // leaks a descriptor on every refused copy.
    await directory.close().catch(() => {});
  }
}
