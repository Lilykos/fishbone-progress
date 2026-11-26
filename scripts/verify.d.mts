/** Committed bundles the freshness step compares after a build. */
export const BUNDLE_PATHS: string[];

/** Bundle paths changed according to `git status --porcelain` output. */
export function staleBundles(porcelain: string): string[];
