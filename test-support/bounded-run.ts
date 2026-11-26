// A command that is allowed a deadline, and a deadline that cleans up after
// itself. Two things make that more than `setTimeout(kill)`: the process this
// module spawns can start processes of its own (this repo's tests run the CLI),
// and it can also exit before they do, so "my child exited" is not "the run is
// over". The child therefore leads a process group of its own (`detached`), and
// the run is finished only when that group is empty — the deadline is never
// cancelled by the leader leaving. When the deadline passes, the whole group is
// killed (#55 and #111 reviews: a killed runner used to orphan its isolated test
// worker, and an early exit used to report success with a descendant still alive).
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

// How often the group is looked at, so a finished run settles promptly.
const POLL_MS = 50;
// After a kill, how long to wait for the group to empty (a killed process is
// still in its group until its parent reaps it) before reporting anyway.
const REAP_GRACE_MS = 5_000;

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
  const detached = process.platform !== "win32";
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached });
  return new Promise<BoundedRun>((resolve) => {
    let output = "";
    let killed = false;
    let killedAt = 0;
    let settled = false;
    let exited: { code: number | null; signal: NodeJS.Signals | null } | null = null;
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-outputLimit);
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    // The leader's own exit, for the code a caller reports; it does not end the run.
    child.on("exit", (code, exitSignal) => {
      exited = { code, signal: exitSignal };
    });

    // Nothing the run started is left: no group member answers a signal 0. Without
    // process groups (Windows) only the leader can be asked.
    const groupEmpty = () => {
      const pid = child.pid;
      if (!pid) return exited !== null;
      if (process.platform === "win32") return exited !== null;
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
        if (Date.now() - started >= deadlineMs) stop();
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
