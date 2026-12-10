// The suite is split into two node --test passes so the browser checks, which each start
// their own Chrome, never run beside more than BROWSER_CONCURRENCY others (#268). These
// checks pin the split: every test file is in exactly one pass, and the cap holds. The
// runner walks the whole tree (#306): a test nested below the top level, or at the root,
// still runs exactly once, and node_modules / hidden folders never do.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { removeFolder, tempFolder } from "../test-support/cleanup.ts";
import { BROWSER_CONCURRENCY, planTestRuns, ROOT, runTestPasses, SUITE_CONCURRENCY } from "./test.mjs";

/** The checked-in and new files matching `pattern` (git lists them; no hand-written walk to copy). */
function listed(pattern: string): string[] {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", `:(glob)${pattern}`], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n").filter(Boolean).sort();
}

/** Every `*.test.ts` in the checkout, at the root and at any depth (`**` alone misses the root). */
function listedAll(): string[] {
  return [...new Set([...listed("*.test.ts"), ...listed("**/*.test.ts")])].sort();
}

test("the two passes run every *.test.ts file exactly once", () => {
  const runs = planTestRuns();
  const planned = runs.flatMap((run) => run.files).sort();
  assert.deepEqual(planned, listedAll());
  assert.equal(new Set(planned).size, planned.length, "no file is in both passes");
});

test("the browser pass holds exactly the browser checks, at the low cap", () => {
  const passes = planTestRuns();
  const browser = passes[0]!;
  const suite = passes[1]!;
  assert.deepEqual(browser.files, listed("test-support/browser-*.test.ts"));
  assert.equal(browser.concurrency, BROWSER_CONCURRENCY);
  assert.equal(BROWSER_CONCURRENCY, 2);
  assert.ok(suite.files.every((file) => !file.startsWith("test-support/browser-")));
  assert.equal(suite.concurrency, SUITE_CONCURRENCY);
  assert.ok(SUITE_CONCURRENCY > BROWSER_CONCURRENCY && SUITE_CONCURRENCY <= 4);
});

test("nested, root-level and top-level tests are found; node_modules and hidden folders are not (#306)", async (t) => {
  const root = await tempFolder("fishbone-progress-plan-");
  t.after(() => removeFolder(root));
  for (const file of [
    "root.test.ts",
    "client/a.test.ts",
    "client/locales/b.test.ts",
    "server/sub/deep/c.test.ts",
    "test-support/browser-thing.test.ts",
    "node_modules/pkg/d.test.ts",
    "client/node_modules/e.test.ts",
    ".hidden/f.test.ts",
    "client/.secret/g.test.ts",
  ]) {
    const parts = file.split("/");
    await mkdir(join(root, ...parts.slice(0, -1)), { recursive: true });
    await writeFile(join(root, file), "// a stand-in test file for planTestRuns\n");
  }
  const passes = planTestRuns(root);
  const browser = passes[0]!;
  const suite = passes[1]!;
  assert.deepEqual(browser.files, ["test-support/browser-thing.test.ts"]);
  assert.deepEqual(suite.files, [
    "client/a.test.ts",
    "client/locales/b.test.ts",
    "root.test.ts",
    "server/sub/deep/c.test.ts",
  ]);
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
  assert.ok(calls[0]!.args.includes("--test-concurrency=2"));
  assert.ok(calls[1]!.args.includes("--test-concurrency=4"));
  assert.equal(status, 1);
});

test("the first failing pass's exit code is kept when a later pass also fails (#306)", () => {
  const statuses = [3, 5];
  const status = runTestPasses(
    [
      { label: "browser checks", concurrency: 2, files: ["test-support/browser-a.test.ts"] },
      { label: "suite", concurrency: 4, files: ["client/a.test.ts"] },
    ],
    () => ({ status: statuses.shift() ?? 0 }),
  );
  assert.equal(status, 3);
});

test("COVERAGE=1 asks node for a coverage report; without it, none (#306)", (t) => {
  const had = "COVERAGE" in process.env;
  const before = process.env.COVERAGE;
  t.after(() => {
    if (had) process.env.COVERAGE = before;
    else delete process.env.COVERAGE;
  });
  const argsOf = () => {
    let seen: string[] = [];
    runTestPasses([{ label: "suite", concurrency: 4, files: ["client/a.test.ts"] }], (_command, args) => {
      seen = args;
      return { status: 0 };
    });
    return seen;
  };
  delete process.env.COVERAGE;
  assert.ok(!argsOf().includes("--experimental-test-coverage"), "no coverage flag by default");
  process.env.COVERAGE = "1";
  assert.ok(argsOf().includes("--experimental-test-coverage"), "COVERAGE=1 adds the flag");
});
