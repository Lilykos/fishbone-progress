// Builds what Orca runs, from source: the worker and the fishbone-progress command.
// Orca installs plugins from Git with no build step, so dist/ is committed.
import { chmod } from "node:fs/promises";
import { ownsPackages } from "./own-packages.mjs";
import { join } from "node:path";
import { ROOT, invokedDirectly } from "./root.mjs";
import { build } from "esbuild";

export { ROOT };

/**
 * Refuses a checkout without node_modules of its own (#165). Its packages would then
 * resolve to another checkout's, and `@getpaseo/plugin` is a symlink to that checkout's
 * adapter, so the bundles would embed code this checkout does not have. esbuild also
 * numbers and orders modules by where the packages sit, so the bytes differ too.
 */
export function requireOwnPackages(root = ROOT) {
  if (!ownsPackages(root)) {
    throw new Error(
      `${root} has no node_modules of its own (its @getpaseo/plugin is not its own adapter), so a build here would embed another checkout's packages and adapter. Run npm install in this worktree first.`,
    );
  }
}

// The entry points and outfiles are relative to this checkout, whatever folder the build starts from.
const common = { bundle: true, logLevel: "warning", legalComments: "inline", absWorkingDir: ROOT };
// React Native code reads Node's `global` (Animated's global.cancelAnimationFrame),
// which Orca's browser frames don't have.
const browserDefine = { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis" };

async function buildAll() {
  requireOwnPackages();
  await build({ ...common, entryPoints: ["src/worker.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/worker.mjs" });
  // Upstream's own command build (its build:cli script), at the path its launcher runs.
  // A shebang, so the package's bin (fishbone-progress) runs it.
  await build({ ...common, entryPoints: ["server/cli.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/server/cli.js", banner: { js: "#!/usr/bin/env node" } });
  // esbuild writes the cli non-executable; it is the package bin, so restore the
  // exec bit a rebuild would otherwise silently drop (#295). Byte-identical, so
  // the committed-bundle freshness check in verify.mjs is unaffected.
  if (process.platform !== "win32") await chmod(join(ROOT, "dist/server/cli.js"), 0o755);
  // Only the mcp subcommand loads the SDK. Ship it beside the launcher entry.
  await build({ ...common, entryPoints: ["server/mcp.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/server/mcp.js" });

  // The panel: upstream's React Native client on react-native-web, in one module
  // beside panel/index.html. Orca loads prebuilt files as they are; only files it
  // transpiles itself have a 1 MiB limit. Not minified, like the worker and the
  // command (#256): the directory's listing policy refuses "minified-to-hide code",
  // so every bundle stays readable, with each module's source path above its code.
  await build({
    ...common,
    entryPoints: ["panel/main.tsx"],
    platform: "browser",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "react",
    alias: { "react-native": "react-native-web" },
    define: browserDefine,
    outfile: "panel/app.js",
  });
}

// Imported by the build test; run as a script it builds.
if (invokedDirectly(import.meta.url)) await buildAll();
