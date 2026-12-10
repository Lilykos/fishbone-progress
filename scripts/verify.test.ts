// The local verify entry point is the CI replacement. These checks cover the parts
// that fail quietly: a stale bundle rebuild, a machine without the Orca CLI, and
// running outside a Git checkout. The full pipeline is `npm run verify` itself.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { removeFolder, tempFolder } from "../test-support/cleanup.ts";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { changedBundles, digestBundles } from "./verify.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "verify.mjs");

async function temp(t: test.TestContext, prefix: string): Promise<string> {
  const root = await tempFolder(prefix);
  t.after(() => removeFolder(root));
  return root;
}

/**
 * The environment for npm children this test starts. `npm test --ignore-scripts` (what
 * `npm run verify` uses) exports npm_config_ignore_scripts=true to everything beneath it,
 * which would silently skip `pretest` in the nested npm runs below. Strip it so they see
 * npm's defaults.
 */
function npmEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.npm_config_ignore_scripts;
  delete env.NPM_CONFIG_IGNORE_SCRIPTS;
  return env;
}

async function runVerify(root: string, args: string[]) {
  return spawnSync(process.execPath, [join(root, "scripts", "verify.mjs"), ...args], { cwd: root, encoding: "utf8", timeout: 60_000 });
}

/**
 * A throwaway checkout containing the real verify script, for Git-bound steps. It has its
 * own node_modules, as a real checkout does after npm install: the build step refuses one
 * without (#165), and these tests are about what comes after that.
 */
async function project(t: test.TestContext): Promise<string> {
  const root = await temp(t, "fishbone-progress-verify-");
  await mkdir(join(root, "scripts"), { recursive: true });
  await copyFile(script, join(root, "scripts", "verify.mjs"));
  await copyFile(join(dirname(script), "own-packages.mjs"), join(root, "scripts", "own-packages.mjs"));
  await copyFile(join(dirname(script), "root.mjs"), join(root, "scripts", "root.mjs"));
  await mkdir(join(root, "adapter"));
  await mkdir(join(root, "node_modules", "@getpaseo"), { recursive: true });
  await symlink("../../adapter", join(root, "node_modules", "@getpaseo", "plugin"));
  return root;
}

test("bundles whose bytes a build did not change are fresh, even uncommitted", async (t) => {
  const root = await temp(t, "fishbone-progress-fresh-");
  await mkdir(join(root, "dist", "server"), { recursive: true });
  await mkdir(join(root, "panel"), { recursive: true });
  for (const path of ["dist/worker.mjs", "dist/server/cli.js", "panel/app.js"]) await writeFile(join(root, path), `built ${path}`);
  const before = await digestBundles(root);
  // The "build" produces the same bytes: fresh, whether or not they are committed.
  assert.deepEqual(changedBundles(before, await digestBundles(root)), []);
  assert.deepEqual(Object.keys(before).sort(), ["dist/server/cli.js", "dist/worker.mjs", "panel/app.js"]);
});

test("bundles a build rewrote, removed or added are stale", async (t) => {
  const root = await temp(t, "fishbone-progress-stale-");
  await mkdir(join(root, "dist", "server"), { recursive: true });
  await mkdir(join(root, "panel"), { recursive: true });
  for (const path of ["dist/worker.mjs", "dist/server/cli.js", "panel/app.js"]) await writeFile(join(root, path), `built ${path}`);
  const before = await digestBundles(root);

  await writeFile(join(root, "dist", "worker.mjs"), "rebuilt with different bytes");
  assert.deepEqual(changedBundles(before, await digestBundles(root)), ["dist/worker.mjs"], "a rewritten bundle is stale");

  await rm(join(root, "panel", "app.js"));
  assert.deepEqual(changedBundles(before, await digestBundles(root)), ["dist/worker.mjs", "panel/app.js"], "a removed bundle is stale");

  await writeFile(join(root, "dist", "extra.mjs"), "a new chunk");
  assert.deepEqual(changedBundles(before, await digestBundles(root)), ["dist/extra.mjs", "dist/worker.mjs", "panel/app.js"], "a new bundle file is stale");
});

