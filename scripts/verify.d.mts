/** SHA-256 of every bundle file (dist/ plus panel/app.js) under `root`. */
export function digestBundles(root: string): Promise<Record<string, string>>;

/** Bundle paths a build rewrote, removed or added; empty means every bundle is fresh. */
export function changedBundles(before: Record<string, string>, after: Record<string, string>): string[];
