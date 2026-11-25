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
  }, "darwin");
  assert.equal(result, "Opened Progress.");
  assert.deepEqual(runs, [
    ["orca", ["plugin", "open", "local.progress", "--panel", "progress", "--json"]],
    ["/Applications/Orca.app/Contents/Resources/bin/orca", ["plugin", "open", "local.progress", "--panel", "progress", "--json"]],
  ]);
  assert.match(await openPanel("/x", async () => Promise.reject(new Error("no")), "linux"), /Open Progress from the sidebar/);
});
