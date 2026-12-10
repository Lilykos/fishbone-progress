// Everything the panel can open: a deliverable, a question's attachment or a
// ticket's source, resolved by reference so the panel can never reach an
// arbitrary path. Only files inside the worktree, or the dashboard's own copy of
// one recorded from elsewhere, resolve — and every byte read comes from a handle
// that was proven to be that file, so a swap between the check and the read is
// refused instead of followed.
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { mkdirSync, realpathSync } from "node:fs";
import { readdir, rm, stat as statFile, type FileHandle } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir, hostname } from "node:os";
import nodePath, { basename, dirname, join, resolve } from "node:path";
import {
  findAttachment,
  type FolderEntry,
  imageMimeType,
  isPieced,
  opensOnHost,
  type PiecedKind,
  previewKind,
  splitRef,
  textFormat,
  videoMimeType,
} from "../shared/attachments.ts";
import type { Dashboard } from "../shared/dashboard.ts";
import { formatBytes } from "../shared/format.ts";
import { MAX_PAGE_BYTES, type PageRead } from "../shared/page.ts";
import type { OpenedFile } from "./safe-open.ts";
import { prepareMarkdown, previewText } from "../shared/markdown.ts";
import { readLive, readRun } from "./progress-file.ts";
import { findRoot, isInside } from "./paths.ts";
import { openVerified, readExactly, type OpenTrace } from "./safe-open.ts";
import { type CopyScope, ownedFolder, resolveRecordedFile, writeOwnedFile } from "./snapshot.ts";
import { findStore } from "./store.ts";
import { runProgram } from "./system.ts";

type Opener = (path: string) => Promise<void>;

// The command that opens `path` on this host: like a double-click, except
// plain-text files go to the default browser (`browser` is its bundle id): the
// Mac's default app for them is often an editor, or one that closes straight
// away. The browser shows them as text.
// Exported for tests.
export function openCommand(path: string, platform: NodeJS.Platform, browser: string | null): [string, string[]] {
  if (platform === "win32") return ["explorer", [path]];
  const toBrowser = previewKind(path) === "text";
  return toBrowser ? ["open", ["-b", browser ?? "com.apple.Safari", path]] : ["open", [path]];
}

// The default browser from Launch Services, e.g. "com.google.chrome".
async function defaultBrowser(): Promise<string | null> {
  try {
    const plist = join(homedir(), "Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist");
    const { stdout } = await runProgram("plutil", ["-convert", "json", "-o", "-", plist]);
    const handlers = (JSON.parse(stdout).LSHandlers ?? []) as Array<{ LSHandlerURLScheme?: string; LSHandlerRoleAll?: string }>;
    return handlers.find((handler) => handler.LSHandlerURLScheme === "https")?.LSHandlerRoleAll ?? null;
  } catch {
    return null;
  }
}

// Progress opens files on macOS and Windows only; any other host refuses.
// Exported for tests.
export function canOpenFiles(platform: NodeJS.Platform): boolean {
  return platform === "darwin" || platform === "win32";
}

// Exported for tests.
export function hostOpener(platform: NodeJS.Platform): Opener {
  return async (path) => {
    if (!canOpenFiles(platform)) throw new Error(`Can't open files on ${hostname()}`);
    const browser = platform === "darwin" ? await defaultBrowser() : null;
    const [command, args] = openCommand(path, platform, browser);
    await runProgram(command, args);
  };
}

// The dashboard an attachment reference belongs to and, for a deliverable, the
// copy scope it belongs with — both taken from the SAME read. The live run's
// dashboard and its id used to come from two reads, so a run starting between
// them could pair one run's D1 with the next run's copy scope (#112 review).
async function attachmentRun(
  store: string,
  runId: number | undefined,
): Promise<{ dashboard: Dashboard; scopeRunId: number | null }> {
  if (runId !== undefined) {
    const found = await readRun(store, runId);
    if (!found) throw new Error("That run isn't in this worktree's progress file any more.");
    return { dashboard: found.dashboard, scopeRunId: runId };
  }
  const live = await readLive(store);
  return { dashboard: live.dashboard, scopeRunId: live.runId };
}

