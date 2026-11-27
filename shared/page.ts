// Maximum UTF-8 JSON reply size for a page preview.
export const MAX_PAGE_BYTES = 900 * 1024;

export type PageRead =
  | { state: "ok"; html: string; name: string; copy: boolean; path: string }
  | { state: "missing" | "outside" | "changed" | "special" | "not_page" | "stale"; copy: boolean }
  | { state: "too_large"; copy: boolean; bytes: number; path: string };

export type PageReply =
  | { html: string; name: string; path: string }
  | { error: "missing" | "outside" | "changed" | "special" | "not_page" | "stale" | "too_large" | "too_large_copy"; path?: string };

export type PageRequest = { path?: string; ref?: string; runId?: number; addedAt?: string; workspaceId?: string };
