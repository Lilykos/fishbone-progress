// Reading a file the plugin has decided it may read. The decision is about a
// path — inside the worktree, or inside the dashboard's own attachments — and a
// path can be swapped between the decision and the read (a file replaced by a
// link, a folder on the way replaced by one). So the file is opened once, then
// the opened handle is proven to be the file the validated path still names, and
// to still be inside the root; every byte comes from that handle, and the size
// comes from it too, so a swap can neither widen the read nor slip past a limit.
import { constants } from "node:fs";
import { type Stats } from "node:fs";
import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { relative } from "node:path";
import { outside } from "./paths.ts";

export type OpenedFile =
  | { state: "opened"; handle: FileHandle; real: string; info: Stats }
  // A folder: opening it proves it is inside the root, but Node reads names
  // through a path, so a listing stays path-based (names only, never content).
  | { state: "directory"; real: string; info: Stats }
  // Something that isn't a regular file or a folder (a pipe, a socket, a
  // device): reading it can block for ever or never end, so no handle is
  // returned for it.
  | { state: "special" }
  // The file the identity check expected is no longer the file at this path.
  | { state: "changed" }
  | { state: "missing" }
  | { state: "outside" };

// A file the caller already confirmed: the canonical path it read, and the
// identity (`dev`/`ino`) of the file that was there. An import promises to read
// only the source the operator confirmed, so the open has to land on that same
// file — a name redirected between the confirmation and the open is refused
// instead of read.
export type ExpectedFile = { real: string; dev: number; ino: number };

// A seam for the races that can't be reproduced otherwise: `beforeOpen` runs
// after the path is validated and before it is opened, `afterOpen` right after,
// and `afterCheck` (used by a copy) once the checked size is known. A test swaps
// the path or truncates the file there and proves the read is refused. Nothing
// in the plugin passes one.
export type OpenTrace = { beforeOpen?(real: string): void; afterOpen?(real: string): void; afterCheck?(): void };

// Open `path` and prove the handle may be read from. `root` is the folder the
// file has to be inside when the decision came from one; `realRoot` is a root the
// caller already resolved and anchored, and it is used exactly as given — a
// folder renamed and replaced by a link after that capture must not become the
// root. A caller that only has the file itself (the CLI copying a source an
// operator named) leaves both out, and then the canonical path after the open
// must still be the one validated before it. Links are resolved to find the file
// and refused at the last step, so a file or a folder swapped for a link is not
// read through it.
export async function openVerified(
  path: string,
  options: { root?: string; realRoot?: string; expect?: ExpectedFile; trace?: OpenTrace } = {},
): Promise<OpenedFile> {
  const root =
    options.realRoot !== undefined ? options.realRoot : options.root === undefined ? null : await realpath(options.root).catch(() => null);
  if ((options.realRoot !== undefined || options.root !== undefined) && !root) return { state: "missing" };
  const real = await realpath(path).catch(() => null);
  if (!real) return { state: "missing" };
  if (root && outside(relative(root, real))) return { state: "outside" };
  // Confirmed before this open: the path may not have moved to another file.
  if (options.expect && options.expect.real !== real) return { state: "changed" };
  options.trace?.beforeOpen?.(real);
  let handle: FileHandle;
  try {
    // O_NONBLOCK: a FIFO or a device must not hold the worker's event loop at
    // the open. A regular file reads exactly as before.
    handle = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // ELOOP: the name that was a file is a link now, so nothing is read through it.
    if (code === "ELOOP" || code === "EMLINK") return { state: "outside" };
    // Windows can't open a folder as a file; it is named as one after the same checks.
    if (code === "EISDIR") return directoryAt(real, root);
    return { state: "missing" };
  }
  const close = () => handle.close().catch(() => {});
  try {
    options.trace?.afterOpen?.(real);
    const info = await handle.stat().catch(() => null);
    if (!info) {
      await close();
      return { state: "missing" };
    }
    // The file on the handle must be the file the validated path names now, and
    // still inside the root: a folder on the way swapped for a link is caught
    // here even though the open itself followed it. Without a root this equality
    // is the only containment there is, so it is required too — a rootless open
    // (a source being copied) must not land on another path.
    const again = await realpath(real).catch(() => null);
    if (!again || again !== real || (root && outside(relative(root, again)))) {
      await close();
      return { state: "outside" };
    }
    const current = await stat(again).catch(() => null);
    if (!current || current.dev !== info.dev || current.ino !== info.ino) {
      await close();
      return { state: "outside" };
    }
    // The identity the caller confirmed before this open: the same file, not
    // just a path that still resolves to something.
    if (options.expect && (info.dev !== options.expect.dev || info.ino !== options.expect.ino)) {
      await close();
      return { state: "changed" };
    }
    if (info.isDirectory()) {
      await close();
      return { state: "directory", real: again, info };
    }
    // A pipe, socket or device has no bounded content: nothing is read from it,
    // and no handle is handed back to leak.
    if (!info.isFile()) {
      await close();
      return { state: "special" };
    }
    return { state: "opened", handle, real: again, info };
  } catch (error) {
    await close();
    throw error;
  }
}

// A folder, after the same resolution and containment, without a handle Node
// could read names through.
async function directoryAt(real: string, root: string | null): Promise<OpenedFile> {
  const again = await realpath(real).catch(() => null);
  if (!again) return { state: "missing" };
  if (root && outside(relative(root, again))) return { state: "outside" };
  const info = await stat(again).catch(() => null);
  if (!info) return { state: "missing" };
  return info.isDirectory() ? { state: "directory", real: again, info } : { state: "missing" };
}

// Exactly the bytes the handle reported: content appended after the size was
// read is never returned, so a limit checked on the handle holds for the read.
export async function readExactly(handle: FileHandle, size: number): Promise<Buffer> {
  const content = Buffer.alloc(size);
  let read = 0;
  while (read < size) {
    const { bytesRead } = await handle.read(content, read, size - read, read);
    if (!bytesRead) break;
    read += bytesRead;
  }
  return content.subarray(0, read);
}
