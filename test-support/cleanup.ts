// Chrome and the temp folder it profiles in must not outlive the check that started
// them. A check that hits its own timeout is cancelled by node:test, which never runs
// the async teardown, so the browser harness also cleans up when the test process
// exits, where only synchronous calls are allowed (#150).
import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";

const folders = new Set<string>();
const children = new Set<ChildProcess>();
let installed = false;

function install(): void {
  if (installed) return;
  installed = true;
  process.once("exit", () => {
    for (const child of children) {
      try {
        if (child.exitCode === null) child.kill("SIGKILL");
      } catch {
        // The child is already gone; there is nothing left to kill.
      }
    }
    for (const folder of folders) {
      try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {
        // Best effort on the way out: a folder that cannot be removed must not mask
        // the check's own result.
      }
    }
  });
}

/** A temp folder, removed on exit even when a cancelled check never tears down. */
export async function tempFolder(prefix: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  folders.add(folder);
  install();
  return folder;
}

/** Removes a temp folder now; a folder that resists removal stays tracked for exit. */
export async function removeFolder(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  folders.delete(folder);
}

/** A child process, killed on exit even when a cancelled check never tears down. */
export function trackChild(child: ChildProcess): void {
  children.add(child);
  install();
  child.once("exit", () => children.delete(child));
}
