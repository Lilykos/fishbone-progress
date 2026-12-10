import { randomUUID } from "node:crypto";
import { readFile, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { createFolderIn, removeIn, writeFileIn } from "./system.ts";

const RETRY_MS = 25;
export const LOCK_WAIT_MS = 10_000;
// A lock is stale only once it has sat untouched this long (#293): a live
// holder refreshes it (see the heartbeat below), so silence at this age means
// the holder crashed or was stopped. 120 s sits past the slowest legitimate
// holder with room to spare — a deliverable copy reads at most 32 MiB locally
// (seconds), the run-history save now runs outside the lock, and every
// subprocess a holder can start is timeout-bounded (git 10 s, `orca agent
// show` 8 s before the lock is taken). A waiter gives up sooner (LOCK_WAIT_MS)
// and is told how to clear a lock nobody owns; the token below means even a
// mistaken clear cannot be compounded by the old holder's release.
// Exported for tests.
export const LOCK_STALE_MS = 2 * 60_000;

type LockOptions = {
  // How long an untouched lock may sit before a waiter takes it over.
  staleMs?: number;
  // How long a waiter waits before giving up.
  waitMs?: number;
  // Pause between tries, plus jitter. Tests pass milliseconds.
  retryMs?: number;
  // How often a live holder refreshes its lock. Defaults to a third of staleMs.
  heartbeatMs?: number;
};

const OWNER_NAME = "owner";

// Serializes read-then-append so two commands never hand out the same id or
// interleave a line. mkdir is atomic, so only one process creates the folder.
// The holder writes a unique owner token (pid + random) into the folder it
// created and removes the folder only while that token — and the folder's
// device/inode — are still its own: a holder whose lock was taken over and
// retaken must not delete the new owner's lock (#293). While work runs, a
// heartbeat refreshes the folder so a live holder is never taken for dead,
// however long copying a deliverable takes.
export async function withLock<T>(folder: string, name: string, work: () => Promise<T>, options: LockOptions = {}): Promise<T> {
  const staleMs = options.staleMs ?? LOCK_STALE_MS;
  const waitMs = options.waitMs ?? LOCK_WAIT_MS;
  const retryMs = options.retryMs ?? RETRY_MS;
  const heartbeatMs = options.heartbeatMs ?? Math.max(10, Math.floor(staleMs / 3));
  const lockPath = join(folder, name);
  const ownerPath = join(lockPath, OWNER_NAME);
  const started = Date.now();
  while (true) {
    try {
      await createFolderIn(folder, name);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const held = await stat(lockPath).catch(() => null);
      if (!held) continue;
      if (Date.now() - held.mtimeMs > staleMs) {
        // Take over only the lock that was observed stale: same folder, same
        // modification time, same owner token. Anything else is a lock that
        // changed underfoot and is left to its (new) owner.
        const tokenBefore = await readOwner(ownerPath);
        const again = await stat(lockPath).catch(() => null);
        const tokenAfter = again ? await readOwner(ownerPath) : undefined;
        if (
          again &&
          again.dev === held.dev &&
          again.ino === held.ino &&
          again.mtimeMs === held.mtimeMs &&
          tokenBefore === tokenAfter
        ) {
          await removeIn(folder, name, { recursive: true }).catch(() => {});
        }
        continue;
      }
      if (Date.now() - started > waitMs)
        throw new Error(`Timed out waiting for ${lockPath}. If no other progress command is running, delete it.`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, retryMs + Math.random() * retryMs));
    }
  }
  const token = `${process.pid}:${randomUUID()}`;
  try {
    await writeFileIn(folder, join(name, OWNER_NAME), token, { mode: 0o600 });
  } catch (error) {
    await removeIn(folder, name, { recursive: true }).catch(() => {});
    throw error;
  }
  const acquired = await stat(lockPath).catch(() => null);
  const heartbeat = setInterval(() => {
    void (async () => {
      // Refresh only our own lock: if the token is no longer ours, the lock
      // was taken over and the folder at this path is someone else's.
      if ((await readOwner(ownerPath)) !== token) return;
      const now = new Date();
      await utimes(lockPath, now, now).catch(() => {});
    })();
  }, heartbeatMs);
  (heartbeat as { unref?: () => void }).unref?.();
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
    await release(folder, name, lockPath, ownerPath, token, acquired).catch(() => {});
  }
}

async function readOwner(ownerPath: string): Promise<string | null> {
  const text = await readFile(ownerPath, "utf8").catch(() => null);
  return text?.trim() ?? null;
}

// Removes the lock only while it is still the lock this holder acquired:
// token and device/inode must both still match. A mismatch (or a lock that
// is already gone) leaves the folder standing for its current owner.
async function release(
  folder: string,
  name: string,
  lockPath: string,
  ownerPath: string,
  token: string,
  acquired: { dev: number; ino: number } | null,
): Promise<void> {
  if ((await readOwner(ownerPath)) !== token) return;
  if (acquired) {
    const current = await stat(lockPath).catch(() => null);
    if (!current || current.dev !== acquired.dev || current.ino !== acquired.ino) return;
  }
  await removeIn(folder, name, { recursive: true });
}