// A deliverable or question attachment the agent recorded, found by reference,
// so the panel can never reach an arbitrary path.
async function resolveAttachment(
  directory: string,
  ref: string,
  verb: string,
  runId?: number,
): Promise<{ path: string; realTarget: string; root: string; rootReal: string; copy: boolean; scope?: CopyScope; addedAt?: string; where: string }> {
  const { base, inner } = splitRef(ref);
  const worktree = findRoot(directory);
  const store = (await findStore(worktree)).directory;
  const { dashboard, scopeRunId } = await attachmentRun(store, runId);
  const attachment = findAttachment(dashboard, base);
  const folder = attachment?.path;
  if (!folder) throw new Error(`No local ${base.startsWith("Q") ? "attachment" : "deliverable"} ${base} in this worktree.`);
  const path = inner ? join(folder, inner) : folder;
  if (!isInside(resolve(worktree, folder), resolve(worktree, path))) throw new Error(`${path} is outside ${folder}, so it was not ${verb}.`);
  // A deliverable's copy is looked up for the run the metadata came from.
  const scope: CopyScope | undefined = /^D\d+$/.test(base) && scopeRunId !== null ? { runId: scopeRunId, deliverableId: base } : undefined;
  const found = resolveRecordedFile(worktree, path, scope);
  if (found.state === "missing") throw new Error(`${path} no longer exists.`);
  if (found.state === "outside") throw new Error(`${path} is outside this worktree, so it was not ${verb}.`);
  // A recorded folder is a boundary of its own, not only the worktree: the check
  // above is lexical, so `shots/link -> sibling` used to browse past it (#150
  // review). Resolve the folder too and require the resolved child to stay inside
  // it. A plugin-owned copy is already the file the worker validated.
  let folderReal: string | null = null;
  if (inner && !found.copy) {
    try {
      folderReal = realpathSync(resolve(worktree, folder));
    } catch {
      throw new Error(`${folder} no longer exists.`);
    }
    if (!isInside(folderReal, found.real)) throw new Error(`${path} is outside ${folder}, so it was not ${verb}.`);
  }
  // A child of a recorded folder is verified against *that* folder, not only the
  // worktree: the check above can be raced by a swap, and the verified open is the
  // one that has to hold the line (#150 review).
  const rootReal = folderReal ?? found.rootReal;
  // What the file had to stay inside, for the refusal a caller then prints.
  const where = folderReal && inner ? folder : "this worktree";
  return { path, realTarget: found.real, root: found.root, rootReal, copy: found.copy, scope, addedAt: attachment?.addedAt, where };
}

// The verified file behind a deliverable reference, for handing to Orca's own
// editor instead of a host app: its copy when the recorded path is outside the
// worktree (a deliverable recorded from another checkout), the file itself when it
// is inside. The handle is closed here; what the caller gets is a path the worker
// has just proven, and the report it came from is the log's, never the panel's.
export async function deliverableFilePath(directory: string, ref: string, runId?: number, expectedAddedAt?: string): Promise<{ path: string; copy: boolean } | null> {
  let resolved: Awaited<ReturnType<typeof resolveAttachment>>;
  try {
    resolved = await resolveAttachment(directory, ref, "opened", runId);
  } catch {
    return null;
  }
  if (expectedAddedAt && resolved.addedAt !== expectedAddedAt) return null;
  const opened = await openVerified(resolved.realTarget, { realRoot: resolved.rootReal });
  if (opened.state !== "opened") return null;
  await opened.handle.close().catch(() => {});
  return { path: opened.real, copy: resolved.copy };
}

// Opening on the host hands a *path* to another program, which reads it later —
// and that path can be swapped between our check and its read. So the app is
// never handed the recorded path: the file the handle proved is copied into a
// private folder the plugin owns, and the app opens that copy. The bytes opened
// are the bytes validated, whatever the worktree or the log does afterwards.
const HOST_OPEN_FOLDER = "opens";

