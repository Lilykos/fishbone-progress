// #297 characterization: the last-save status file before its hand-rolled
// validation moved onto a zod schema over the shared JSON-state reader. A
// status nobody can read is no status, and the accept/reject line must not
// move: a bad date or a wrongly-typed field is no status, while an unknown
// problem on a failed save is dropped and the save still counts.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { findStore, lastSaveStatus } from "./store.ts";

// Working files live under the home folder, so each test run gets its own,
// as in history.test.ts.
const HOME = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const AT = "2026-09-01T10:00:00.000Z";

async function fakeRoot(t: TestContext): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-store-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function writeStatus(root: string, text: string): Promise<void> {
  const path = join(findStore(root).directory, "history-save.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

test("no status file is no status", async (t) => {
  assert.equal(await lastSaveStatus(await fakeRoot(t)), null);
});

test("a damaged, empty or off-shape status file is no status", async (t) => {
  const root = await fakeRoot(t);
  for (const text of [
    "{",
    "",
    JSON.stringify("saved"),
    JSON.stringify(42),
    JSON.stringify(null),
    JSON.stringify([]),
    JSON.stringify({ ok: true, at: AT }),
    JSON.stringify({ folder: 42, ok: true, at: AT }),
    JSON.stringify({ folder: "runs", ok: "yes", at: AT }),
    JSON.stringify({ folder: "runs", ok: true, at: 42 }),
    JSON.stringify({ folder: "runs", ok: true, at: "not a date" }),
    JSON.stringify({ folder: "runs", ok: true }),
  ]) {
    await writeStatus(root, text);
    assert.equal(await lastSaveStatus(root), null, text);
  }
});

test("a readable status is returned as recorded, with unknown fields left out", async (t) => {
  const root = await fakeRoot(t);
  await writeStatus(root, JSON.stringify({ folder: "runs", ok: true, at: AT, problem: "writeFailed", extra: 1 }));
  assert.deepEqual(await lastSaveStatus(root), { folder: "runs", ok: true, at: AT }, "a success carries no problem");
  await writeStatus(root, `${JSON.stringify({ folder: "runs", ok: false, at: AT, problem: "folderUnusable" })}\n`);
  assert.deepEqual(await lastSaveStatus(root), { folder: "runs", ok: false, at: AT, problem: "folderUnusable" });
  await writeStatus(root, JSON.stringify({ folder: "", ok: false, at: AT }));
  assert.deepEqual(await lastSaveStatus(root), { folder: "", ok: false, at: AT });
});

test("an unknown problem on a failed save is dropped, not a rejection", async (t) => {
  const root = await fakeRoot(t);
  for (const problem of ["bogus", 42, null, true]) {
    await writeStatus(root, JSON.stringify({ folder: "runs", ok: false, at: AT, problem }));
    assert.deepEqual(await lastSaveStatus(root), { folder: "runs", ok: false, at: AT }, JSON.stringify(problem));
  }
});
