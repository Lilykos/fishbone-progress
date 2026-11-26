// A command that is allowed a deadline, and a deadline that cleans up after
// itself. Node's test runner starts an isolated worker process per test file, and
// a test's own subject can start processes of its own (this repo's tests run the
// CLI), so killing only the process this module can see leaves the rest running:
// the runner is killed, its worker and the CLI it spawned keep going. The child is
// therefore started in a process group of its own and the whole group is killed at
// the deadline (#55 review of the natural-exit check).
import { spawn, spawnSync } from "node:child_process";

export type BoundedRun = {
  code: number | null;
  signal: NodeJS.Signals | null;
  /** Kept to the tail, enough for a failure message. */
  output: string;
  /** True when the deadline expired and the process tree was killed. */
  killed: boolean;
  elapsedMs: number;
};

export type BoundedOptions = {
  command: string;
  args: string[];
  cwd: string;
  deadlineMs: number;
  env?: NodeJS.ProcessEnv;
  /** Aborting the surrounding test kills the tree too, so nothing outlives it. */
  signal?: AbortSignal;
  outputLimit?: number;
};

// Kill a child and everything it started.
export function killTree(child: { pid?: number; kill(signal?: NodeJS.Signals): boolean }): void {
  const pid = child.pid;
  if (!pid) return;
  if (process.platform === "win32") {
    // Windows has no process groups here; taskkill walks the tree instead.
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    child.kill("SIGKILL");
    return;
  }
  try {
    // The child leads its own group (`detached`), so the negative pid reaches the
    // whole tree: the runner, its isolated worker, and anything a test spawned.
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone, or never became a group leader: fall back to the child itself.
    child.kill("SIGKILL");
  }
}

export function runBounded({ command, args, cwd, deadlineMs, env = process.env, signal, outputLimit = 4_000 }: BoundedOptions): Promise<BoundedRun> {
  const started = Date.now();
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  return new Promise<BoundedRun>((resolve) => {
    let output = "";
    let killed = false;
    let settled = false;
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-outputLimit);
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    const stop = () => {
      if (settled) return;
      killed = true;
      killTree(child);
    };
    const onAbort = () => stop();
    const finish = (code: number | null, exitSignal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ code, signal: exitSignal, output, killed, elapsedMs: Date.now() - started });
    };
    const timer = setTimeout(stop, deadlineMs);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", onAbort, { once: true });
    child.on("exit", finish);
  });
}
