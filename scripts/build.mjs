// Builds what Orca runs, from source: the worker and the orca-progress command.
// Orca installs plugins from Git with no build step, so dist/ is committed.
import { build } from "esbuild";

const common = { bundle: true, logLevel: "warning", legalComments: "inline" };

await build({ ...common, entryPoints: ["src/worker.ts"], platform: "node", format: "esm", target: "node22", outfile: "dist/worker.mjs" });