test("staged and unstaged whitespace errors both fail, and a non-Git checkout skips", async (t) => {
  const staged = await project(t);
  spawnSync("git", ["init", "-q", staged], { encoding: "utf8" });
  await writeFile(join(staged, "notes.txt"), "trailing whitespace   \n");
  spawnSync("git", ["add", "notes.txt"], { cwd: staged, encoding: "utf8" });
  const stagedResult = await runVerify(staged, ["--only=diff"]);
  assert.notEqual(stagedResult.status, 0, stagedResult.stdout + stagedResult.stderr);
  assert.match(stagedResult.stderr, /git diff --cached --check found staged whitespace errors/);

  const unstaged = await project(t);
  spawnSync("git", ["init", "-q", unstaged], { encoding: "utf8" });
  await writeFile(join(unstaged, "notes.txt"), "clean\n");
  spawnSync("git", ["add", "notes.txt"], { cwd: unstaged, encoding: "utf8" });
  await writeFile(join(unstaged, "notes.txt"), "trailing whitespace   \n");
  const unstagedResult = await runVerify(unstaged, ["--only=diff"]);
  assert.notEqual(unstagedResult.status, 0, unstagedResult.stdout + unstagedResult.stderr);
  assert.match(unstagedResult.stderr, /git diff --check found whitespace errors/);

  const loose = await project(t);
  const looseResult = await runVerify(loose, ["--only=diff"]);
  assert.equal(looseResult.status, 0, looseResult.stdout + looseResult.stderr);
  assert.match(looseResult.stdout, /not a Git checkout/);
});

test("without the orca CLI, manifest validation is skipped cleanly, not failed", async (t) => {
  const empty = await temp(t, "fishbone-progress-no-cli-");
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
  assert.match(result.stderr, /typecheck, build, test, diff, manifest/);
});

test("--help documents every step and the platform limits", () => {
  const result = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 0);
  for (const step of ["typecheck", "build", "test", "diff", "manifest"]) assert.match(result.stdout, new RegExp(`\\b${step}\\b`));
  assert.match(result.stdout, /macOS only/);
  assert.doesNotMatch(result.stdout, /Windows|Linux/i);
});

test("verify builds once, test-only and standalone npm test build first", async (t) => {
  const root = await project(t);
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  packageJson.scripts = { ...packageJson.scripts, build: "node scripts/probe.mjs build", pretest: "node scripts/probe.mjs build", test: "node scripts/probe.mjs test" };
  await writeFile(join(root, "package.json"), JSON.stringify(packageJson));
  await writeFile(join(root, "scripts", "probe.mjs"), 'import { appendFileSync } from "node:fs"; appendFileSync("calls", process.argv[2] + "\\n");');
  for (const [command, args, expected] of [
    [process.execPath, [join(root, "scripts", "verify.mjs"), "--only=build,test"], "build\ntest\n"],
    [process.execPath, [join(root, "scripts", "verify.mjs"), "--only=test"], "build\ntest\n"],
    ["npm", ["test"], "build\ntest\n"],
  ] as const) {
    await rm(join(root, "calls"), { force: true });
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout: 30_000, env: npmEnv() });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(await readFile(join(root, "calls"), "utf8"), expected);
  }
});

test("verify rejects a build that changes bundle bytes", async (t) => {
  const root = await project(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "worker.mjs"), "stale");
  await writeFile(join(root, "package.json"), JSON.stringify({ scripts: { build: "node scripts/build.mjs" } }));
  await writeFile(join(root, "scripts", "build.mjs"), 'import { writeFileSync } from "node:fs"; writeFileSync("dist/worker.mjs", "fresh");');
  const result = await runVerify(root, ["--only=build"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /dist\/worker.mjs/);
});

// #165: a worktree has no node_modules of its own until npm install, so its packages
// are the main checkout's. Its bundles would not be its own, and the step must say so
// rather than report the bundles as stale (or build them).
test("a checkout without its own node_modules is told to npm install, not reported as stale bundles", async (t) => {
  const root = await temp(t, "fishbone-progress-no-packages-");
  await mkdir(join(root, "scripts"), { recursive: true });
  await copyFile(script, join(root, "scripts", "verify.mjs"));
  await copyFile(join(dirname(script), "own-packages.mjs"), join(root, "scripts", "own-packages.mjs"));
  await copyFile(join(dirname(script), "root.mjs"), join(root, "scripts", "root.mjs"));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "worker.mjs"), "committed");
  await writeFile(join(root, "package.json"), JSON.stringify({ scripts: { build: "node scripts/build.mjs" } }));
  const result = await runVerify(root, ["--only=build"]);
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /Run npm install in this worktree/);
  assert.doesNotMatch(result.stderr, /changed committed bundles|stale/);
  assert.equal(await readFile(join(root, "dist", "worker.mjs"), "utf8"), "committed", "nothing was rebuilt");
});
