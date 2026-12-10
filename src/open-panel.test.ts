import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openPanel, pluginKey } from "./open-panel.ts";

test("the plugin key comes from Orca's install folder, else it's a development folder", () => {
  assert.equal(pluginKey(`/Users/j/Library/Application Support/orca/plugins/lilykos.fishbone-progress/${"a".repeat(64)}`), "lilykos.fishbone-progress");
  assert.equal(pluginKey("/Users/j/code/fishbone-progress"), "local.fishbone-progress");
});

test("Progress: Open panel asks Orca's CLI to show the panel, trying PATH and then the app's own copy", async () => {
  const runs: [string, string[]][] = [];
  const result = await openPanel("/x/fishbone-progress", async (command, args) => {
    runs.push([command, args]);
    if (command === "orca") throw new Error("ENOENT");
    return '{"ok":true}';
  }, "darwin", {});
  assert.equal(result, "Opened fishbone Progress.");
  assert.deepEqual(runs, [
    ["orca", ["plugin", "open", "local.fishbone-progress", "--panel", "fishbone-progress", "--json"]],
    ["/Applications/Orca.app/Contents/Resources/bin/orca", ["plugin", "open", "local.fishbone-progress", "--panel", "fishbone-progress", "--json"]],
  ]);
  assert.match(await openPanel("/x", async () => Promise.reject(new Error("no")), "darwin", {}), /Open fishbone Progress from the sidebar/);
});

// #297: with no runner injected, the real subprocess runner asks the CLI:
// a copy that answers opens the panel, and copies that fail fall through to
// the sidebar message, exactly as the injected-runner tests above pin.
test("with no runner injected, Orca's real CLI is asked", async (t) => {
  if (process.platform === "win32") {
    t.skip("needs a POSIX shell script as a stand-in CLI");
    return;
  }
  const folder = await mkdtemp(join(tmpdir(), "fishbone-progress-open-panel-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const cli = join(folder, "orca-stand-in");
  await writeFile(cli, "#!/bin/sh\nexit 0\n");
  await chmod(cli, 0o755);
  // PATH is emptied for the run, and the platform is shaped so every
  // candidate after the stand-in names a file that isn't there: the only
  // "orca" this test can ask is the stand-in, never a real CLI a developer
  // machine happens to have.
  const path = process.env.PATH;
  process.env.PATH = folder;
  try {
    const env = { ORCA_CLI_COMMAND: cli, LOCALAPPDATA: folder };
    assert.equal(await openPanel("/x", undefined, "win32", env), "Opened fishbone Progress.");
    await writeFile(cli, "#!/bin/sh\nexit 1\n");
    assert.match(await openPanel("/x", undefined, "win32", env), /Open fishbone Progress from the sidebar/);
  } finally {
    process.env.PATH = path;
  }
});

// Windows tries PATH, then the per-user install; macOS tries PATH, then the app's copy.
test("Progress: Open panel knows where Orca's CLI is on macOS and Windows, and Orca's own pointer goes first", async () => {
  const tried = async (platform: NodeJS.Platform, env: Record<string, string | undefined> = {}) => {
    const commands: string[] = [];
    await openPanel("/x", async (command) => (commands.push(command), Promise.reject(new Error("no"))), platform, env);
    return commands;
  };
  assert.deepEqual(await tried("darwin"), ["orca", "/Applications/Orca.app/Contents/Resources/bin/orca"]);
  assert.deepEqual(await tried("win32", { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }), ["orca", "C:\\Users\\me\\AppData\\Local\\Programs\\Orca\\resources\\bin\\orca.cmd"]);
  assert.deepEqual(await tried("darwin", { ORCA_CLI_COMMAND: "/usr/bin/orca-ide" }), ["/usr/bin/orca-ide", "orca", "/Applications/Orca.app/Contents/Resources/bin/orca"], "Orca's own pointer first");
});
