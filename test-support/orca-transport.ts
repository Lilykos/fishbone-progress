// The headless stand-in for Orca's panel transport. Orca JSON-encodes
// `{ output: value }`, caps the whole reply at 1 MiB and accepts plain JSON only;
// these checks make the fake transport enforce the same contract. The limit
// is the shared platform constant (#298), so the fake cannot drift from the
// ceiling it models; its measuring below stays independent of the plugin's.
import { ORCA_REPLY_LIMIT_BYTES } from "../shared/page.ts";

export const ORCA_REPLY_BYTES = ORCA_REPLY_LIMIT_BYTES;

function reject(path: string, expected: string): never {
  throw new Error(`Orca answers must be plain JSON: ${path} is not ${expected}`);
}

function plain(value: unknown, path: string, ancestors: Set<object>): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) reject(path, "a finite number");
    return;
  }
  if (typeof value === "undefined") reject(path, "a defined value");
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") reject(path, "a JSON value");
  const object = value as object;
  if (ancestors.has(object)) reject(path, "an acyclic value");

  ancestors.add(object);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      if (!(index in value)) reject(`${path}[${index}]`, "a defined array element");
      plain(value[index], `${path}[${index}]`, ancestors);
    }
    for (const key of Object.keys(value)) if (!/^\d+$/.test(key)) reject(`${path}.${key}`, "a plain array");
    if (Object.getOwnPropertySymbols(value).length) reject(path, "a plain array");
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) reject(path, "a plain object");
    if (Object.getOwnPropertySymbols(value).length) reject(path, "a plain object");
    for (const key of Object.keys(value)) plain((value as Record<string, unknown>)[key], `${path}.${key}`, ancestors);
  }
  ancestors.delete(object);
}

/** Throw unless `value` survives a JSON round-trip unchanged: the answer Orca accepts. */
export function assertPlainJson<T>(value: T, path = "$"): T {
  plain(value, path, new Set());
  return value;
}

// Match Orca's panel transport: it JSON-encodes `{ output: value }` and limits
// the entire reply, then the panel receives a JSON-decoded copy.
export function orcaReply<T>(value: T): T {
  assertPlainJson(value);
  const envelope = { output: value };
  const encoded = JSON.stringify(envelope);
  const bytes = Buffer.byteLength(encoded, "utf8");
  if (bytes > ORCA_REPLY_BYTES) throw new Error(`Orca reply exceeds the 1 MiB transport limit (${bytes} encoded bytes)`);
  return JSON.parse(encoded).output as T;
}
