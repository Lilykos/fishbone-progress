// The HOME helper (#304): every assignment restores, so no test can leak
// into the real ~/.local/state/fishbone-progress/ as the hand-rolled
// save/restore pairs twice did.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { swapHome, throwawayFileHome, throwawayHome, withHome } from "./home.ts";

test("throwawayHome points HOME at a folder and restores it after the test", async (t) => {
  const before = process.env.HOME;
  const home = await throwawayHome(t, "fishbone-progress-home-helper-");
  assert.equal(process.env.HOME, home);
  assert.ok(existsSync(home), "the folder exists");
  t.after(() => assert.equal(process.env.HOME, before, "the restore runs at test end"));
});

test("withHome runs its work under the throwaway HOME", async (t) => {
  const seen = await withHome(t, (home) => {
    assert.equal(process.env.HOME, home);
    return home;
  }, "fishbone-progress-home-helper-");
  assert.ok(seen.length > 0);
});

test("throwawayFileHome points HOME at a folder for the file", async () => {
  const before = process.env.HOME;
  const home = await throwawayFileHome("fishbone-progress-home-helper-");
  assert.equal(process.env.HOME, home);
  process.env.HOME = before;
});

test("swapHome restores the previous HOME when its restore runs", () => {
  const before = process.env.HOME;
  const restore = swapHome("/tmp/some-home");
  assert.equal(process.env.HOME, "/tmp/some-home");
  restore();
  assert.equal(process.env.HOME, before);
});
