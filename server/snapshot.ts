// A report recorded for another worktree. The panel reads a deliverable
// only inside the focused workspace, so a file an agent wrote in its own
// checkout, or in a scratchpad, could never preview there. Recording one copies
// it into the dashboard's own attachment folder, outside the repo: the panel
// reads that folder and the worktree, nothing else, and the copy is what the
// user sees, so the report outlives the worktree that wrote it.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, realpathSync, renameSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { outside } from "./paths.ts";
import { findStore } from "./store.ts";

export const SNAPSHOT_FOLDER = "attachments";

// The most one copy may add to the dashboard's folder. Reports, screenshots and
// specs are far below it; something bigger belongs in a worktree or a link.
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;

// Where a dashboard keeps the files it was given from outside its worktree.
export function snapshotFolder(worktree: string): string {
  return join(findStore(worktree).directory, SNAPSHOT_FOLDER);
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
  | { state: "tooLarge"; bytes: number };

// Copy one file into the dashboard's attachment folder. Links are followed, so
// the copy holds the file itself; the copy is written under a temporary name
// and renamed, so a half-written report never looks finished and a link left at
// the name is replaced instead of written through. `name` is the name to give
// the copy, which a repair sets to what `resolveRecordedFile` looks up.
export function copyIntoAttachments(worktree: string, source: string, name = snapshotName(source)): CopyResult {
  let real: string;
  try {
    real = realpathSync(source);
  } catch {
    return { state: "missing" };
  }
  const info = statSync(real, { throwIfNoEntry: false });
  if (!info) return { state: "missing" };
  if (info.isDirectory()) return { state: "folder" };
  // Anything that isn't a regular file (a socket, a pipe, a device) has no
  // content to copy.
  if (!info.isFile()) return { state: "missing" };
  const folder = snapshotFolder(worktree);
  const already = realAttachmentFolder(worktree);
  if (already && !outside(relative(already, real))) return { state: "inside", path: real };
  if (info.size > MAX_SNAPSHOT_BYTES) return { state: "tooLarge", bytes: info.size };
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = join(folder, name);
  const temporary = join(folder, `.${name}.${process.pid}.tmp`);
  copyFileSync(real, temporary);
  renameSync(temporary, target);
  return { state: "copied", path: target, bytes: info.size };
}

function realAttachmentFolder(worktree: string): string | null {
  try {
    return realpathSync(snapshotFolder(worktree));
  } catch {
    return null;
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
  const folder = realAttachmentFolder(worktree);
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
