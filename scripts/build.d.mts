/** The checkout the bundles are built in. */
export const ROOT: string;

/** Throws unless `root` has node_modules of its own (#165). */
export function requireOwnPackages(root?: string): void;
