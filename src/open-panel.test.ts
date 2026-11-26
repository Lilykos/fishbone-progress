import assert from "node:assert/strict";
import test from "node:test";
import { openPanel, pluginKey } from "./open-panel.ts";

test("the plugin key comes from Orca's install folder, else it's a development folder", () => {
  assert.equal(pluginKey(`/Users/j/Library/Application Support/orca/plugins/lilykos.progress/${"a".repeat(64)}`), "lilykos.progress");
  assert.equal(pluginKey("/Users/j/Library/Application Support/orca/plugins/lilykos.progress/current"), "lilykos.progress");
  assert.equal(pluginKey("/Users/j/code/orca-progress"), "local.progress");
});

test("Open Progress asks Orca's CLI to show the panel, trying PATH and then the app's own copy", async () => {
  const runs: [string, string[]][] = [];
  const result = await openPanel("/x/orca-progress", async (command, args) => {
    runs.push([command, args]);
    if (command === "orca") throw new Error("ENOENT");
    return '{"ok":true}';
  }, "darwin", {});
  assert.equal(result, "Opened Progress.");
  assert.deepEqual(runs, [
    ["orca", ["plugin", "open", "local.progress", "--panel", "progress", "--json"]],
    ["/Applications/Orca.app/Contents/Resources/bin/orca", ["plugin", "open", "local.progress", "--panel", "progress", "--json"]],
  ]);
  assert.match(await openPanel("/x", async () => Promise.reject(new Error("no")), "linux", {}), /Open Progress from the sidebar/);
});

// #18: on Linux a bare `orca` is usually the GNOME screen reader; Orca's CLI is
// `orca-ide` there. Windows tries PATH, then the per-user install.
test("Open Progress never runs a bare orca on Linux, and knows Windows' install folder", async () => {
  const tried = async (platform: NodeJS.Platform, env: Record<string, string | undefined> = {}) => {
    const commands: string[] = [];
    await openPanel("/x", async (command) => (commands.push(command), Promise.reject(new Error("no"))), platform, env);
    return commands;
  };
  assert.deepEqual(await tried("linux"), ["orca-ide"]);
  assert.deepEqual(await tried("win32", { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }), ["orca", "C:\\Users\\me\\AppData\\Local\\Programs\\Orca\\resources\\bin\\orca.cmd"]);
  assert.deepEqual(await tried("linux", { ORCA_CLI_COMMAND: "/usr/bin/orca-ide" }), ["/usr/bin/orca-ide", "orca-ide"], "Orca's own pointer first");
});
