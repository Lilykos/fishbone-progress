// The suite is split into two node --test passes so the browser checks, which each start
// their own Chrome, never run beside more than BROWSER_CONCURRENCY others (#268). These
// checks pin the split: every test file is in exactly one pass, and the cap holds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { BROWSER_CONCURRENCY, planTestRuns, ROOT, runTestPasses, SUITE_CONCURRENCY } from "./test.mjs";

/** The checked-in and new files matching `pattern` (git lists them; no hand-written walk to copy). */
function listed(pattern: string): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", `:(glob)${pattern}`], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n").filter(Boolean).sort();
}

test("the two passes run every */*.test.ts file exactly once", () => {
  const runs = planTestRuns();
  const planned = runs.flatMap((run) => run.files).sort();
  assert.deepEqual(planned, listed("*/*.test.ts"));
  assert.equal(new Set(planned).size, planned.length, "no file is in both passes");
});

test("the browser pass holds exactly the browser checks, at the low cap", () => {
  const [browser, suite] = planTestRuns();
  assert.deepEqual(browser.files, listed("test-support/browser-*.test.ts"));
  assert.equal(browser.files.length, 18);
  assert.equal(browser.concurrency, BROWSER_CONCURRENCY);
  assert.equal(BROWSER_CONCURRENCY, 2);
  assert.ok(suite.files.every((file) => !file.startsWith("test-support/browser-")));
  assert.equal(suite.concurrency, SUITE_CONCURRENCY);
  assert.ok(SUITE_CONCURRENCY > BROWSER_CONCURRENCY && SUITE_CONCURRENCY <= 4);
});

test("a failing pass does not stop the other and fails the run", () => {
  const calls: { args: string[] }[] = [];
  const status = runTestPasses(
    [
      { label: "browser checks", concurrency: 2, files: ["test-support/browser-a.test.ts"] },
      { label: "suite", concurrency: 4, files: ["client/a.test.ts"] },
    ],
    (_command, args) => {
      calls.push({ args });
      return { status: calls.length === 1 ? 1 : 0 };
    },
  );
  assert.equal(calls.length, 2);
  assert.ok(calls[0].args.includes("--test-concurrency=2"));
  assert.ok(calls[1].args.includes("--test-concurrency=4"));
  assert.equal(status, 1);
});