// The most a host-open copy may take. Opening is for looking at a file, not for
// moving a large video; past this the path itself is the honest answer.
// Exported for tests.
export const MAX_HOST_OPEN_BYTES = 64 * 1024 * 1024;

// How long a copy is kept for the app to read it. They are pruned whenever
// another open happens, so the folder never grows without limit.
const HOST_OPEN_KEEP_MS = 24 * 60 * 60 * 1000;

// The real file is checked, not the name the agent recorded, so a link named
// like a figure can't hand a script to the default app.
export async function openDeliverable(directory: string, id: string, opener: Opener, runId?: number, trace?: OpenTrace): Promise<{ opened: string }> {
  const { path, realTarget, rootReal, where } = await resolveAttachment(directory, id, "opened", runId);
  const worktree = findRoot(directory);
  const opened = await openVerified(realTarget, { realRoot: rootReal, trace });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not opened.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not opened. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it was not opened.`);
  if (opened.state === "directory") throw new Error(`fishbone Progress opens only images, video, audio, PDFs and text files, not ${path}`);
  const { handle, real, info } = opened;
  let copy: string;
  try {
    // Checked inside the cleanup scope: a refused extension must not leak the
    // handle that opening it took.
    if (!opensOnHost(real)) throw new Error(`fishbone Progress opens only images, video, audio, PDFs and text files, not ${path}`);
    if (info.size > MAX_HOST_OPEN_BYTES)
      throw new Error(`${path} is ${formatBytes(info.size)}, too large to hand to its app from here (the limit is ${formatBytes(MAX_HOST_OPEN_BYTES)}). Open it from its folder instead.`);
    copy = await copyForHost(worktree, handle, info.size, real);
  } finally {
    await handle.close().catch(() => {});
  }
  await opener(copy);
  return { opened: copy };
}

// A private copy of exactly the bytes the handle reported, in the plugin's own
// folder, under the file's own name so the app shows it as it is. A copy that
// comes up short is a file that changed under us, and nothing is opened.
async function copyForHost(worktree: string, handle: FileHandle, size: number, source: string): Promise<string> {
  const folder = ownedFolder(worktree, HOST_OPEN_FOLDER);
  if (!folder) throw new Error("fishbone Progress can't open files from this dashboard: its own folder isn't where it should be.");
  mkdirSync(folder.lexical, { recursive: true, mode: 0o700 });
  await pruneHostOpens(folder.lexical);
  const content = await readExactly(handle, size);
  if (content.length !== size) throw new Error(`${source} changed while fishbone Progress read it, so it was not opened. Try again.`);
  // A folder of its own for this open, so the app shows the file's own name.
  const name = basename(source) || "file";
  const folderName = randomUUID();
  mkdirSync(join(folder.lexical, folderName), { recursive: true, mode: 0o700 });
  const target = await writeOwnedFile({ lexical: join(folder.lexical, folderName), real: join(folder.real, folderName) }, name, content);
  if (!target) throw new Error("fishbone Progress couldn't make a copy to open: its own folder isn't where it should be.");
  return target;
}

// Copies older than a day: the app has long read them, and nothing else needs
// them. Best effort — a folder that can't be read is not a failed open.
async function pruneHostOpens(folder: string): Promise<void> {
  const cutoff = Date.now() - HOST_OPEN_KEEP_MS;
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const path = join(folder, entry.name);
    const info = await statFile(path).catch(() => null);
    if (info && info.mtimeMs < cutoff) await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}

// Large enough for full-page screenshots; the image travels over the socket.
// Exported for tests.
export const MAX_PREVIEW_BYTES = 720 * 1024;

// Text past this is cut off in the preview; the full file is a click away.
// Exported for tests.
export const MAX_PREVIEW_TEXT_BYTES = 256 * 1024;

// Exported for tests.
export const PIECED_LIMIT_BYTES: Record<PiecedKind, number> = {
  video: 200 * 1024 * 1024,
  pdf: 100 * 1024 * 1024,
};

// Small enough that one piece doesn't hold up the agent output sharing the socket.
// Exported for tests.
export const PIECE_BYTES = 512 * 1024;

// Exported for tests.
export const MAX_FOLDER_ENTRIES = 500;

export type Preview =
  | { kind: "image"; dataUri: string; bytes: number; path: string }
  | { kind: "video"; mimeType: string; bytes: number; path: string }
  | { kind: "pdf"; bytes: number; path: string }
  | { kind: "text"; text: string; bytes: number; truncated: boolean; path: string }
  | { kind: "markdown"; markdown: string; bytes: number; truncated: boolean; path: string }
  | { kind: "folder"; entries: FolderEntry[]; truncated: boolean };

export async function previewDeliverable(directory: string, id: string, runId?: number, trace?: OpenTrace): Promise<Preview> {
  const { path, realTarget, root, rootReal, where } = await resolveAttachment(directory, id, "previewed", runId);
  const opened = await openVerified(realTarget, { realRoot: rootReal, trace });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not previewed.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not previewed. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it can't be previewed.`);
  if (opened.state === "directory") return { kind: "folder", ...(await listFolder(opened.real)) };
  const { handle, real, info } = opened;
  try {
    // A page opens in the panel's own sandboxed preview.
    const kind = previewKind(real);
    if (!kind || kind === "html") throw new Error(`${path} isn't an image, video, PDF or text file, so it can't be previewed.`);
    const { size } = info;
    if (isPieced(kind)) {
      if (size > PIECED_LIMIT_BYTES[kind]) throw new Error(tooLarge(path, size));
      return kind === "video" ? { kind, mimeType: videoMimeType(real)!, bytes: size, path: real } : { kind, bytes: size, path: real };
    }
    if (kind === "text") {
      // Read only what's shown, so a huge log doesn't load whole.
      const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(Math.min(size, MAX_PREVIEW_TEXT_BYTES)), position: 0 });
      const bytes = buffer.subarray(0, bytesRead);
      const truncated = size > MAX_PREVIEW_TEXT_BYTES;
      if (textFormat(real) === "plain") return { kind, text: previewText(bytes, truncated), bytes: size, truncated, path: real };
      const where = { root, folder: dirname(resolve(root, path)), path: nodePath };
      return { kind: "markdown", markdown: prepareMarkdown(bytes, truncated, where), bytes: size, truncated, path: real };
    }
    if (size > MAX_PREVIEW_BYTES) throw new Error(`${path} is ${formatBytes(size)}, too large to preview here (720 KiB inline image limit).`);
    const data = await readExactly(handle, size);
    return { kind, dataUri: `data:${imageMimeType(real)};base64,${data.toString("base64")}`, bytes: size, path: real };
  } finally {
    await handle.close().catch(() => {});
  }
}

