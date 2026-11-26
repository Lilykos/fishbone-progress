// The panel's teardown must not leave timers behind (#55 review). React Query
// arms a five-minute garbage-collection timer at the end of every fetch, and a
// single `clear()` on unmount could leave one armed after the fetch settled, so a
// plain `node --test adapter/e2e.test.ts` stayed alive long after every test had
// passed. The project's own commands pass `--test-force-exit`, which is exactly
// what hid it, so the regression check runs the same file in a child process
// without that flag and fails if the child has to be killed: a bounded, natural
// exit. Measured here: about 12s on this machine, and the bound leaves room for a
// slow one.
//
// The child runs with `--test-isolation=none`, so the runner and the test file are
// one process and a killed deadline cannot leave a test worker behind; the kill
// itself takes the whole process group, which covers the processes the tests spawn.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runBounded } from "./bounded-run.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
// The file it runs needs the committed bundles; `npm test` and `npm run verify`
// build before they test, so this only skips a bare `node --test` on a fresh clone.
const built = () => ["dist/server/cli.js", "panel/app.js"].every((file) => existsSync(new URL(`../${file}`, import.meta.url)));

// Five times the measured run: a leak keeps the process alive for five minutes.
const EXIT_DEADLINE_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test(
  "a plain node --test run of the panel's e2e tests finishes on its own, with no timer left behind",
  { timeout: EXIT_DEADLINE_MS * 2 },
  async (t) => {
    if (!built()) return t.skip("the panel's bundles are not built; run npm run build first");
    // The runner tells its own children how to answer it (`NODE_TEST_CONTEXT`);
    // inherited, the grandchild would try to speak that protocol and exit at once.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("NODE_TEST")));
    const run = await runBounded({
      command: process.execPath,
      args: ["--import", "./test-support/register-tsx.mjs", "--test", "--test-isolation=none", "adapter/e2e.test.ts"],
      cwd: directory,
      env,
      deadlineMs: EXIT_DEADLINE_MS,
      signal: t.signal,
    });
    assert.equal(
      run.killed,
      false,
      `the run had to be killed after ${run.elapsedMs}ms: something still holds the process open when every test has passed. The last output was:\n${run.output}`,
    );
    assert.equal(run.signal, null, "the process exited by itself, not through a signal");
    assert.equal(run.code, 0, `the e2e tests pass without --test-force-exit (exit ${run.code}):\n${run.output}`);
    assert.ok(run.elapsedMs < EXIT_DEADLINE_MS, `and finished well inside the bound (${run.elapsedMs}ms)`);
  },
);

// The deadline has to take the whole tree, not only the process it spawned: a
// killed runner used to leave its isolated test worker, and the CLI those tests
// run, alive behind it. A tree of this test's own proves it, without waiting for a
// suite to leak.
test("a run that outlives its deadline is killed with the processes it started", { timeout: 30_000 }, async (t) => {
  const work = await mkdtemp(join(tmpdir(), "orca-progress-tree-"));
  const pids = join(work, "pids.txt");
  const script = join(work, "tree.mjs");
  // A runner that starts a sleeper of its own, writes both pids, and then hangs
  // exactly as a leaked timer does.
  await writeFile(
    script,
    [
      'import { spawn } from "node:child_process";',
      'import { writeFileSync } from "node:fs";',
      'const sleeper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 600000)"], { stdio: "ignore" });',
      "writeFileSync(process.argv[2], [process.pid, sleeper.pid].join(\"\\n\"));",
      "setTimeout(() => {}, 600000);",
    ].join("\n"),
  );
  const run = await runBounded({ command: process.execPath, args: [script, pids], cwd: work, deadlineMs: 1_500, signal: t.signal });
  assert.equal(run.killed, true, "the deadline killed the tree instead of waiting for it");
  const [runner, sleeper] = (await readFile(pids, "utf8")).trim().split("\n").map(Number);
  assert.ok(Number.isInteger(runner) && Number.isInteger(sleeper), `the run reported both pids (${runner}, ${sleeper})`);

  // A killed process is reaped by its new parent, so give it a moment to disappear.
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && [runner, sleeper].some(alive)) await sleep(50);
  assert.deepEqual(
    [runner, sleeper].filter(alive),
    [],
    "nothing the run started is still alive: killing only the runner used to orphan the sleeper",
  );
});
