// The panel's teardown must not leave timers behind (#55 review). React Query
// arms a five-minute garbage-collection timer at the end of every fetch, and a
// single `clear()` on unmount could leave one armed after the fetch settled, so a
// plain `node --test adapter/e2e.test.ts` stayed alive long after every test had
// passed. The project's own commands pass `--test-force-exit`, which is exactly
// what hid it, so the regression check runs the same file in a child process
// without that flag and fails if the child has to be killed: a bounded, natural
// exit. The run itself took 12s when this was written and 35–57s by #174; a busy
// machine makes it slower still, so the tight bound is on the exit after the
// runner's summary (EXIT_SETTLE_MS), and the overall deadline is only a backstop.
//
// The child runs with `--test-isolation=none`, so the runner and the test file are
// one process and a killed deadline cannot leave a test worker behind. What is
// left is the processes a test spawns itself, which is what the two tree checks
// below cover: the run ends when the process group it started is empty, not when
// the leader exits, and the deadline kills the whole group.
//
// That is a POSIX answer, and this file owns it deliberately: process groups are
// how "everything the run started" is observable, and Windows has no equivalent to
// ask without a job object. A Windows supervisor is not worth its weight for a
// test, so the tree checks skip there and `runBounded` reports the leader as the
// run — the natural-exit check still catches a leaked timer on any platform,
// because the timer is what keeps the leader alive (#111 reviews).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tempFolder } from "./cleanup.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
// The file it runs needs the committed bundles; `npm test` and `npm run verify`
// build before they test, so this only skips a bare `node --test` on a fresh clone.
const built = () => ["dist/server/cli.js", "panel/app.js"].every((file) => existsSync(new URL(`../${file}`, import.meta.url)));

// A backstop for a run that never reaches its summary; below the five minutes a
// leaked React Query timer keeps the process alive.
const EXIT_DEADLINE_MS = 240_000;
// After the summary, everything has passed: the process must be gone this soon.
const EXIT_SETTLE_MS = 20_000;
const HANG = "setTimeout(() => {}, 600000)";
// The last line node --test prints: every test has finished.
const SUMMARY = "ℹ duration_ms";
// Anchored, so a test that prints those words cannot start the clock early.
const SUMMARY_LINE = /^ℹ duration_ms \d/m;
// How often the group is looked at, so a finished run settles promptly.
const POLL_MS = 50;
// After a kill, how long to wait for the group to empty (a killed process is
// still in its group until its parent reaps it) before reporting anyway.
const REAP_GRACE_MS = 5_000;
// How long a fixture may take to report that it has started, before the run is stopped anyway.
const START_GRACE_MS = 20_000;

const processGroups = process.platform !== "win32";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// Whether a pid is still running. A process that has exited but is not reaped yet
// (a zombie, or one in the last instants of its exit) still answers kill(pid, 0),
// while the process group the runner checks no longer counts it. So a pid counts
// as left only while `ps` lists it in a state other than zombie.
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const listed = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  const state = listed.status === 0 ? listed.stdout.trim() : "";
  return state !== "" && !state.startsWith("Z");
};

