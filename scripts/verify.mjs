#!/usr/bin/env node
// Local verification for Fishbone Progress, the replacement for CI (dropped in #20).
// It runs on the machine you are on: typecheck, build, committed-bundle freshness,
// the test suite, a whitespace check, and the Orca manifest when the CLI is present.
// Nothing here touches a live Orca window or installs anything.
import { spawnSync } from "node:child_process";
import { ownsPackages } from "./own-packages.mjs";
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Every committed bundle file, relative to the checkout (dist/ plus panel/app.js). */
async function bundleFiles(root) {
  const files = [];
  try {
    const entries = await readdir(join(root, "dist"), { recursive: true, withFileTypes: true });
    for (const entry of entries) if (entry.isFile()) files.push(relative(root, join(entry.parentPath, entry.name)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await readFile(join(root, "panel", "app.js"));
    files.push("panel/app.js");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return files.sort();
}

/** SHA-256 of every bundle file in the working tree, so a build can be compared. */
export async function digestBundles(root) {
  const digests = {};
  for (const path of await bundleFiles(root)) {
    digests[path] = createHash("sha256").update(await readFile(join(root, path))).digest("hex");
  }
  return digests;
}

/** Bundle paths a build rewrote, removed or added; empty means every bundle is fresh. */
export function changedBundles(before, after) {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...paths].filter((path) => before[path] !== after[path]).sort();
}

function needsShell(command) {
  return process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
}

function execute(name, command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: needsShell(command),
    env: process.env,
  });
  // Keep stdout verbatim: `git status --porcelain` paths depend on the leading columns.
  const output = [result.stdout, result.stderr].filter((text) => text && text.trim()).join("\n");
  return { name, ok: result.status === 0, status: result.status, output };
}

function locate(base) {
  const finder = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(finder, [base], { encoding: "utf8", env: process.env });
  if (result.error || result.status !== 0) return null;
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? null;
}

function isGitCheckout() {
  return execute("git", "git", ["rev-parse", "--is-inside-work-tree"]).ok;
}

// Hash the working-tree bundles before the build and after it: identical bytes mean
// the bundles were fresh (committed or not); a change means they were stale and the
// build rewrote them, so they must be reviewed and committed with the source.
async function checkBuild() {
  // Without its own node_modules this checkout builds the main checkout's packages and
  // adapter, so its bundles are not its own and the comparison below would blame the
  // bundles. Say what is missing instead (#165).
  if (!ownsPackages(ROOT)) {
    return {
      name: "build",
      ok: false,
      output:
        "This checkout has no node_modules of its own, so its build would embed another checkout's packages and adapter, not its own. Run npm install in this worktree, then npm run verify again.",
    };
  }
  const before = await digestBundles(ROOT);
  const result = execute("build", npmCommand(), ["run", "build"]);
  if (!result.ok) return result;
  const changed = changedBundles(before, await digestBundles(ROOT));
  if (!changed.length) return result;
  return {
    name: "build",
    ok: false,
    output: [
      "The build changed committed bundles:",
      ...changed.map((path) => `  ${path}`),
      "They were stale and this run rebuilt them; review and commit them with the source (npm run build).",
    ].join("\n"),
  };
}

function checkDiff() {
  if (!isGitCheckout()) {
    return { name: "diff", ok: true, skipped: "not a Git checkout; whitespace check skipped" };
  }
  const unstaged = execute("diff", "git", ["diff", "--check"]);
  if (!unstaged.ok) {
    return { ...unstaged, output: `git diff --check found whitespace errors:\n${unstaged.output.trim()}` };
  }
  const staged = execute("diff", "git", ["diff", "--cached", "--check"]);
  if (!staged.ok) {
    return { ...staged, output: `git diff --cached --check found staged whitespace errors:\n${staged.output.trim()}` };
  }
  return staged;
}

function checkManifest() {
  const orca = locate("orca");
  if (!orca) {
    return {
      name: "manifest",
      ok: true,
      skipped: "the orca CLI is not on PATH, so manifest validation was skipped (Orca installs the plugin)",
    };
  }
  const validate = execute("manifest", orca, ["plugin", "validate", ".", "--json"]);
  if (!validate.ok) return validate;
  return execute("manifest", orca, ["plugin", "check", ".", "--json"]);
}

const STEPS = [
  { name: "typecheck", describe: "TypeScript types (tsc --noEmit)", run: () => execute("typecheck", npmCommand(), ["run", "typecheck"]) },
  { name: "build", describe: "rebuild the bundles and check they were fresh", run: checkBuild },
  { name: "test", describe: "node:test suite", run: (built) => execute("test", npmCommand(), built ? ["test", "--ignore-scripts"] : ["test"]) },
  { name: "diff", describe: "whitespace (git diff --check)", run: checkDiff },
  { name: "manifest", describe: "Orca manifest (orca plugin validate and check)", run: checkManifest },
];

function npmCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function printHelp() {
  console.log(`Local verification for Fishbone Progress. This replaces CI, which was dropped (#20).

Usage:
  npm run verify                  every step, in the order below
  npm run verify -- --only=test   one or more steps, comma-separated
  node scripts/verify.mjs --help

Steps:
  typecheck  tsc --noEmit
  build      rebuild dist/ and panel/app.js; fail when the build changed a committed bundle
  test       the node:test suite (includes the headless browser focus checks)
  diff       git diff --check and git diff --cached --check
  manifest   orca plugin validate and check, skipped when the orca CLI is absent

It runs on this machine only, and Fishbone Progress is macOS only. The browser checks use
headless Chrome/Chromium and skip with a message when it is not installed.`);
}

async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    return 0;
  }

  const only = argv.find((arg) => arg.startsWith("--only="));
  let selected = STEPS;
  if (only) {
    const names = only.slice("--only=".length).split(",").map((name) => name.trim()).filter(Boolean);
    const unknown = names.filter((name) => !STEPS.some((step) => step.name === name));
    if (unknown.length || !names.length) {
      console.error(`verify: unknown step "${unknown[0] ?? ""}", expected one or more of: ${STEPS.map((step) => step.name).join(", ")}`);
      return 2;
    }
    selected = STEPS.filter((step) => names.includes(step.name));
  }

  const skipped = [];
  for (const step of selected) {
    console.log(`▶ ${step.name}: ${step.describe}`);
    const result = await step.run(selected.some((item) => item.name === "build"));
    if (!result.ok) {
      console.error(`\n✘ ${step.name} failed${result.status ? ` (exit ${result.status})` : ""}`);
      if (result.output.trim()) console.error(`\n${result.output.trim()}`);
      console.error(`\nFix the failure above and run npm run verify again.`);
      return result.status || 1;
    }
    if (result.skipped) {
      skipped.push(step.name);
      console.log(`⏭ ${step.name} skipped: ${result.skipped}`);
    } else {
      console.log(`✔ ${step.name}`);
    }
  }

  const checked = selected.length - skipped.length;
  console.log(
    `\n✔ verify passed: ${checked} step${checked === 1 ? "" : "s"} checked${skipped.length ? `, ${skipped.length} skipped` : ""} on ${process.platform}.`,
  );
  if (skipped.length) console.log(`  Skipped: ${skipped.join(", ")}.`);
  return 0;
}

// Compare real paths: macOS temp dirs are symlinked, and argv[1] may keep the symlink.
const invoked = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : "";
if (import.meta.url === invoked) process.exitCode = await main(process.argv.slice(2));
