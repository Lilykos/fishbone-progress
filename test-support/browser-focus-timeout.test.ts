// A Chrome that starts but never answers must fail the browser checks, not hang the
// suite. These checks run the real browser-focus test against a fake Chrome binary,
// with a short overall timeout, and assert the failure names the timeout.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findChrome } from "./browser.ts";
import { removeFolder, tempFolder } from "./cleanup.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const browserTest = join("test-support", "browser-focus.test.ts");

// Chrome receives --user-data-dir; "silent" never writes DevToolsActivePort,
// "stall" writes it but the port accepts connections and never answers HTTP.
const fakeChrome = `#!/usr/bin/env node
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const dir = process.argv.slice(2).find((arg) => arg.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
if (process.env.ORCA_FAKE_CHROME_RECORD && dir) appendFileSync(process.env.ORCA_FAKE_CHROME_RECORD, dir + "\\n");
if (process.env.ORCA_FAKE_CHROME === "stall" && dir) {
  mkdirSync(dir, { recursive: true });
  const server = createServer(() => {}); // accept, never answer
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    writeFileSync(join(dir, "DevToolsActivePort"), port + "\\n/devtools/browser/fake\\n");
  });
}
setInterval(() => {}, 1000);
`;

const cases = [
  ["silent", "never opens its DevTools port"],
  ["stall", "opens its port but never answers"],
] as const;

for (const [mode, behaviour] of cases) {
  test(`a Chrome that ${behaviour} fails the browser checks within the timeout`, async (t) => {
    if (process.platform === "win32") {
      t.skip("The fake Chrome fixture is a shebang script; this check runs on POSIX only.");
      return;
    }
    const dir = await tempFolder("fishbone-progress-fake-chrome-");
    t.after(() => removeFolder(dir));
    const fake = join(dir, "fake-chrome.mjs");
    await writeFile(fake, fakeChrome);
    await chmod(fake, 0o755);
    const record = join(dir, "profiles.txt");

    // node:test refuses to start a nested run while its own NODE_TEST_CONTEXT is set.
    const env: NodeJS.ProcessEnv = { ...process.env, CHROME_PATH: fake, ORCA_FAKE_CHROME: mode, ORCA_FAKE_CHROME_RECORD: record, ORCA_BROWSER_TIMEOUT_MS: "2000" };
    delete env.NODE_TEST_CONTEXT;
    const started = Date.now();
    const result = spawnSync(process.execPath, ["--import", "./test-support/register-tsx.mjs", "--test", "--test-force-exit", browserTest], {
      cwd: root,
      encoding: "utf8",
      env,
      timeout: 30_000,
    });
    const elapsed = Date.now() - started;
    const output = `${result.stdout}\n${result.stderr}`;
    assert.notEqual(result.status, 0, `the stalled browser check must fail, not hang:\n${output}`);
    assert.match(output, /timed out|timeout/i, "the failure names the timeout instead of hanging");
    assert.ok(elapsed < 20_000, `failed in ${elapsed}ms instead of hanging the suite`);

    // A check that fails at its own timeout is cancelled by node:test, which never
    // runs the async teardown, so the harness has to clean up after it (#150).
    // On a loaded machine the 2s bound can land before Chrome is even spawned; that
    // is not a leak either, so the survivor check below is the assertion that always
    // holds, and the per-profile folders are checked whenever there are any.
    const profiles = (existsSync(record) ? await readFile(record, "utf8") : "").trim().split("\n").filter(Boolean);
    for (const profile of profiles) {
      assert.equal(existsSync(dirname(profile)), false, `the run removed its temp folder for ${profile}`);
    }
    const survivors = (spawnSync("pgrep", ["-fl", dir], { encoding: "utf8" }).stdout ?? "").trim();
    assert.equal(survivors, "", `no fake Chrome outlives the check, but these are still running:\n${survivors}`);
  });
}

// A launch that fails before it opens its port is not the end of the checks: the
// harness relaunches Chrome once into a fresh profile. The first launch here exits
// at once; the second is the real Chrome. (A launch that stalls is bounded by the
// port budget, which is too long to exercise in a test.)
test("a Chrome whose first launch exits before opening its port is relaunched once, and the check passes", { timeout: 120_000 }, async (t) => {
  if (process.platform === "win32") {
    t.skip("The launch wrapper is a shell script; this check runs on POSIX only.");
    return;
  }
  const realChrome = await findChrome();
  if (!realChrome) return t.skip("no Chrome is installed, so there is no launch to retry");
  const dir = await tempFolder("fishbone-progress-retry-chrome-");
  t.after(() => removeFolder(dir));
  const marker = join(dir, "first-launch");
  const wrapper = join(dir, "first-launch-stalls.sh");
  await writeFile(wrapper, '#!/bin/sh\nif [ ! -e "$RETRY_MARKER" ]; then : > "$RETRY_MARKER"; exit 75; fi\nexec "$REAL_CHROME" "$@"\n');
  await chmod(wrapper, 0o755);

  // node:test refuses to start a nested run while its own NODE_TEST_CONTEXT is set.
  const env: NodeJS.ProcessEnv = { ...process.env, CHROME_PATH: wrapper, REAL_CHROME: realChrome, RETRY_MARKER: marker, ORCA_BROWSER_TIMEOUT_MS: "60000" };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["--import", "./test-support/register-tsx.mjs", "--test", "--test-force-exit", browserTest], {
    cwd: root,
    encoding: "utf8",
    env,
    timeout: 90_000,
  });
  const output = `${result.stdout}\n${result.stderr}`;
  assert.ok(existsSync(marker), "the first launch was the one that failed");
  assert.equal(result.status, 0, `the check passes on the relaunched Chrome:\n${output}`);
});
