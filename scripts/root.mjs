// The one place the checkout root comes from, whether a scripts/ entry point is the
// program being run, and the lossless-WebP encoding the image scripts share (#306).
// Every file under scripts/ imports from here instead of re-deriving the root from
// import.meta.url its own way, so a checkout that is moved or reached through a
// symlink still resolves to itself.
//
// server/cli.ts keeps its own isMain: it is upstream code, already realpath-correct,
// and the server importing scripts/ would invert the layers. (Noted here so the
// duplication is deliberate, not an oversight.)
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The checkout root: scripts/ sits directly under it. */
export const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * Whether the file at `metaUrl` (an `import.meta.url`) is the program on the command
 * line. Both sides are realpath'd: macOS temp dirs are symlinked (`/var` → `/private/var`)
 * and argv[1] may keep the symlink, so a plain string compare would miss. Never throws:
 * no argv[1], or a path that does not resolve, just means "not the entry point".
 */
export function invokedDirectly(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

/**
 * Encodes the PNG at `pngPath` to lossless WebP at `outPath` with cwebp: the panel
 * shots and catalog posters are flat colour and text, and lossless decodes to the very
 * pixels captured. `CWEBP_PATH` overrides the binary, as it always has.
 */
export function cwebpCommand(env = process.env) {
  return env.CWEBP_PATH || "cwebp";
}

export function webpArgs(source, out) {
  return ["-quiet", "-lossless", "-exact", "-z", "9", "-metadata", "none", source, "-o", out];
}

export function encodeWebp(pngPath, outPath) {
  execFileSync(cwebpCommand(), webpArgs(pngPath, outPath), { stdio: "inherit" });
}
