import assert from "node:assert/strict";
import test from "node:test";
import { openPanel, pluginKey } from "./open-panel.ts";

test("the plugin key comes from Orca's install folder, else it's a development folder", () => {
  assert.equal(pluginKey(`/Users/j/Library/Application Support/orca/plugins/lilykos.fishbone-progress/${"a".repeat(64)}`), "lilykos.fishbone-progress");
  assert.equal(pluginKey("/Users/j/Library/Application Support/orca/plugins/lilykos.fishbone-progress/current"), "lilykos.fishbone-progress");
  assert.equal(pluginKey("/Users/j/code/fishbone-progress"), "local.fishbone-progress");
});

test("Progress: Open panel asks Orca's CLI to show the panel, trying PATH and then the app's own copy", async () => {
  const runs: [string, string[]][] = [];
  const result = await openPanel("/x/fishbone-progress", async (command, args) => {
    runs.push([command, args]);
    if (command === "orca") throw new Error("ENOENT");
    return '{"ok":true}';
  }, "darwin", {});
  assert.equal(result, "Opened Fishbone Progress.");
  assert.deepEqual(runs, [
    ["orca", ["plugin", "open", "local.fishbone-progress", "--panel", "fishbone-progress", "--json"]],
    ["/Applications/Orca.app/Contents/Resources/bin/orca", ["plugin", "open", "local.fishbone-progress", "--panel", "fishbone-progress", "--json"]],
  ]);
  assert.match(await openPanel("/x", async () => Promise.reject(new Error("no")), "darwin", {}), /Open Fishbone Progress from the sidebar/);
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
