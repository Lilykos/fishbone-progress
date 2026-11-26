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
// itself takes the whole process group, which covers the processes the tests spawn
// — and, because the run ends only when that group is empty, a leader that exits
// first is not reported as a finished run (#111 review).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
const HANG = "setTimeout(() => {}, 600000)";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// A leader that starts a child of its own, writes both pids, and then runs `body`.
// `sleeper` is the code the child runs, so a tree can outlive its leader.
type Tree = { work: string; pids: number[] };

async function runTree(t: { after(fn: () => unknown): void; signal?: AbortSignal }, options: { body: string; sleeper: string; deadlineMs: number }) {
  const work = await mkdtemp(join(tmpdir(), "orca-progress-tree-"));
  const file = join(work, "pids.txt");
  const script = join(work, "tree.mjs");
  await writeFile(
    script,
    [
      'import { spawn } from "node:child_process";',
      'import { writeFileSync } from "node:fs";',
      // Unref'd, so the child outlives a leader that has nothing left to do.
      'const child = spawn(process.execPath, ["-e", process.argv[3]], { stdio: "ignore" });',
      "child.unref();",
      'writeFileSync(process.argv[2], [process.pid, child.pid].join("\\n"));',
      options.body,
    ].join("\n"),
  );
  const recorded = async () => {
    try {
      return (await readFile(file, "utf8")).trim().split("\n").map(Number);
    } catch {
      return [];
    }
  };
  // Whatever the check does, it leaves neither a process nor a folder behind.
  t.after(async () => {
    for (const pid of await recorded()) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone, which is the point.
      }
    }
    await rm(work, { recursive: true, force: true });
  });
  const run = await runBounded({ command: process.execPath, args: [script, file, options.sleeper], cwd: work, deadlineMs: options.deadlineMs, signal: t.signal });
  const tree: Tree = { work, pids: await recorded() };
  return { run, ...tree };
}

// A killed process is reaped by its new parent, so give it a moment to disappear.
async function gone(pids: number[], ms = 5_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && pids.some(alive)) await sleep(50);
  assert.deepEqual(pids.filter(alive), [], "nothing the run started is still alive");
}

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
  const { run, work, pids } = await runTree(t, { body: HANG, sleeper: HANG, deadlineMs: 1_500 });
  assert.equal(run.killed, true, "the deadline killed the tree instead of waiting for it");
  assert.equal(pids.length, 2, "the run reported the leader and the child it started");
  await gone(pids);

  // The fixture folder goes with the check instead of being left in /tmp.
  await rm(work, { recursive: true, force: true });
  assert.equal(existsSync(work), false, "the temporary fixture directory is removed, not left behind");
});

// A leader can exit while the child it started keeps running. That is not a
// finished run: the deadline still owns it, and Sol's 300ms probe used to come
// back successful with the descendant alive because the leader's exit cancelled
// the timer.
test("a run whose leader exits early is not finished while the processes it started live", { timeout: 30_000 }, async (t) => {
  const { run, pids } = await runTree(t, { body: "", sleeper: HANG, deadlineMs: 600 });
  assert.equal(pids.length, 2, "the run reported the leader and the child it started");
  assert.equal(run.killed, true, "the deadline had to kill the child the leader left behind");
  assert.ok(run.elapsedMs >= 500, `it waited for the whole group rather than the leader (${run.elapsedMs}ms)`);
  assert.equal(run.code, 0, "the leader itself had exited cleanly");
  await gone(pids);
});

// …and when nothing outlives the leader, the run ends with it instead of waiting
// out the deadline.
test("a run whose leader exits is finished as soon as nothing it started is left", { timeout: 30_000 }, async (t) => {
  const { run, pids } = await runTree(t, { body: "", sleeper: "setTimeout(() => {}, 150)", deadlineMs: 5_000 });
  assert.equal(run.killed, false, "nothing had to be killed");
  assert.equal(run.code, 0, "the leader's own exit code is reported");
  assert.ok(run.elapsedMs < 3_000, `it settled when the group emptied, not at the deadline (${run.elapsedMs}ms)`);
  await gone(pids);
});