// The pids a tree fixture recorded. A blank, partial or broken file yields none:
// an empty line used to become 0, and a signal to 0 reaches the caller's own
// process group — the whole test run.
function pidsIn(text: string): number[] {
  return text
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

type Run = { code: number | null; signal: NodeJS.Signals | null; output: string; killed: boolean; elapsedMs: number };

// Kill a child and everything it started.
function killTree(child: { pid?: number; kill(signal?: NodeJS.Signals): boolean }): void {
  const pid = child.pid;
  if (!pid) return;
  if (!processGroups) {
    // Windows has no process groups here; taskkill walks the tree instead.
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    child.kill("SIGKILL");
    return;
  }
  try {
    // The child leads its own group (`detached`), so the negative pid reaches the
    // whole tree: the runner, and anything a test spawned.
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone, or never became a group leader: fall back to the child itself.
    child.kill("SIGKILL");
  }
}

// Run a command under a deadline. On POSIX the child leads its own process group,
// so the deadline can take everything it started, and the run is finished only
// when that group is empty — the leader's exit is not the end, because a leader
// can leave a child behind.
function runBounded({ command, args, cwd, deadlineMs, settleMs, startWhen, startAfterLeaderExit, env = process.env, signal }: {
  command: string;
  args: string[];
  cwd: string;
  deadlineMs: number;
  // Once the output shows the runner's summary, the run must end within this.
  settleMs?: number;
  // The deadline counts from when this holds, not from the spawn: a fixture that has
  // not started its processes yet (node starting up on a loaded machine) must not be
  // charged for that start. Without it, the deadline is measured from the spawn.
  startWhen?: () => boolean;
  // The deadline also waits for the leader's own exit. Otherwise a leader still tearing
  // down when the clock runs out is killed with the group, and its code is a signal's, not its own.
  startAfterLeaderExit?: boolean;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}): Promise<Run> {
  const started = Date.now();
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: processGroups });
  return new Promise<Run>((resolve) => {
    let output = "";
    let killed = false;
    let killedAt = 0;
    let settled = false;
    let exited: { code: number | null; signal: NodeJS.Signals | null } | null = null;
    let summarizedAt = 0;
    let clockStart = startWhen ? 0 : started;
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-4_000);
      if (!summarizedAt && SUMMARY_LINE.test(output)) summarizedAt = Date.now();
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    // The leader's own exit, for the code a caller reports; it does not end the run.
    child.on("exit", (code, exitSignal) => {
      exited = { code, signal: exitSignal };
    });
    // Nothing the run started is left. Without process groups the leader is all
    // this can ask, which is why the tree checks skip there.
    const groupEmpty = () => {
      const pid = child.pid;
      if (!processGroups || !pid) return exited !== null;
      try {
        process.kill(-pid, 0);
        return false;
      } catch {
        return true;
      }
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      signal?.removeEventListener("abort", stop);
      resolve({ code: exited?.code ?? null, signal: exited?.signal ?? null, output, killed, elapsedMs: Date.now() - started });
    };
    const stop = () => {
      if (settled || killed) return;
      killed = true;
      killedAt = Date.now();
      killTree(child);
    };
    const timer = setInterval(() => {
      if (settled) return;
      // The leader's exit is what reaps it, so wait for that before asking whether
      // the group is empty: a group that looks empty first is one whose leader is
      // still being reported, and finishing then loses its exit code.
      if (exited && groupEmpty()) {
        finish();
        return;
      }
      if (!killed) {
        if (!clockStart && (!startWhen || startWhen()) && (!startAfterLeaderExit || exited)) clockStart = Date.now();
        // Backstop: a fixture that never reports its start still ends, after a grace.
        const expired = clockStart ? Date.now() - clockStart >= deadlineMs : Date.now() - started >= deadlineMs + START_GRACE_MS;
        if (expired) stop();
        else if (settleMs !== undefined && summarizedAt && Date.now() - summarizedAt >= settleMs) stop();
        return;
      }
      // Killed: report once the group is reaped, or after the grace period.
      if (Date.now() - killedAt >= REAP_GRACE_MS) finish();
    }, POLL_MS);
    // A command that could not start at all has no group to wait for.
    child.on("error", () => finish());
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}

// A leader that starts a child of its own, writes both pids, and then runs `body`.
// `sleeper` is the code the child runs, so a tree can outlive its leader.
async function runTree(t: { after(fn: () => unknown): void; signal?: AbortSignal }, options: { body: string; sleeper: string; deadlineMs: number; startAfterLeaderExit?: boolean }) {
  const work = await tempFolder("fishbone-progress-tree-");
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
      return pidsIn(await readFile(file, "utf8"));
    } catch {
      return [];
    }
  };
  // Whatever the check does, it leaves neither a process nor a folder behind, and
  // it only signals pids that are real and positive.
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
  // The fixture writes both pids as its first act; the clock starts once it has.
  const startWhen = () => {
    try {
      return pidsIn(readFileSync(file, "utf8")).length === 2;
    } catch {
      return false;
    }
  };
  const run = await runBounded({ command: process.execPath, args: [script, file, options.sleeper], cwd: work, deadlineMs: options.deadlineMs, startWhen, startAfterLeaderExit: options.startAfterLeaderExit, signal: t.signal });
  return { run, work, pids: await recorded() };
}

// A killed process is reaped by its new parent, so give it a moment to disappear.
async function gone(pids: number[], ms = 5_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline && pids.some(alive)) await sleep(50);
  assert.deepEqual(pids.filter(alive), [], "nothing the run started is still alive");
}

test("a recorded pid list never yields 0, which would signal this test's own group", () => {
  assert.deepEqual(pidsIn(""), [], "a blank file is no pids, not [0]");
  assert.deepEqual(pidsIn("\n"), [], "nor is a blank line");
  assert.deepEqual(pidsIn("abc\n-5\n0\n12.5\n"), [], "junk, a group kill and a pid of 0 are dropped");
  assert.deepEqual(pidsIn("123\n456\n"), [123, 456], "real pids are kept");
});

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
      settleMs: EXIT_SETTLE_MS,
      signal: t.signal,
    });
    assert.equal(
      run.killed,
      false,
      `the run had to be killed after ${run.elapsedMs}ms: something still holds the process open when every test has passed. The last output was:\n${run.output}`,
    );
    assert.equal(run.signal, null, "the process exited by itself, not through a signal");
    assert.equal(run.code, 0, `the e2e tests pass without --test-force-exit (exit ${run.code}):\n${run.output}`);
    assert.match(run.output, /ℹ duration_ms/, "the runner reached its summary, so the settle bound applied");
  },
);

