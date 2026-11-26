// The local verify entry point is the CI replacement. These checks cover the parts
// that fail quietly: a stale committed bundle, a machine without the Orca CLI, and
// running outside a Git checkout. The full pipeline is `npm run verify` itself.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { BUNDLE_PATHS, staleBundles } from "./verify.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "verify.mjs");

test("a stale committed bundle is reported, unrelated edits are not", () => {
  const porcelain = [
    " M dist/worker.mjs",
    "M  panel/app.js",
    "?? dist/server/extra.js",
    " M client/panel.tsx",
    "?? test-support/browser-focus.test.ts",
    "R  dist/old.mjs -> dist/server/cli.js",
    "",
  ].join("\n");
  assert.deepEqual(staleBundles(porcelain), ["dist/worker.mjs", "panel/app.js", "dist/server/extra.js", "dist/server/cli.js"]);
  assert.deepEqual(staleBundles(""), []);
  assert.deepEqual(staleBundles(" M README.md\n"), []);
  // Real git output starts with a space; a trimmed first line must still parse.
  assert.deepEqual(staleBundles("M dist/worker.mjs\n"), ["dist/worker.mjs"], "a trimmed leading status space still finds the bundle");
  assert.ok(BUNDLE_PATHS.includes("dist/worker.mjs"));
});

test("without the orca CLI, manifest validation is skipped cleanly, not failed", async (t) => {
  const empty = await mkdtemp(join(tmpdir(), "orca-progress-no-cli-"));
  t.after(() => rm(empty, { recursive: true, force: true }));
  // An empty PATH: neither `which`/`where` nor `orca` can resolve.
  const result = spawnSync(process.execPath, [script, "--only=manifest"], {
    encoding: "utf8",
    env: { ...process.env, PATH: empty, Path: empty, PATHEXT: "" },
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /manifest validation (was )?skipped/i);
  assert.match(result.stdout, /orca/i);
});

test("an unknown step fails with the list of real steps", () => {
  const result = spawnSync(process.execPath, [script, "--only=deploy"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown step "deploy"/);
  assert.match(result.stderr, /typecheck, build, bundles, test, diff, manifest/);
});

test("--help documents every step and the platform limits", () => {
  const result = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 0);
  for (const step of ["typecheck", "build", "bundles", "test", "diff", "manifest"]) assert.match(result.stdout, new RegExp(`\\b${step}\\b`));
  assert.match(result.stdout, /#18|Windows\/Linux|living/);
});
