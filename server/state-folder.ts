// Tidemark (#252): the per-user state folder moved from
// ~/.local/state/orca-progress to ~/.local/state/tidemark. This module says
// which one holds the state now, and moves the old one across once.
//
// The move is a single rename inside ~/.local/state, so every run, lock and
// attachment arrives together or not at all; a link is then left at the old
// path, so anything that still writes there (an older copy of the plugin, an
// agent's launcher that has not been updated) writes into the new folder. A
// marker written into the folder just before the rename lets a later call
// finish the link if a process stopped between the two steps.
import { lstatSync, readdirSync, renameSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const STATE_NAME = "tidemark";
export const LEGACY_STATE_NAME = "orca-progress";
const MARKER = ".moved-from-orca-progress";
const BOTH_NOTE = "TIDEMARK-README.txt";

export function stateFolders(home = homedir()) {
  const base = join(home, ".local", "state");
  return { base, current: join(base, STATE_NAME), legacy: join(base, LEGACY_STATE_NAME) };
}

type Kind = "missing" | "folder" | "link" | "other";

function kind(path: string): Kind {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return "missing";
  if (info.isSymbolicLink()) return "link";
  return info.isDirectory() ? "folder" : "other";
}

// Read only, so it is safe anywhere: the new folder once it exists; until then
// an old folder that hasn't moved yet (the move failed, or hasn't run), so no
// run disappears from the panel.
export function resolveStateRoot(home = homedir()): string {
  const { current, legacy } = stateFolders(home);
  if (kind(current) !== "missing") return current;
  return kind(legacy) === "folder" ? legacy : current;
}

export type MigrationState = "fresh" | "moved" | "done" | "both" | "failed";
export type Migration = { state: MigrationState; message?: string };

function code(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException)?.code;
}

// The old path becomes a link to the new folder. Another process may make the
// same link at the same moment; either link is the same link.
function linkLegacy(current: string, legacy: string): Migration {
  try {
    symlinkSync(process.platform === "win32" ? current : STATE_NAME, legacy, "junction");
  } catch (error) {
    if (code(error) !== "EEXIST") return { state: "failed", message: `Moved the state to ${current}, but could not link ${legacy} to it: ${(error as Error).message}` };
    const now = kind(legacy);
    if (now === "link") return { state: "moved" };
    // Something wrote the old folder again between the rename and the link.
    // An empty one is replaced; one with files in it is left for the user.
    if (now === "folder" && readdirSync(legacy).length === 0) {
      try {
        rmdirSync(legacy);
        return linkLegacy(current, legacy);
      } catch {}
    }
    return both(current, legacy);
  }
  return { state: "moved" };
}

function both(current: string, legacy: string): Migration {
  const message = `Both ${legacy} and ${current} exist. Tidemark uses ${current} and leaves ${legacy} as it is: move any runs you still need from it, then delete it.`;
  try {
    writeFileSync(join(legacy, BOTH_NOTE), `${message}\n`, { flag: "wx" });
  } catch {}
  return { state: "both", message };
}

// Moves the old state folder to the new one, once. Safe to run from many
// processes at once and on every start: each step either finds the work done
// or does it. Never deletes a run; a folder it cannot move stays where it is
// and stays in use (resolveStateRoot).
export function migrateStateFolder(home = homedir()): Migration {
  const { current, legacy } = stateFolders(home);
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = kind(current);
    const old = kind(legacy);
    if (old === "missing") {
      // A process stopped between the rename and the link: finish the link.
      if (now === "folder" && kind(join(current, MARKER)) !== "missing") return linkLegacy(current, legacy);
      return { state: now === "missing" ? "fresh" : "done" };
    }
    if (old !== "folder") return { state: "done" };
    if (now !== "missing") {
      // An empty old folder holds nothing to keep.
      if (now === "folder" && kind(join(current, MARKER)) !== "missing" && readdirSync(legacy).length === 0) {
        try {
          rmdirSync(legacy);
        } catch {}
        continue;
      }
      return both(current, legacy);
    }
    try {
      writeFileSync(join(legacy, MARKER), `Moved to ~/.local/state/${STATE_NAME} by Tidemark.\n`);
      renameSync(legacy, current);
    } catch (error) {
      // Another process moved it first, or made the new folder: look again.
      if (["ENOENT", "EEXIST", "ENOTEMPTY", "EISDIR", "ENOTDIR"].includes(code(error) ?? "")) continue;
      return { state: "failed", message: `Could not move ${legacy} to ${current}: ${(error as Error).message}. Tidemark keeps using ${legacy}.` };
    }
    return linkLegacy(current, legacy);
  }
  return { state: "done" };
}

// The entry points (the command, the worker) call this. Under node:test it does
// nothing unless a test names its own HOME: a test must never move the real
// folder of whoever runs the suite.
export function migrateStateOnStart(home?: string, env: NodeJS.ProcessEnv = process.env): Migration | null {
  if (home === undefined && env.NODE_TEST_CONTEXT) return null;
  try {
    return migrateStateFolder(home ?? homedir());
  } catch (error) {
    return { state: "failed", message: (error as Error).message };
  }
}
