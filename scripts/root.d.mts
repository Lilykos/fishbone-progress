/** The checkout root: scripts/ sits directly under it. */
export const ROOT: string;

/** Whether the file at `metaUrl` is the program on the command line (realpath-correct). */
export function invokedDirectly(metaUrl: string): boolean;

/** The encoder the image scripts run: `CWEBP_PATH` names it, or libwebp's `cwebp` on PATH. */
export function cwebpCommand(env?: { [key: string]: string | undefined }): string;

/** Lossless and exact: the arguments both image scripts encode with. */
export function webpArgs(source: string, out: string): string[];

/** Encodes the PNG at `pngPath` to lossless WebP at `outPath` with cwebp (`CWEBP_PATH` overrides the binary). */
export function encodeWebp(pngPath: string, outPath: string): void;
