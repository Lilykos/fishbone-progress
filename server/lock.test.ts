// #293: the append lock's ownership. A live holder's lock must not be stolen,
// a dead holder's lock must be taken over, and a holder that loses its lock
// must not delete the next owner's. Every wait here uses injected short
// constants, so no check sleeps for seconds.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LOCK_STALE_MS, LOCK_WAIT_MS, withLock } from "./lock.ts";
import { appendProgress } from "./progress-file.ts";
import { PROGRESS_FILE_NAME, type ProgressEvent } from "../shared/events.ts";

async function scratch(t: test.TestContext): Promise<string> {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-lock-")));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const LOCK = "progress.jsonl.lock";
// Short injected constants for every check below (production defaults are
// 120 s stale / 10 s wait; see lock.ts).
const SHORT = { staleMs: 150, waitMs: 600, retryMs: 10, heartbeatMs: 30 };

test("concurrent holders take turns and each lock carries a fresh owner token", async (t) => {
  const folder = await scratch(t);
  const gate = deferred();
  const order: string[] = [];
  const tokens: string[] = [];
  const first = withLock(folder, LOCK, async () => {
    order.push("first-in");
    tokens.push(await readFile(join(folder, LOCK, "owner"), "utf8"));
    await gate.promise;
    order.push("first-out");
    return 1;
  }, SHORT);
  // Let the first holder take the lock, then queue a second behind it.
  while (!existsSync(join(folder, LOCK, "owner"))) await pause(5);
  const second = withLock(folder, LOCK, async () => {
    order.push("second-in");
    tokens.push(await readFile(join(folder, LOCK, "owner"), "utf8"));
    return 2;
  }, SHORT);
  await pause(60);
  assert.deepEqual(order, ["first-in"], "the second holder waits for the first");
  gate.resolve();
  assert.equal(await first, 1);
  assert.equal(await second, 2);
  assert.deepEqual(order, ["first-in", "first-out", "second-in"]);
  assert.equal(tokens.length, 2);
  assert.ok(tokens.every((token) => token.includes(`${process.pid}:`)), "each token names its process");
  assert.notEqual(tokens[0], tokens[1], "each acquisition mints a new token");
  assert.equal(existsSync(join(folder, LOCK)), false, "the last holder removes its own lock");
});

test("a waiter times out without touching a lock its owner still holds", async (t) => {
  const folder = await scratch(t);
  const gate = deferred();
  const held = withLock(folder, LOCK, async () => {
    await gate.promise;
  }, SHORT);
  while (!existsSync(join(folder, LOCK, "owner"))) await pause(5);
  const owner = await readFile(join(folder, LOCK, "owner"), "utf8");
  await assert.rejects(
    withLock(folder, LOCK, async () => "never", { ...SHORT, waitMs: 150 }),
    (error: Error) => /Timed out waiting for/.test(error.message) && /delete it/.test(error.message),
    "the timeout says how to clear a lock nobody owns",
  );
  assert.equal(await readFile(join(folder, LOCK, "owner"), "utf8"), owner, "the waiter's timeout left the holder's lock alone");
  gate.resolve();
  await held;
  assert.equal(existsSync(join(folder, LOCK)), false);
});

test("a lock nobody has refreshed past the stale threshold is taken over", async (t) => {
  const folder = await scratch(t);
  const lockPath = join(folder, LOCK);
  await mkdir(lockPath);
  await writeFile(join(lockPath, "owner"), "999999:dead-token");
  const dead = new Date(Date.now() - 5_000);
  await utimes(lockPath, dead, dead);
  const tokens_seen: string[] = [];
  const seen = await withLock(folder, LOCK, async () => {
    tokens_seen.push(await readFile(join(lockPath, "owner"), "utf8"));
    return "took over";
  }, SHORT);
  assert.equal(seen, "took over");
  assert.notEqual(tokens_seen[0], "999999:dead-token", "the new holder writes its own token");
  assert.equal(existsSync(lockPath), false, "and removes it when done");
});

test("a holder whose lock was stolen and retaken does not delete the new owner's lock", async (t) => {
  const folder = await scratch(t);
  const lockPath = join(folder, LOCK);
  await withLock(folder, LOCK, async () => {
    // Simulate the steal: this holder's folder is gone and another process
    // has retaken the same path with its own token. Both check and removal
    // in this holder's release must leave the retaker's lock standing.
    await rm(lockPath, { recursive: true, force: true });
    await mkdir(lockPath);
    await writeFile(join(lockPath, "owner"), "424242:retaker-token");
  }, SHORT);
  assert.equal(await readFile(join(lockPath, "owner"), "utf8"), "424242:retaker-token", "the new owner's lock survives the old holder's release");
});

test("a holder that runs past the stale threshold is not stolen from", async (t) => {
  const folder = await scratch(t);
  const gate = deferred();
  const held = withLock(folder, LOCK, async () => {
    await gate.promise;
    return "held";
  }, SHORT);
  while (!existsSync(join(folder, LOCK, "owner"))) await pause(5);
  // Hold well past staleMs (150 ms): the heartbeat keeps the lock fresh, so a
  // waiter still waits and times out instead of entering beside the holder.
  await pause(320);
  await assert.rejects(
    withLock(folder, LOCK, async () => "never", { ...SHORT, waitMs: 150 }),
    /Timed out waiting for/,
  );
  gate.resolve();
  assert.equal(await held, "held");
  assert.equal(await withLock(folder, LOCK, async () => "after", SHORT), "after", "the next holder enters once the first releases");
});

// #293 task 3: the saved-run copy (saveRunCopy, shells out to git) runs after
// the lock is released, so a slow save no longer blocks other writers. The
// after-callback proves it by taking the same lock itself.
test("appendProgress runs its after-work outside the lock", async (t) => {
  const folder = await scratch(t);
  const result = await appendProgress(
    folder,
    () => new Date("2026-12-10T10:00:00.000Z"),
    () => ({ event: { type: "run.start", title: "Lock-free save" } as Omit<Extract<ProgressEvent, { type: "run.start" }>, "v" | "ts">, result: "done" }),
    async (text) => {
      assert.match(text, /Lock-free save/, "the after-work gets the whole file as written");
      const inner = await withLock(folder, `${PROGRESS_FILE_NAME}.lock`, async () => "took it", { ...SHORT, waitMs: 200 });
      assert.equal(inner, "took it", "the lock is free while the after-work runs");
    },
  );
  assert.equal(result, "done");
});

// #307 gap-fill over the #293 tests above: the production constants every
// injected SHORT above stands in for, the exact timeout shape, and the
// release paths those checks did not reach.
test("the production waits are 10 s to give up and 120 s to take over a silent lock", () => {
  assert.equal(LOCK_WAIT_MS, 10_000);
  assert.equal(LOCK_STALE_MS, 2 * 60_000);
});

test("the timeout error names the lock folder, how to clear it, and carries the contention as its cause", async (t) => {
  const folder = await scratch(t);
  const gate = deferred();
  const held = withLock(folder, LOCK, async () => {
    await gate.promise;
  }, SHORT);
  while (!existsSync(join(folder, LOCK, "owner"))) await pause(5);
  const error: Error = await withLock(folder, LOCK, async () => "never", { ...SHORT, waitMs: 120 }).then(
    () => assert.fail("a held lock must time out"),
    (caught: unknown) => caught as Error,
  );
  assert.equal(error.message, `Timed out waiting for ${join(folder, LOCK)}. If no other progress command is running, delete it.`);
  assert.equal((error.cause as NodeJS.ErrnoException)?.code, "EEXIST", "the timed-out try is the cause a caller can inspect");
  gate.resolve();
  await held;
});

test("work that throws gives its error back and leaves no lock behind", async (t) => {
  const folder = await scratch(t);
  const boom = new Error("the append failed");
  await assert.rejects(
    withLock(folder, LOCK, async () => {
      throw boom;
    }, SHORT),
    (error: Error) => error === boom,
    "the caller's own error comes back unchanged",
  );
  assert.equal(existsSync(join(folder, LOCK)), false, "the failed holder still releases");
  assert.equal(await withLock(folder, LOCK, async () => "next", SHORT), "next", "the next holder enters at once");
});

test("a lock folder that cannot be created is an error, not contention to wait out", async (t) => {
  const folder = await scratch(t);
  const missing = join(folder, "no-such-parent");
  await assert.rejects(
    withLock(missing, LOCK, async () => "never", SHORT),
    (error: NodeJS.ErrnoException) => error.code === "ENOENT",
    "only EEXIST means another holder; a missing parent folder fails fast",
  );
});

test("a stale lock folder with no owner file yet is still taken over", async (t) => {
  const folder = await scratch(t);
  const lockPath = join(folder, LOCK);
  await mkdir(lockPath);
  const dead = new Date(Date.now() - 5_000);
  await utimes(lockPath, dead, dead);
  const seen = await withLock(folder, LOCK, async () => {
    return readFile(join(lockPath, "owner"), "utf8");
  }, SHORT);
  assert.match(seen, new RegExp(`^${process.pid}:`), "the new holder writes its own owner token");
  assert.equal(existsSync(lockPath), false, "and removes the lock when done");
});
