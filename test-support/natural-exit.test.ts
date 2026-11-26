// The panel's teardown must not leave timers behind (#55 review). React Query
// arms a five-minute garbage-collection timer at the end of every fetch, and a
// single `clear()` on unmount could leave one armed after the fetch settled, so a
// plain `node --test adapter/e2e.test.ts` stayed alive long after every test had
// passed. The project's own commands pass `--test-force-exit`, which is exactly
// what hid it, so the regression check runs the same file in a child process
// without that flag and fails if the child has to be killed: a bounded, natural
// exit. Measured here: about 12s on this machine, and the bound leaves room for a
// slow one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("..", import.meta.url));
// The file it runs needs the committed bundles; `npm test` and `npm run verify`
// build before they test, so this only skips a bare `node --test` on a fresh clone.
const built = () => ["dist/server/cli.js", "panel/app.js"].every((file) => existsSync(new URL(`../${file}`, import.meta.url)));

// Five times the measured run: a leak keeps the process alive for five minutes.
const EXIT_DEADLINE_MS = 60_000;
const OUTPUT_LIMIT = 4_000;

type Exit = { code: number | null; signal: NodeJS.Signals | null; output: string; killed: boolean; elapsedMs: number };

function runWithoutForceExit(): Promise<Exit> {
  const started = Date.now();
  // The runner tells its own children how to answer it (`NODE_TEST_CONTEXT`);
  // inherited, the grandchild would try to speak that protocol and exit at once.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("NODE_TEST")));
  const child = spawn(process.execPath, ["--import", "./test-support/register-tsx.mjs", "--test", "adapter/e2e.test.ts"], {
    cwd: directory,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise<Exit>((resolve) => {
    let output = "";
    let killed = false;
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-OUTPUT_LIMIT);
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGKILL");
    }, EXIT_DEADLINE_MS);
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, output, killed, elapsedMs: Date.now() - started });
    });
  });
}

test(
  "a plain node --test run of the panel's e2e tests finishes on its own, with no timer left behind",
  { timeout: EXIT_DEADLINE_MS * 2 },
  async (t) => {
    if (!built()) return t.skip("the panel's bundles are not built; run npm run build first");
    const run = await runWithoutForceExit();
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
