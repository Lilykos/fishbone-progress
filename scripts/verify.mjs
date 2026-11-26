#!/usr/bin/env node
// Local verification for orca-progress, the replacement for CI (dropped in #20).
// It runs on the machine you are on: typecheck, build, committed-bundle freshness,
// the test suite, a whitespace check, and the Orca manifest when the CLI is present.
// Nothing here touches a live Orca window or installs anything.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The bundles Orca installs from Git; the build must leave them as committed. */
export const BUNDLE_PATHS = ["dist/worker.mjs", "dist/server/cli.js", "panel/app.js"];

/** Paths whose changes a fresh build is allowed to produce (all committed). */
function isBundle(path) {
  return path === "panel/app.js" || path === "dist" || path.startsWith("dist/");
}

/**
 * Committed bundles that a fresh build changed, from `git status --porcelain`.
 * Any change under dist/ or to panel/app.js counts; unrelated edits do not.
 */
export function staleBundles(porcelain) {
  const stale = [];
  for (const line of porcelain.split(/\r?\n/)) {
    if (!line.trim()) continue;
    // Porcelain is `XY path`; tolerate a status space trimmed off the first line.
    const match = /^\s*[ MADRCU?!]{1,2}\s+(.+)$/.exec(line);
    if (!match) continue;
    let path = match[1];
    const rename = path.indexOf(" -> ");
    if (rename >= 0) path = path.slice(rename + 4);
    path = path.replace(/^"(.*)"$/, "$1");
    if (isBundle(path) && !stale.includes(path)) stale.push(path);
  }
  return stale;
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

function checkBundles() {
  if (!isGitCheckout()) {
    return { name: "bundles", ok: true, skipped: "not a Git checkout, so there are no committed bundles to compare" };
  }
  const status = execute("bundles", "git", ["status", "--porcelain", "--", "dist", "panel/app.js"]);
  if (!status.ok) return status;
  const stale = staleBundles(status.output);
  if (!stale.length) return status;
  return {
    name: "bundles",
    ok: false,
    output: [
      "A fresh build changed committed bundles:",
      ...stale.map((path) => `  ${path}`),
      "Commit them with the source (npm run build), so Orca installs what this checkout tests.",
    ].join("\n"),
  };
}

function checkDiff() {
  if (!isGitCheckout()) {
    return { name: "diff", ok: true, skipped: "not a Git checkout; whitespace check skipped" };
  }
  const result = execute("diff", "git", ["diff", "--check"]);
  if (result.ok || !result.output) return result;
  return { ...result, output: `git diff --check found whitespace errors:\n${result.output}` };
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
  { name: "build", describe: "worker and panel bundles (scripts/build.mjs)", run: () => execute("build", npmCommand(), ["run", "build"]) },
  { name: "bundles", describe: "committed bundles match the source", run: checkBundles },
  { name: "test", describe: "node:test suite, which builds first", run: () => execute("test", npmCommand(), ["test"]) },
  { name: "diff", describe: "whitespace (git diff --check)", run: checkDiff },
  { name: "manifest", describe: "Orca manifest (orca plugin validate and check)", run: checkManifest },
];

function npmCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function printHelp() {
  console.log(`Local verification for orca-progress. This replaces CI, which was dropped (#20).

Usage:
  npm run verify                  every step, in the order below
  npm run verify -- --only=test   one or more steps, comma-separated
  node scripts/verify.mjs --help

Steps:
  typecheck  tsc --noEmit
  build      rebuild dist/ and panel/app.js from the source
  bundles    fail when a fresh build changes a committed bundle
  test       the node:test suite (includes the headless browser focus checks)
  diff       git diff --check
  manifest   orca plugin validate and check, skipped when the orca CLI is absent

It runs on this machine only. The browser checks use headless Chrome/Chromium and
skip with a message when it is not installed; Windows/Linux manual coverage stays
tracked by #18 and is not claimed by this command.`);
}

function main(argv) {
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
    const result = step.run();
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
  console.log(`  Windows/Linux manual coverage stays tracked by #18.`);
  return 0;
}

const invoked = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invoked) process.exitCode = main(process.argv.slice(2));
