import { realpathSync } from "node:fs";
import { join } from "node:path";

/**
 * Whether this checkout's packages are its own (#165): `@getpaseo/plugin` must resolve
 * to this checkout's adapter. A worktree without node_modules, an empty or partial
 * install, or a link into another checkout would build someone else's adapter.
 */
export function ownsPackages(root) {
  try {
    return realpathSync(join(root, "node_modules", "@getpaseo", "plugin")) === realpathSync(join(root, "adapter"));
  } catch {
    return false;
  }
}
