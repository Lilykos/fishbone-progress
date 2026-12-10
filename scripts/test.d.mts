/** The checkout the test passes run in. */
export const ROOT: string;

/** Concurrency cap for the headless-browser checks (each starts its own Chrome). */
export const BROWSER_CONCURRENCY: number;

/** Concurrency cap for the rest of the suite. */
export const SUITE_CONCURRENCY: number;

/** One `node --test` pass: its concurrency cap and the test files it runs. */
export interface TestPass {
  label: string;
  concurrency: number;
  files: string[];
}

/** Every `*.test.ts` under `root`, recursively (node_modules and hidden folders skipped), split into the browser pass and the suite pass. */
export function planTestRuns(root?: string): TestPass[];

/** Runs each pass in turn with node --test; returns 0 only when every pass passed (the first failing pass's exit code wins). COVERAGE=1 asks node for its coverage report. */
export function runTestPasses(
  runs: TestPass[],
  run?: (command: string, args: string[], options: { cwd: string; stdio: "inherit" }) => { status: number | null },
): number;
