// One read/write pair for the plugin's small JSON state files (#297): the
// question-mode mirror (server/question-mode.ts), the What's-new seen
// version (server/whats-new.ts) and the last-save status (server/store.ts).
// Each used to re-implement the same shape — parse with a schema, fall back
// on any failure, write atomically — and the status file's hand-rolled
// validation differed from the other two only by accident.
//
// This is its own module rather than more of system.ts: system.ts stays the
// schema-free primitives (bounded subprocesses, link-safe writes), and this
// builds the JSON policy on top of its writeFileIn. The timeout/maxBuffer
// mechanism runProgramResult shares lives in system.ts with runProgram.
//
// readJsonState never throws: a missing file, damaged JSON and a schema
// mismatch all read as the caller's fallback, which is what every current
// reader already did. writeJsonState throws like writeFileIn does; whether a
// failed write is swallowed is each caller's choice, kept where it was —
// the question-mode mirror and the last-save record swallow theirs, the
// What's-new dismissal propagates its.
//
// Every write is one JSON line ending in a newline (#297 standardizes on
// it; the two older writers already did). No reader depends on a missing
// newline: all three parse JSON, which ignores trailing whitespace, and
// the status file's only reader is lastSaveStatus below.
import { readFile } from "node:fs/promises";
import type { ZodType } from "zod";
import { writeFileIn } from "./system.ts";

export async function readJsonState<T>(path: string, schema: ZodType<T>, fallback: T): Promise<T>;
export async function readJsonState<T>(path: string, schema: ZodType<T>, fallback: null): Promise<T | null>;
export async function readJsonState(path: string, schema: ZodType<unknown>, fallback: unknown): Promise<unknown> {
  try {
    return schema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return fallback;
  }
}

// The name is a name inside `folder`, not a path: going through writeFileIn
// keeps the escape and link checks every state write already had. `mode` is
// the file's permission, as writeFileIn's; a caller's folder privacy stays
// its own makeFolder call (recordSave's 0o700).
export async function writeJsonState(folder: string, name: string, value: unknown, { mode }: { mode?: number } = {}): Promise<void> {
  await writeFileIn(folder, name, `${JSON.stringify(value)}\n`, { atomic: true, mode });
}
