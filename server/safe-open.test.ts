// The read rule is decided about a path, and a path can be swapped between the
// decision and the read. These checks swap it at exactly that moment — a file
// replaced by a link, a folder on the way replaced by one — and prove the read
// is refused instead of following it. `openVerified`'s trace hooks run inside
// that window; they are synchronous because the test cannot await there.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { renameSync, rmSync, statSync, symlinkSync, truncateSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { findStore } from "./store.ts";
import { openVerified } from "./safe-open.ts";
import { attachmentsFolder, copyIntoAttachments, resolveRecordedFile, snapshotName, snapshotNameFor, writeOwnedFile } from "./snapshot.ts";

// Working files live under the home folder, so each test run gets its own and
// the real ~/.local/state/fishbone-progress is never touched.
const HOME = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-safe-open-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

async function roots(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-root-")));
  const outside = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-outside-")));
  t.after(() => Promise.all([rm(directory, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  return { directory, outside };
}

test("a file swapped for a link between the check and the open is refused, not followed", async (t) => {
  const { directory, outside } = await roots(t);
  const report = join(directory, "review.md");
  const secret = join(outside, "secret.md");
  await writeFile(report, "# Review\n");
  await writeFile(secret, "# Secret\n");
  const opened = await openVerified(report, {
    root: directory,
    trace: {
      beforeOpen(real) {
        rmSync(real);
        symlinkSync(secret, real);
      },
    },
  });
  assert.equal(opened.state, "outside", "a link where the validated file was is not read through");
});

test("a folder swapped for a link to an outside folder is refused after the open too", async (t) => {
  const { directory, outside } = await roots(t);
  await mkdir(join(directory, "reports"));
  await writeFile(join(directory, "reports", "review.md"), "# Review\n");
  await writeFile(join(outside, "review.md"), "# Secret\n");
  const opened = await openVerified(join(directory, "reports", "review.md"), {
    root: directory,
    trace: {
      beforeOpen() {
        // The folder on the way is replaced by a link to the outside folder.
        renameSync(join(directory, "reports"), join(directory, "reports-real"));
        symlinkSync(outside, join(directory, "reports"));
      },
      afterOpen() {
        // And put back before the handle is judged, so only the handle's own
        // identity can tell that the read went elsewhere.
        rmSync(join(directory, "reports"));
        renameSync(join(directory, "reports-real"), join(directory, "reports"));
      },
    },
  });
  assert.equal(opened.state, "outside", "the handle is not the file the inside path names");
});

test("a file swapped for a link inside the root is refused too", async (t) => {
  const { directory } = await roots(t);
  await writeFile(join(directory, "first.md"), "# First\n");
  await writeFile(join(directory, "second.md"), "# Second\n");
  const opened = await openVerified(join(directory, "first.md"), {
    root: directory,
    trace: {
      beforeOpen(real) {
        // A different file of the same root, swapped in: containment alone would allow it.
        rmSync(real);
        symlinkSync(join(directory, "second.md"), real);
      },
    },
  });
  assert.equal(opened.state, "outside", "a link at the name is refused, so only the file that was validated is read");
});

test("an ordinary file opens on a handle whose size is the file's own", async (t) => {
  const { directory, outside } = await roots(t);
  const report = join(directory, "review.md");
  const text = "# Review\n\nNo blockers.\n";
  await writeFile(report, text);
  await writeFile(join(outside, "secret.md"), "# Secret\n");
  const opened = await openVerified(report, { root: directory });
  assert.equal(opened.state, "opened");
  if (opened.state !== "opened") return;
  try {
    assert.equal(opened.info.size, Buffer.byteLength(text), "the size comes from the opened handle");
    const { buffer, bytesRead } = await opened.handle.read({ buffer: Buffer.alloc(opened.info.size), position: 0 });
    assert.equal(buffer.subarray(0, bytesRead).toString(), text, "the bytes come from the same handle");
  } finally {
    await opened.handle.close();
  }
  assert.equal((await openVerified(join(outside, "secret.md"), { root: directory })).state, "outside", "a file outside the root never opens");
  assert.equal((await openVerified(join(directory, "gone.md"), { root: directory })).state, "missing");
});

test("a folder is named as one after the same checks, and its names stay in the root", async (t) => {
  const { directory, outside } = await roots(t);
  await mkdir(join(directory, "shots"));
  const folder = await openVerified(join(directory, "shots"), { root: directory });
  assert.equal(folder.state, "directory");
  assert.equal((await openVerified(outside, { root: directory })).state, "outside");
});

// A source copied for the dashboard is opened without a root, so the canonical
// path after the open is the only containment there is: it must still be the
// path validated before the open.
test("a source whose folder is swapped for an outside link is refused, root or no root", async (t) => {
  const { directory, outside } = await roots(t);
  await mkdir(join(directory, "reports"));
  await writeFile(join(directory, "reports", "review.md"), "# Review\n");
  await writeFile(join(outside, "review.md"), "# Secret\n");
  const swap = {
    beforeOpen() {
      renameSync(join(directory, "reports"), join(directory, "reports-real"));
      symlinkSync(outside, join(directory, "reports"));
    },
  };
  const rootless = await openVerified(join(directory, "reports", "review.md"), { trace: swap });
  assert.equal(rootless.state, "outside", "without a root, a redirect to another canonical path is refused");
  const scoped = await openVerified(join(directory, "reports", "review.md"), { root: directory, trace: swap });
  assert.equal(scoped.state, "outside", "a root scoped read refuses it too");
});

// #150 review: a recorded folder is the boundary a child of it is verified
// against, so a swap inside the worktree (a file replaced by a link to a sibling)
// is refused by the verified open itself, not only by the pre-check.
test("a folder child verified against its folder refuses a sibling swapped in", async (t) => {
  const { directory } = await roots(t);
  const shots = join(directory, "shots");
  const sibling = join(directory, "private");
  await mkdir(shots, { recursive: true });
  await mkdir(sibling, { recursive: true });
  await writeFile(join(shots, "figure.md"), "# Figure");
  await writeFile(join(sibling, "secret.md"), "# Secret");
  const inside = await openVerified(join(shots, "figure.md"), { realRoot: await realpath(shots) });
  assert.equal(inside.state, "opened", "a child inside its folder opens");
  if (inside.state === "opened") await inside.handle.close();
  // The same file, now a link out of the folder, with the folder as the root.
  await rm(join(shots, "figure.md"));
  await symlink(join(sibling, "secret.md"), join(shots, "figure.md"));
  const swapped = await openVerified(join(shots, "figure.md"), { realRoot: await realpath(shots) });
  assert.equal(swapped.state, "outside", "a sibling reached through a link is outside the folder");
});

test("a copy that comes up short is refused instead of published", async (t) => {
  const { directory } = await roots(t);
  // A dashboard worktree with its own store under the test's HOME.
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const report = join(directory, "review.md");
  await writeFile(report, "# Review\n\nNo blockers.\n");
  const before = await readFile(report);
  // The file shrinks after its size was checked: a concurrent truncation.
  const result = await copyIntoAttachments(worktree, report, {
    name: "review-copy.md",
    trace: {
      afterCheck() {
        truncateSync(report, 4);
      },
    },
  });
  assert.deepEqual(result, { state: "changed" }, "a short read is a changed source, not a smaller report");
  const attachments = join(findStore(worktree).directory, "attachments");
  const written = await readdir(attachments).catch(() => []);
  assert.deepEqual(written, [], "nothing half-written is left behind");
  // Put back for the ordinary case below.
  await writeFile(report, before);
  const copied = await copyIntoAttachments(worktree, report, { name: "review-copy.md" });
  assert.equal(copied.state, "copied");
  if (copied.state !== "copied") return;
  assert.equal(await readFile(copied.path, "utf8"), before.toString(), "a complete copy holds every byte");
});

test("a link where the dashboard's attachments folder should be is no folder at all", async (t) => {
  const { outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const store = findStore(worktree).directory;
  await mkdir(store, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "kept.md"), "# Outside\n");
  symlinkSync(outside, join(store, "attachments"));
  assert.equal(attachmentsFolder(worktree), null, "the folder is refused when its entry is a link");
  assert.deepEqual(await copyIntoAttachments(worktree, join(outside, "kept.md")), { state: "unavailable" });
  assert.deepEqual(await readdir(outside), ["kept.md"], "nothing was written through the link");
  // A record pointing into the linked folder is not a readable copy either.
  const recorded = join(store, "attachments", "kept.md");
  assert.deepEqual(resolveRecordedFile(worktree, recorded), { state: "outside" });
});

// A root captured and anchored by the caller is used as it is: a folder renamed
// and replaced by a link after that capture must not become the root.
test("an anchored root does not follow a folder swapped after it was captured", async (t) => {
  const { outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const store = findStore(worktree).directory;
  await mkdir(join(store, "attachments"), { recursive: true });
  const captured = join(store, "attachments");
  await writeFile(join(captured, "kept.md"), "# Kept\n");
  // The folder is renamed aside and its old name points at an outside folder.
  renameSync(captured, `${captured}-real`);
  symlinkSync(outside, captured);
  await writeFile(join(outside, "secret.md"), "# Secret\n");
  assert.equal(
    (await openVerified(join(outside, "secret.md"), { realRoot: captured })).state,
    "outside",
    "the captured root is the folder that was checked, not what its old name points at now",
  );
});

test("a copy into a folder swapped while it is written leaves nothing outside", async (t) => {
  const { outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const store = findStore(worktree).directory;
  const report = join(outside, "review.md");
  await writeFile(report, "# Review\n\nNo blockers.\n");
  // The swap happens after the destination folder's identity was anchored and
  // before the new file is created.
  const result = await copyIntoAttachments(worktree, report, {
    name: "review-copy.md",
    trace: {
      afterAnchor() {
        renameSync(join(store, "attachments"), join(store, "attachments-real"));
        symlinkSync(outside, join(store, "attachments"));
      },
    },
  });
  assert.deepEqual(result, { state: "unavailable" }, "a destination swapped for a link is refused");
  assert.deepEqual(await readdir(outside).then((names) => names.sort()), ["review.md"], "nothing was written outside the store");
});

// #112 review (P2): a pipe is not content. Opening one used to block the worker
// at the open, before anything looked at what kind of object it was.
test("a pipe is never opened for reading, and nothing is copied from it", { skip: process.platform === "win32" }, async (t) => {
  const { directory } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const pipe = join(directory, "report.md");
  execFileSync("mkfifo", [pipe]);
  const opened = await openVerified(pipe, { root: directory });
  assert.deepEqual(opened, { state: "special" }, "a pipe is named as one, not opened");
  assert.deepEqual(await copyIntoAttachments(worktree, pipe), { state: "special" }, "nothing is copied from a pipe");
  const attachments = join(findStore(worktree).directory, "attachments");
  assert.deepEqual(await readdir(attachments).catch(() => []), [], "no copy was written");
});

// #112 review (P1): an import promises to copy the source the operator
// confirmed. A name redirected between the confirmation and the open must not
// be read as that source.
test("a confirmed source whose name is redirected before the copy is refused", async (t) => {
  const { directory, outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const source = join(outside, "review.md");
  const secret = join(outside, "secret.md");
  await writeFile(source, "# Review\n");
  await writeFile(secret, "# Secret\n");
  const confirmed = statSync(source);
  // Same path, another file: the name still resolves, the identity does not.
  renameSync(source, join(outside, "review-old.md"));
  await writeFile(source, "# Secret\n");
  const refused = await copyIntoAttachments(worktree, source, {
    name: "review-copy.md",
    expect: { real: source, dev: confirmed.dev, ino: confirmed.ino },
  });
  assert.deepEqual(refused, { state: "changed" }, "the file confirmed is the file copied, or nothing is");
  assert.deepEqual(await readdir(join(findStore(worktree).directory, "attachments")).catch(() => []), [], "nothing was published");
  // The same identity opens: the check refuses a different file, not every file.
  const still = await openVerified(source, { expect: { real: source, dev: statSync(source).dev, ino: statSync(source).ino } });
  assert.equal(still.state, "opened");
  if (still.state === "opened") await still.handle.close();
});

// #112 review (P1): a copy belongs to one run and deliverable. Two runs
// recording the same source path must not share (or overwrite) one copy.
test("copies are named for their run and deliverable, and a name already taken is not rewritten", async (t) => {
  const { outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const source = join(outside, "report.md");
  await writeFile(source, "# Run one\n");
  const one = { runId: 1, deliverableId: "D1" };
  const two = { runId: 3, deliverableId: "D1" };
  assert.notEqual(snapshotNameFor(source, one), snapshotNameFor(source, two), "two runs, two names");
  const first = await copyIntoAttachments(worktree, source, { name: snapshotNameFor(source, one) });
  assert.equal(first.state, "copied");
  // The file changes, and the second run records it as its own D1.
  await writeFile(source, "# Run two\n");
  const second = await copyIntoAttachments(worktree, source, { name: snapshotNameFor(source, two) });
  assert.equal(second.state, "copied");
  if (first.state !== "copied" || second.state !== "copied") return;
  assert.equal(await readFile(first.path, "utf8"), "# Run one\n", "run one's copy keeps its bytes");
  assert.equal(await readFile(second.path, "utf8"), "# Run two\n", "run two gets a copy of its own");
  // Writing the same scope's name again does not replace the copy that exists.
  await writeFile(source, "# Run one, edited later\n");
  const again = await copyIntoAttachments(worktree, source, { name: snapshotNameFor(source, one) });
  assert.equal(again.state, "copied");
  if (again.state !== "copied") return;
  assert.equal(again.path, first.path);
  assert.equal(await readFile(first.path, "utf8"), "# Run one\n", "an existing copy is never rewritten");
});

test("a repaired copy is found for its own run, and a copy made before that scoping still reads", async (t) => {
  const { outside } = await roots(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  await mkdir(join(worktree, ".git"));
  const recorded = join(outside, "report.md");
  await writeFile(recorded, "# Review\n");
  const one = { runId: 1, deliverableId: "D1" };
  const two = { runId: 3, deliverableId: "D1" };
  const copied = await copyIntoAttachments(worktree, recorded, { name: snapshotNameFor(recorded, one) });
  assert.equal(copied.state, "copied");
  if (copied.state !== "copied") return;
  // Run one finds its copy by its own scope; run two is told the source is
  // outside and has no copy of its own, rather than being handed run one's bytes.
  assert.equal(resolveRecordedFile(worktree, recorded, one).state, "present");
  assert.equal(resolveRecordedFile(worktree, recorded, two).state, "outside");
  // A copy made before the scoping carries the path-only name, and still reads.
  const folder = join(findStore(worktree).directory, "attachments");
  await writeFile(join(folder, snapshotName(recorded)), "# Old copy\n");
  const legacy = resolveRecordedFile(worktree, recorded, two);
  assert.equal(legacy.state, "present");
  if (legacy.state !== "present") return;
  assert.equal(await readFile(legacy.real, "utf8"), "# Old copy\n", "a pre-scoping copy is still readable");
});
