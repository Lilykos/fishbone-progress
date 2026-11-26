// The read rule is decided about a path, and a path can be swapped between the
// decision and the read. These checks swap it at exactly that moment — a file
// replaced by a link, a folder on the way replaced by one — and prove the read
// is refused instead of following it. `openVerified`'s trace hooks run inside
// that window; they are synchronous because the test cannot await there.
import assert from "node:assert/strict";
import { renameSync, rmSync, symlinkSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openVerified } from "./safe-open.ts";

async function roots(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "progress-root-")));
  const outside = await realpath(await mkdtemp(join(tmpdir(), "progress-outside-")));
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
