import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { appendFileIn, LAUNCH_FOLDER, makeFolder, makeFoldersIn, runProgram, runProgramResult, writeFileIn } from "./system.ts";

async function scratch(t: test.TestContext): Promise<string> {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "fishbone-progress-system-")));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test("a program starts in the launch folder unless the caller names one", async (t) => {
  const print = ["-e", "process.stdout.write(process.cwd())"];
  assert.equal((await runProgram(process.execPath, print)).stdout, realpathSync(LAUNCH_FOLDER));
  const folder = await scratch(t);
  assert.equal((await runProgram(process.execPath, print, { cwd: folder })).stdout, folder);
});

test("a write stays inside the folder it names", async (t) => {
  const folder = await scratch(t);
  await mkdir(join(folder, "inside"));
  await assert.rejects(writeFileIn(join(folder, "inside"), "../escaped.txt", "x"), /not a name inside/);
  await assert.rejects(writeFileIn(join(folder, "inside"), join(folder, "absolute.txt"), "x"), /not a name inside/);
  assert.equal(existsSync(join(folder, "escaped.txt")), false);
  assert.equal(existsSync(join(folder, "absolute.txt")), false);
  await writeFileIn(join(folder, "inside"), join("new", "file.txt"), "kept", { atomic: true });
  assert.equal(await readFile(join(folder, "inside", "new", "file.txt"), "utf8"), "kept");
});

test("a write never passes through a linked folder", async (t) => {
  const folder = await scratch(t);
  await mkdir(join(folder, "repo"));
  await mkdir(join(folder, "elsewhere"));
  await symlink(join(folder, "elsewhere"), join(folder, "repo", "linked"), "junction");
  await assert.rejects(writeFileIn(join(folder, "repo"), join("linked", "file.txt"), "x"), /is a link/);
  assert.equal(await makeFoldersIn(join(folder, "repo"), join("linked", "runs")), null);
  assert.equal(existsSync(join(folder, "elsewhere", "file.txt")), false);
  assert.equal(existsSync(join(folder, "elsewhere", "runs")), false);
});

// #293: every subprocess through runProgram is bounded. A program that hangs
// is killed at the caller's timeout, and output past maxBuffer is refused
// instead of buffered without limit — both with the short values a test may
// spend, not the production ones.
test("a program is stopped at its timeout and its output is capped", async (_t) => {
  await assert.rejects(
    runProgram(process.execPath, ["-e", "setTimeout(() => {}, 30_000)"], { timeout: 60 }),
    "a hanging program does not run unbounded",
  );
  await assert.rejects(
    runProgram(process.execPath, ["-e", "process.stdout.write('x'.repeat(200_000))"], { timeout: 5_000, maxBuffer: 64 * 1024 }),
    "output past maxBuffer is refused",
  );
});

// #297: the one unwrap every {code, stdout, stderr} caller shares. A program
// that ran and failed reports its exit code and what it printed; a program
// that never ran (missing, or stopped at its timeout) reports -1 instead of
// throwing, with the failure's own words as stderr.
test("runProgramResult reports the exit code and output without throwing", async () => {
  assert.deepEqual(await runProgramResult(process.execPath, ["-e", "process.stdout.write('out'); process.stderr.write('err')"]), {
    code: 0,
    stdout: "out",
    stderr: "err",
  });
  assert.deepEqual(
    await runProgramResult(process.execPath, ["-e", "process.stdout.write('o'); process.stderr.write('e'); process.exit(3)"]),
    { code: 3, stdout: "o", stderr: "e" },
  );
});

test("runProgramResult reports a program that never ran as -1, never a throw", async () => {
  const missing = await runProgramResult("fishbone-progress-no-such-program", []);
  assert.equal(missing.code, -1);
  assert.equal(missing.stdout, "");
  assert.ok(missing.stderr.length > 0, "the spawn failure's own words");
  const stopped = await runProgramResult(process.execPath, ["-e", "setTimeout(() => {}, 30_000)"], { timeout: 60 });
  assert.equal(stopped.code, -1, "stopped at its timeout, like a program that never answered");
});

// #293: the final component may not be a link for the paths that write
// through it. Appending or truncating follows the link to its target; the
// atomic rename replaces the link itself and leaves the target alone.
test("appending and plain writes refuse a linked final file; an atomic write replaces it", async (t) => {
  const folder = await scratch(t);
  await mkdir(join(folder, "repo"));
  await writeFile(join(folder, "target.txt"), "original");
  await symlink(join(folder, "target.txt"), join(folder, "repo", "linked.txt"));
  await assert.rejects(appendFileIn(join(folder, "repo"), "linked.txt", "appended"), /is a link/);
  await assert.rejects(writeFileIn(join(folder, "repo"), "linked.txt", "replaced"), /is a link/);
  assert.equal(await readFile(join(folder, "target.txt"), "utf8"), "original", "neither write reached through the link");
  await writeFileIn(join(folder, "repo"), "linked.txt", "replaced", { atomic: true });
  assert.equal(await readFile(join(folder, "target.txt"), "utf8"), "original", "the atomic write left the target alone");
  assert.equal(await readFile(join(folder, "repo", "linked.txt"), "utf8"), "replaced", "and the link itself was replaced");
});

// #293: a folder made private stays private for a pre-existing folder too:
// upgrading must not leave a world-readable state folder quietly in place.
test("makeFolder with a mode tightens an existing folder as well as a new one", async (t) => {
  if (process.platform === "win32") return;
  const folder = await scratch(t);
  const existing = join(folder, "store");
  await mkdir(existing);
  await chmod(existing, 0o755);
  await makeFolder(existing, { mode: 0o700 });
  assert.equal((await stat(existing)).mode & 0o777, 0o700);
  const fresh = join(folder, "fresh", "store");
  await makeFolder(fresh, { mode: 0o700 });
  assert.equal((await stat(fresh)).mode & 0o777, 0o700);
  assert.equal((await stat(join(folder, "fresh"))).mode & 0o777, 0o700);
});