// A folder's names only, never its content: a file inside it is previewed by its
// own reference, through the same validated open.
async function listFolder(target: string): Promise<{ entries: FolderEntry[]; truncated: boolean }> {
  const entries: FolderEntry[] = [];
  for (const entry of await readdir(target, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const linkedFolder = entry.isSymbolicLink() && (await statFile(join(target, entry.name)).catch(() => null))?.isDirectory();
    entries.push({ name: entry.name, folder: entry.isDirectory() || Boolean(linkedFolder) });
  }
  entries.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  return { entries: entries.slice(0, MAX_FOLDER_ENTRIES), truncated: entries.length > MAX_FOLDER_ENTRIES };
}

function tooLarge(path: string, size: number): string {
  return `${path} is ${formatBytes(size)}, too large to preview.`;
}

// Both target forms arrive here only after their own authorization and verified open.
export async function readVerifiedPage(opened: Extract<OpenedFile, { state: "opened" }>, copy: boolean): Promise<PageRead> {
  const { handle, real, info } = opened;
  try {
    if (!/\.html?$/i.test(real)) return { state: "not_page", copy };
    if (info.size > MAX_PAGE_BYTES) return { state: "too_large", copy, bytes: info.size, path: real };
    return { state: "ok", html: (await readExactly(handle, info.size)).toString("utf8"), name: basename(real), copy, path: real };
  } finally {
    await handle.close().catch(() => {});
  }
}

// An HTML deliverable's page, found by the dashboard, run and reference the
// panel is showing — the same verified lookup text, images and host opens use.
// The recorded path is not asked about at all, so a report repaired into this
// dashboard's attachments (or a finished run that keeps the path it was given)
// opens from the copy instead of failing as a path outside the workspace.
export async function readDeliverablePage(directory: string, id: string, runId?: number, expectedAddedAt?: string): Promise<PageRead> {
  let resolved: Awaited<ReturnType<typeof resolveAttachment>>;
  try {
    resolved = await resolveAttachment(directory, id, "read", runId);
  } catch {
    return { state: "missing", copy: false };
  }
  // Ids restart with every run: a row the panel drew before the run changed
  // must not read the new run's telling of the same id.
  if (expectedAddedAt && resolved.addedAt !== expectedAddedAt) return { state: "stale", copy: resolved.copy };
  const { realTarget, rootReal, copy } = resolved;
  const opened = await openVerified(realTarget, { realRoot: rootReal });
  if (opened.state === "missing") return { state: "missing", copy };
  if (opened.state === "outside") return { state: "outside", copy };
  if (opened.state === "changed") return { state: "changed", copy };
  if (opened.state === "special") return { state: "special", copy };
  if (opened.state === "directory") return { state: "not_page", copy };
  return readVerifiedPage(opened, copy);
}

export async function readDeliverablePiece(directory: string, id: string, offset: number, runId?: number): Promise<{ data: string; bytes: number }> {
  const { path, realTarget, rootReal, where } = await resolveAttachment(directory, id, "previewed", runId);
  const opened = await openVerified(realTarget, { realRoot: rootReal });
  if (opened.state === "missing") throw new Error(`${path} no longer exists.`);
  if (opened.state === "outside") throw new Error(`${path} is outside ${where}, so it was not previewed.`);
  if (opened.state === "changed") throw new Error(`${path} changed while fishbone Progress read it, so it was not previewed. Try again.`);
  if (opened.state === "special") throw new Error(`${path} isn't a regular file, so it can't be previewed.`);
  if (opened.state === "directory") throw new Error(`${path} isn't a video or PDF.`);
  const kind = previewKind(opened.real);
  if (!isPieced(kind)) {
    await opened.handle.close().catch(() => {});
    throw new Error(`${path} isn't a video or PDF.`);
  }
  const { handle, info } = opened;
  try {
    const { size } = info;
    if (size > PIECED_LIMIT_BYTES[kind]) throw new Error(tooLarge(path, size));
    const length = Math.max(0, Math.min(PIECE_BYTES, size - offset));
    if (!length) return { data: "", bytes: size };
    const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(length), position: offset });
    return { data: buffer.subarray(0, bytesRead).toString("base64"), bytes: size };
  } finally {
    await handle.close().catch(() => {});
  }
}

export async function handlePreviewDeliverable(
  input: { workspaceId: string; workspaceDirectory: string; ref: string; runId?: number },
  _context: PluginHandlerContext,
) {
  return previewDeliverable(input.workspaceDirectory, input.ref, input.runId);
}

export async function handleReadDeliverablePiece(
  input: { workspaceId: string; workspaceDirectory: string; ref: string; offset: number; runId?: number },
  _context: PluginHandlerContext,
) {
  return readDeliverablePiece(input.workspaceDirectory, input.ref, input.offset, input.runId);
}

export async function handleOpenDeliverable(
  input: { workspaceId: string; workspaceDirectory: string; ref: string; runId?: number },
  _context: PluginHandlerContext,
) {
  return openDeliverable(input.workspaceDirectory, input.ref, hostOpener(process.platform), input.runId);
}

export async function handleCanOpenOnHost(_input: { workspaceId: string; workspaceDirectory: string }, _context: PluginHandlerContext) {
  return { canOpen: canOpenFiles(process.platform) };
}
