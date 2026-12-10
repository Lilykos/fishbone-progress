// The one way a test points HOME at a throwaway folder (#304). Tests once
// hand-rolled `process.env.HOME = await tempFolder(...)` plus a save/restore
// in `t.after` dozens of times, and twice leaked into the real
// `~/.local/state/fishbone-progress/` (#187): a module-top assignment with no
// restore, then a test restoring the real HOME. Every assignment now goes
// through here, so the restore is always registered and the folder always
// has tempFolder's exit-handler cleanup behind it.
import { realpath } from "node:fs/promises";
import type { TestContext } from "node:test";
import { tempFolder } from "./cleanup.ts";

/** A throwaway folder, resolved the way the server tests compare paths. */
async function folder(prefix: string): Promise<string> {
  return realpath(await tempFolder(prefix));
}

/**
 * Point HOME at a fresh throwaway folder for one test, restoring the previous
 * HOME when the test ends. Returns the folder, for assertions on what landed
 * under it.
 */
export async function throwawayHome(t: TestContext, prefix = "fishbone-progress-home-"): Promise<string> {
  const previous = process.env.HOME;
  const home = await folder(prefix);
  process.env.HOME = home;
  t.after(() => {
    process.env.HOME = previous;
  });
  return home;
}

/** Run `fn` under a throwaway HOME (see throwawayHome), returning its result. */
export async function withHome<T>(t: TestContext, fn: (home: string) => Promise<T> | T, prefix?: string): Promise<T> {
  return fn(await throwawayHome(t, prefix));
}

/**
 * Point HOME at a throwaway folder for a whole test file: there is no test to
 * restore to, and tempFolder's exit handler removes the folder when the
 * process ends. Call once at module top.
 */
export async function throwawayFileHome(prefix = "fishbone-progress-home-"): Promise<string> {
  const home = await folder(prefix);
  process.env.HOME = home;
  return home;
}

/**
 * Point HOME at an existing folder (a prepared fixture) until the returned
 * restore runs — for the synchronous middle of one test, where `t.after` is
 * too late. The one place besides the helpers above that assigns HOME.
 */
export function swapHome(home: string): () => void {
  const previous = process.env.HOME;
  process.env.HOME = home;
  return () => {
    process.env.HOME = previous;
  };
}
