// Runs the node:test suite in two passes (#268). Each headless-browser check starts its
// own Chrome, so the browser checks get a pass of their own with a low concurrency cap and
// the rest run with a moderate cap. Every test file runs exactly once; only how many run at
// once changes. A failing pass does not stop the other, and the exit code is the first
// failing pass's (#306).
//
// Discovery walks the whole tree (#306): a `*.test.ts` nested below the top level, or at
// the root itself, is found too, while `node_modules` and hidden folders are skipped at
// every level. Set COVERAGE=1 to ask node for its built-in coverage report (visibility
// only; nothing gates on it yet).
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, invokedDirectly } from "./root.mjs";

export { ROOT };
export const BROWSER_CONCURRENCY = 2;
export const SUITE_CONCURRENCY = 4;

const BROWSER_CHECK = /^test-support\/browser-[^/]*\.test\.ts$/;

/** Every `*.test.ts` under `root`, recursively, split into the browser pass and the suite pass. */
export function planTestRuns(root = ROOT) {
  const files = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        walk(join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
      } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
        files.push(prefix ? `${prefix}/${entry.name}` : entry.name);
      }
    }
  };
  walk(root, "");
  files.sort();
  return [
    { label: "browser checks", concurrency: BROWSER_CONCURRENCY, files: files.filter((f) => BROWSER_CHECK.test(f)) },
    { label: "suite", concurrency: SUITE_CONCURRENCY, files: files.filter((f) => !BROWSER_CHECK.test(f)) },
  ];
}

/** Runs each pass in turn with node --test; returns 0 only when every pass passed. */
export function runTestPasses(runs, run = spawnSync) {
  const coverage = process.env.COVERAGE === "1" || process.env.COVERAGE === "true";
  let status = 0;
  for (const pass of runs) {
    const result = run(
      process.execPath,
      [
        "--import", "./test-support/register-tsx.mjs",
        ...(coverage ? ["--experimental-test-coverage"] : []),
        "--test", "--test-force-exit", `--test-concurrency=${pass.concurrency}`, ...pass.files,
      ],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (status === 0 && result.status !== 0) status = result.status ?? 1;
  }
  return status;
}

if (invokedDirectly(import.meta.url)) {
  process.exitCode = runTestPasses(planTestRuns());
}
