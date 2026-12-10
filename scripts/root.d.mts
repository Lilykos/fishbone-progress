/** The checkout root: scripts/ sits directly under it. */
export const ROOT: string;

/** Whether the file at `metaUrl` is the program on the command line (realpath-correct). */
export function invokedDirectly(metaUrl: string): boolean;

/** Encodes the PNG at `pngPath` to lossless WebP at `outPath` with cwebp (`CWEBP_PATH` overrides the binary). */
export function encodeWebp(pngPath: string, outPath: string): void;
