// Builds what Orca runs, from source: the worker and the orca-progress command.
// Orca installs plugins from Git with no build step, so dist/ is committed.
import { build } from "esbuild";

const common = { bundle: true, logLevel: "warning", legalComments: "inline" };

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
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
  outfile: "panel/app.js",
});

// The PDF editor tab, built the same way beside editor/pdf.html.
await build({
  ...common,
  entryPoints: ["editor/main.tsx"],
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  jsx: "automatic",
  jsxImportSource: "react",
  alias: { "react-native": "react-native-web" },
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
  outfile: "editor/app.js",
});
