// A build embeds the packages it resolves, so the committed bundles only match a
// checkout that has its own node_modules (#165). A worktree without one resolves the
// main checkout's packages and adapter, so the build must refuse rather than write
// bundles that are not this checkout's.
import assert from "node:assert/strict";
import { mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { removeFolder, tempFolder } from "../test-support/cleanup.ts";
import { ROOT, requireOwnPackages } from "./build.mjs";

test("a checkout without node_modules of its own is refused, and the fix is named", async (t) => {
  const root = await tempFolder("orca-progress-build-");
  t.after(() => removeFolder(root));
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/);
  await mkdir(join(root, "node_modules", "@getpaseo"), { recursive: true });
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/, "an empty or partial install is not this checkout's");
  const elsewhere = await tempFolder("orca-progress-build-other-");
  t.after(() => removeFolder(elsewhere));
  await mkdir(join(elsewhere, "adapter"));
  await symlink(join(elsewhere, "adapter"), join(root, "node_modules", "@getpaseo", "plugin"));
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/, "a plugin link into another checkout's adapter is refused");
});

test("a checkout whose @getpaseo/plugin is its own adapter builds", async (t) => {
  const root = await tempFolder("orca-progress-build-");
  t.after(() => removeFolder(root));
  await mkdir(join(root, "adapter"));
  await mkdir(join(root, "node_modules", "@getpaseo"), { recursive: true });
  await symlink("../../adapter", join(root, "node_modules", "@getpaseo", "plugin"));
  assert.doesNotThrow(() => requireOwnPackages(root));
});

test("the committed bundles name no module path above the checkout", async () => {
  for (const path of ["dist/worker.mjs", "dist/server/cli.js", "panel/app.js"]) {
    const text = await readFile(join(ROOT, path), "utf8");
    assert.doesNotMatch(text, /^\/\/ \.\.\//m, `${path} would differ when built from another checkout`);
  }
});
