// Builds what Orca runs, from source: the worker and the orca-progress command.
// Orca installs plugins from Git with no build step, so dist/ is committed.
import { statSync } from "node:fs";
import { build } from "esbuild";

const common = { bundle: true, logLevel: "warning", legalComments: "inline" };
// React Native code reads Node's `global` (Animated's global.cancelAnimationFrame),
// which Orca's browser frames don't have.
const browserDefine = { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis" };

await build({ ...common, entryPoints: ["src/worker.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/worker.mjs" });
// Upstream's own command build (its build:cli script), at the path its launcher runs.
await build({ ...common, entryPoints: ["server/cli.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/server/cli.js" });

// The panel: upstream's React Native client on react-native-web, in one module
// beside panel/index.html. Orca loads prebuilt files as they are; only files it
// transpiles itself have a 1 MiB limit.
await build({
  ...common,
  entryPoints: ["panel/main.tsx"],
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  jsx: "automatic",
  jsxImportSource: "react",
  alias: { "react-native": "react-native-web" },
  define: browserDefine,
  outfile: "panel/app.js",
});


// Orca loads prebuilt files at any size, but a bundle past ~2 MB usually means a
// dependency pulled in far more than it should.
const WARN_BYTES = 2 * 1024 * 1024;
for (const file of ["dist/worker.mjs", "dist/server/cli.js", "panel/app.js"]) {
  const bytes = statSync(file).size;
  if (bytes > WARN_BYTES) console.warn(`warning: ${file} is ${(bytes / 1024 / 1024).toFixed(1)} MB, over the 2 MB this plugin expects`);
}