// A slow machine makes a healthy run slow; it does not make it hang. What a leaked
// timer does is keep the process alive after the runner printed its summary, so the
// tight bound starts there (`settleMs`), and the overall deadline only catches a run
// that never gets that far. Measured from the start, the e2e run outgrew a fixed
// 60s bound once the panel grew and the Mac was busy (#173, #174).
test("a slow run that exits soon after its summary is not killed", { timeout: 30_000 }, async (t) => {
  const run = await runBounded({
    command: process.execPath,
    args: ["-e", `setTimeout(() => console.log(${JSON.stringify(SUMMARY + " 1500")}), 1500)`],
    cwd: process.cwd(),
    deadlineMs: 10_000,
    settleMs: 500,
    signal: t.signal,
  });
  assert.equal(run.killed, false, "1.5s of work is longer than the settle bound, but it all came before the summary");
  assert.equal(run.code, 0);
});

test("a run still alive past the settle bound after its summary is killed", { timeout: 30_000 }, async (t) => {
  const run = await runBounded({
    command: process.execPath,
    args: ["-e", `console.log(${JSON.stringify(SUMMARY + " 1")}); ${HANG}`],
    cwd: process.cwd(),
    deadlineMs: 20_000,
    settleMs: 500,
    signal: t.signal,
  });
  assert.equal(run.killed, true, "a timer left behind holds the process open after the summary");
  assert.ok(run.elapsedMs < 10_000, `killed by the settle bound, not the overall deadline (${run.elapsedMs}ms)`);
});

// The deadline has to take the whole tree, not only the process it spawned: a
// killed runner used to leave the CLI those tests run alive behind it. A tree of
// this test's own proves it, without waiting for a suite to leak.
test("a run that outlives its deadline is killed with the processes it started", { timeout: 30_000 }, async (t) => {
  if (!processGroups) return t.skip("process groups are how the tree is observed, and they are POSIX only");
  const { run, work, pids } = await runTree(t, { body: HANG, sleeper: HANG, deadlineMs: 1_500 });
  assert.equal(run.killed, true, "the deadline killed the tree instead of waiting for it");
  assert.equal(pids.length, 2, "the run reported the leader and the child it started");
  await gone(pids);

  // The fixture folder goes with the check instead of being left in /tmp.
  await rm(work, { recursive: true, force: true });
  assert.equal(existsSync(work), false, "the temporary fixture directory is removed, not left behind");
});

// A leader can exit while the child it started keeps running. That is not a
// finished run: the deadline still owns it, and a 300ms probe used to come back
// successful with the descendant alive because the leader's exit cancelled it.
// The leader is allowed to finish exiting first: the deadline starts once it has
// exited, so the kill only ever reaches the child, and the leader's code is its own.
// Under load a node process can take longer than the deadline to finish its exit
// after it has written its pids, and the old clock then killed a leader that was
// still exiting, so `code` came back null.
test("a run whose leader exits early is not finished while the processes it started live", { timeout: 30_000 }, async (t) => {
  if (!processGroups) return t.skip("a leader's live child is only observable through a POSIX process group");
  const { run, pids } = await runTree(t, { body: "", sleeper: HANG, deadlineMs: 600, startAfterLeaderExit: true });
  assert.equal(pids.length, 2, "the run reported the leader and the child it started");
  assert.equal(run.killed, true, "the deadline had to kill the child the leader left behind");
  assert.ok(run.elapsedMs >= 500, `it waited for the whole group rather than the leader (${run.elapsedMs}ms)`);
  assert.equal(run.code, 0, "the leader itself had exited cleanly");
  await gone(pids);
});

// …and when nothing outlives the leader, the run ends with it instead of waiting
// out the deadline. The condition is checked at the moment the helper returns: the
// child has to be gone *then*, not merely gone by the time a polite poll gives up.
// Only a process group can promise that, so this check is POSIX too — on Windows
// it would pass by waiting for a short-lived child after the run had already been
// reported finished, which certifies nothing.
test("a run whose leader exits is finished as soon as nothing it started is left", { timeout: 30_000 }, async (t) => {
  if (!processGroups) return t.skip("only a POSIX process group says whether a leader's child is still running");
  const { run, pids } = await runTree(t, { body: "", sleeper: "setTimeout(() => {}, 150)", deadlineMs: 5_000 });
  assert.equal(pids.length, 2, "the run reported the leader and the child it started");
  const sleeper = pids[1]!;
  assert.equal(run.killed, false, "nothing had to be killed");
  assert.equal(run.code, 0, "the leader's own exit code is reported");
  assert.ok(run.elapsedMs < 3_000, `it settled when the group emptied, not at the deadline (${run.elapsedMs}ms)`);
  assert.equal(alive(sleeper), false, "the run was not reported finished while the child it started was alive");
  await gone(pids);
});
