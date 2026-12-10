// Orca caps a whole encoded reply at 1 MiB: `{ output: value }`, in UTF-8.
// The plugin budgets its own replies tighter, at 900 KiB, so a reply that
// fits the budget always fits the transport, envelope included. One budget
// for every reply — the page preview and the dashboard replies alike —
// measured with replyBytes below, so the numbers cannot drift apart (#298).
// Exported for tests: the fake transport's ceiling must be this platform constant, never a copy.
export const ORCA_REPLY_LIMIT_BYTES = 1024 * 1024;
export const REPLY_BUDGET_BYTES = 900 * 1024;
export const MAX_PAGE_BYTES = REPLY_BUDGET_BYTES;

const encoder = new TextEncoder();

// A reply's size as Orca's transport will encode it: the `{ output: value }`
// envelope, in UTF-8 bytes. Envelope rather than the raw payload, because
// the 1 MiB ceiling counts the envelope — a raw measure undercounts by its
// bytes and is only safe through this budget's headroom.
export function replyBytes(value: unknown): number {
  return encoder.encode(JSON.stringify({ output: value })).length;
}

export type PageRead =
  | { state: "ok"; html: string; name: string; copy: boolean; path: string }
  | { state: "missing" | "outside" | "changed" | "special" | "not_page" | "stale"; copy: boolean }
  | { state: "too_large"; copy: boolean; bytes: number; path: string };

export type PageReply =
  | { html: string; name: string; path: string }
  | { error: "missing" | "outside" | "changed" | "special" | "not_page" | "stale" | "too_large" | "too_large_copy"; path?: string };

export type PageRequest = { path?: string; ref?: string; runId?: number; addedAt?: string; workspaceId?: string };
