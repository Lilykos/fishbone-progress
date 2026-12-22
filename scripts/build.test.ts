// A build embeds the packages it resolves, so the committed bundles only match a
// checkout that has its own node_modules (#165). A worktree without one resolves the
// main checkout's packages and adapter, so the build must refuse rather than write
// bundles that are not this checkout's.
import assert from "node:assert/strict";
import { mkdir, readFile, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { removeFolder, tempFolder } from "../test-support/cleanup.ts";
import { ROOT, requireOwnPackages } from "./build.mjs";
import { ROOT as ROOT_FROM_ROOT, invokedDirectly } from "./root.mjs";

test("a checkout without node_modules of its own is refused, and the fix is named", async (t) => {
  const root = await tempFolder("fishbone-progress-build-");
  t.after(() => removeFolder(root));
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/);
  await mkdir(join(root, "node_modules", "@getpaseo"), { recursive: true });
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/, "an empty or partial install is not this checkout's");
  const elsewhere = await tempFolder("fishbone-progress-build-other-");
  t.after(() => removeFolder(elsewhere));
  await mkdir(join(elsewhere, "adapter"));
  await symlink(join(elsewhere, "adapter"), join(root, "node_modules", "@getpaseo", "plugin"));
  assert.throws(() => requireOwnPackages(root), /Run npm install in this worktree/, "a plugin link into another checkout's adapter is refused");
});

test("a checkout whose @getpaseo/plugin is its own adapter builds", async (t) => {
  const root = await tempFolder("fishbone-progress-build-");
  t.after(() => removeFolder(root));
  await mkdir(join(root, "adapter"));
  await mkdir(join(root, "node_modules", "@getpaseo"), { recursive: true });
  await symlink("../../adapter", join(root, "node_modules", "@getpaseo", "plugin"));
  assert.doesNotThrow(() => requireOwnPackages(root));
});

test("the committed bundles name no module path above the checkout", async () => {
  for (const path of BUNDLES) {
    const text = await readFile(join(ROOT, path), "utf8");
    assert.doesNotMatch(text, /^\/\/ \.\.\//m, `${path} would differ when built from another checkout`);
  }
});

// #256: the bundles are built unminified, so every file in the tree reads as code
// (the listing policy refuses "minified-to-hide code"), and zod is imported as a
// namespace so only the schemas the code uses are bundled, not its 40 locales,
// JSON Schema import or JIT compiler.
const BUNDLES = ["dist/worker.mjs", "dist/server/cli.js", "dist/server/mcp.js", "panel/app.js"];

test("the committed bundles are not minified: no line is longer than 10,000 characters", async () => {
  for (const path of BUNDLES) {
    const text = await readFile(join(ROOT, path), "utf8");
    const longest = Math.max(...text.split("\n").map((line) => line.length));
    assert.ok(longest <= 10_000, `${path} has a line of ${longest} characters`);
  }
});

// #295: the package bin is dist/server/cli.js, so it must stay executable after
// a rebuild (esbuild writes it non-executable) and in git (100755).
test("the cli bundle is executable, so its shebang and the package bin work (#295)", async (t) => {
  if (process.platform === "win32") {
    t.skip("exec bits do not apply on win32");
    return;
  }
  const { mode } = await stat(join(ROOT, "dist/server/cli.js"));
  assert.ok(mode & 0o111, `dist/server/cli.js mode ${mode.toString(8)} has no exec bit`);
});

// #306: the checkout root is derived once, in scripts/root.mjs, and build.mjs re-exports it.
test("build.mjs re-exports the one ROOT root.mjs derives, and it is this checkout", async () => {
  assert.equal(ROOT, ROOT_FROM_ROOT);
  const manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as { name: string };
  assert.equal(manifest.name, "fishbone-progress", "ROOT is the checkout root, not scripts/");
});

test("invokedDirectly recognises the running file and no other (#306)", () => {
  // node --test runs each test file as argv[1], so this file is the entry point here.
  assert.equal(invokedDirectly(import.meta.url), true);
  assert.equal(invokedDirectly("file:///no/such/entry-point.mjs"), false);
});

test("the committed bundles carry only the zod they use", async () => {
  for (const path of BUNDLES) {
    const text = await readFile(join(ROOT, path), "utf8");
    assert.doesNotMatch(text, /node_modules\/zod\/v4\/locales\/(?!en\.js)/, `${path} bundles zod's locales`);
    assert.doesNotMatch(text, /node_modules\/zod\/v4\/classic\/from-json-schema\.js/, `${path} bundles zod's JSON Schema import`);
  }
});

test("the MCP SDK is confined to the lazy server bundle", async () => {
  for (const path of BUNDLES) {
    const text = await readFile(join(ROOT, path), "utf8");
    if (path === "dist/server/mcp.js") assert.match(text, /node_modules\/@modelcontextprotocol\//);
    else assert.doesNotMatch(text, /node_modules\/@modelcontextprotocol\//, path);
  }
});
