// Runs the node:test suite in two passes (#268). Each headless-browser check starts its
// own Chrome, so the browser checks get a pass of their own with a low concurrency cap and
// the rest run with a moderate cap. Every test file runs exactly once; only how many run at
// once changes. A failing pass does not stop the other, and the exit code reports both.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const BROWSER_CONCURRENCY = 2;
export const SUITE_CONCURRENCY = 4;

const BROWSER_CHECK = /^test-support\/browser-[^/]*\.test\.ts$/;

/** The `*\/*.test.ts` files under `root`, split into the browser pass and the suite pass. */
export function planTestRuns(root = ROOT) {
  const files = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith(".")) continue;
    for (const file of readdirSync(join(root, dir.name), { withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith(".test.ts")) files.push(`${dir.name}/${file.name}`);
    }
  }
  files.sort();
  return [
    { label: "browser checks", concurrency: BROWSER_CONCURRENCY, files: files.filter((f) => BROWSER_CHECK.test(f)) },
    { label: "suite", concurrency: SUITE_CONCURRENCY, files: files.filter((f) => !BROWSER_CHECK.test(f)) },
  ];
}

/** Runs each pass in turn with node --test; returns 0 only when every pass passed. */
export function runTestPasses(runs, run = spawnSync) {
  let status = 0;
  for (const pass of runs) {
    const result = run(
      process.execPath,
      ["--import", "./test-support/register-tsx.mjs", "--test", "--test-force-exit", `--test-concurrency=${pass.concurrency}`, ...pass.files],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (result.status !== 0) status = result.status ?? 1;
  }
  return status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = runTestPasses(planTestRuns());
}
