// A report recorded for another worktree. The panel reads a deliverable
// only inside the focused workspace, so a file an agent wrote in its own
// checkout, or in a scratchpad, could never preview there. Recording one copies
// it into the dashboard's own attachment folder, outside the repo: the panel
// reads that folder and the worktree, nothing else, and the copy is what the
// user sees, so the report outlives the worktree that wrote it.
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { constants, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { outside } from "./paths.ts";
import { openVerified, type OpenTrace } from "./safe-open.ts";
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

// The copy's name: the file's own, with a fingerprint of the recorded path,
// so two reports called `review.md` never overwrite each other and recording
// the same one again replaces its copy instead of making a second. The panel
// looks this name up for a path it may not read, so a copy made for a
// report recorded before that still works, in the run it was recorded in and
// in every earlier one.
export function snapshotName(recorded: string): string {
  const hash = createHash("sha1").update(recorded).digest("hex").slice(0, 8);
  const extension = extname(recorded).replace(/[^A-Za-z0-9.]/g, "").slice(0, 12);
  const stem = basename(recorded, extname(recorded)).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60) || "report";
  return `${stem}-${hash}${extension}`;
}

export type CopyResult =
  // The dashboard's own copy, at the path to record.
  | { state: "copied"; path: string; bytes: number }
  // Already in the dashboard's attachment folder: record it where it is.
  | { state: "inside"; path: string }
  | { state: "missing" }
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
// and renamed, so a half-written report never looks finished and a link left at
// the name is replaced instead of written through. `name` is the name to give
// the copy, which a repair sets to what `resolveRecordedFile` looks up.
export async function copyIntoAttachments(worktree: string, source: string, name = snapshotName(source), trace?: OpenTrace): Promise<CopyResult> {
  const opened = await openVerified(source, { trace });
  if (opened.state === "missing") return { state: "missing" };
  if (opened.state === "outside") return { state: "changed" };
  if (opened.state === "directory") return { state: "folder" };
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
    // Created through the store's own path, and never through a link left at
    // the folder's name.
    if (lstatSync(folder.lexical, { throwIfNoEntry: false })?.isSymbolicLink()) return { state: "unavailable" };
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
    const target = join(folder.lexical, name);
    const temporary = join(folder.lexical, `.${name}.${randomUUID()}.tmp`);
    let written = false;
    try {
      // A new name, opened without following a link and refusing an existing
      // file, so a half-written report never looks finished and a link at the
      // name is replaced by the rename instead of written through.
      const file = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      try {
        await file.writeFile(content);
      } finally {
        await file.close().catch(() => {});
      }
      await rename(temporary, target);
      written = true;
    } finally {
      if (!written) await rm(temporary, { force: true });
    }
    return { state: "copied", path: target, bytes: read };
  } finally {
    await handle.close().catch(() => {});
  }
}

export type RecordedFile =
  // A file the panel may read: inside the worktree, the dashboard's own copy at
  // the recorded path, or the copy a repair made of a path it may not read.
  | { state: "present"; real: string; root: string; copy: boolean; repaired: boolean }
  | { state: "missing" }
  | { state: "outside" };

// Where a recorded path may be read from: the worktree the dashboard belongs
// to, or the dashboard's own attachment folder. Nothing else, whatever the log
// says, and links are resolved first so neither can be stepped out of.
export function resolveRecordedFile(worktree: string, recorded: string): RecordedFile {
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
  if (realTarget && !outside(relative(realWorktree, realTarget))) return { state: "present", real: realTarget, root: worktree, copy: false, repaired: false };
  const folder = attachmentsFolder(worktree)?.real ?? null;
  if (realTarget && folder && !outside(relative(folder, realTarget))) return { state: "present", real: realTarget, root: folder, copy: true, repaired: false };
  // The copy a repair made for a path outside the worktree: the run's record is
  // left as written, so the panel finds the file by its recorded name.
  let repaired: string | null = null;
  if (folder) {
    try {
      repaired = realpathSync(join(folder, snapshotName(recorded)));
    } catch {
      repaired = null;
    }
  }
  if (folder && repaired && !outside(relative(folder, repaired))) return { state: "present", real: repaired, root: folder, copy: true, repaired: true };
  return realTarget ? { state: "outside" } : { state: "missing" };
}
