// A report recorded for another worktree. The panel reads a deliverable
// only inside the focused workspace, so a file an agent wrote in its own
// checkout, or in a scratchpad, could never preview there. Recording one copies
// it into the dashboard's own attachment folder, outside the repo: the panel
// reads that folder and the worktree, nothing else, and the copy is what the
// user sees, so the report outlives the worktree that wrote it.
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { mkdirSync, realpathSync } from "node:fs";
import { open, rename, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { outside } from "./paths.ts";
import { openVerified } from "./safe-open.ts";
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
  | { state: "tooLarge"; bytes: number }
  // The source changed into a link or another file while it was being opened.
  | { state: "changed" };

// Copy one file into the dashboard's attachment folder. The source is opened
// once and the copy is made from that handle, of exactly the size the handle
// reported, so a file or folder swapped for a link mid-copy can neither widen
// the copy nor slip past the limit. The copy is written under a temporary name
// and renamed, so a half-written report never looks finished and a link left at
// the name is replaced instead of written through. `name` is the name to give
// the copy, which a repair sets to what `resolveRecordedFile` looks up.
export async function copyIntoAttachments(worktree: string, source: string, name = snapshotName(source)): Promise<CopyResult> {
  const opened = await openVerified(source);
  if (opened.state === "missing") return { state: "missing" };
  if (opened.state === "outside") return { state: "changed" };
  if (opened.state === "directory") return { state: "folder" };
  const { handle, real, info } = opened;
  try {
    // Anything that isn't a regular file (a socket, a pipe, a device) has no
    // content to copy.
    if (!info.isFile()) return { state: "missing" };
    const folder = snapshotFolder(worktree);
    const already = realAttachmentFolder(worktree);
    if (already && !outside(relative(already, real))) return { state: "inside", path: real };
    if (info.size > MAX_SNAPSHOT_BYTES) return { state: "tooLarge", bytes: info.size };
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    // The size the handle reported is the whole copy: content appended after
    // the check is not read, so the limit means what it says.
    const content = Buffer.alloc(info.size);
    let read = 0;
    while (read < content.length) {
      const { bytesRead } = await handle.read(content, read, content.length - read, read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    const target = join(folder, name);
    const temporary = join(folder, `.${name}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, content.subarray(0, read));
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
    return { state: "copied", path: target, bytes: read };
  } finally {
    await handle.close().catch(() => {});
  }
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
