import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
// The bundle Orca runs (npm test builds it first): upstream imports without extensions, as Paseo bundles it.
import activate, { deactivate } from "../dist/worker.mjs";

test("the worker starts upstream's server and answers every upstream RPC", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-home-"));
  t.after(() => (process.env.HOME = previous));
  const handled: string[] = [];
  activate({
    panels: { handle: (name) => (handled.push(name), { dispose() {} }) },
    host: { call: async () => ({ workspaces: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  await deactivate();
  assert.deepEqual(handled.sort(), [
    "progress.attention",
    "progress.deliverable.open",
    "progress.deliverable.piece",
    "progress.deliverable.preview",
    "progress.folders.list",
    "progress.get",
    "progress.history.set",
    "progress.host.can-open",
    "progress.launcher.install",
    "progress.launcher.status",
    "progress.panel.opened",
    "progress.skill.install",
    "progress.skill.read",
    "progress.skill.status",
    "progress.tools.status",
    "progress.whats-new.dismiss",
    "progress.whats-new.get",
  ]);
});
