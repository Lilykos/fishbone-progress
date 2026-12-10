// #1: with skillshare on this computer, the skill goes into skillshare's source
// and `skillshare sync` links it into every agent it manages.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HASH, installCopy, removeCopy, setCurrent } from "../test-support/orca-install.ts";
import { skillSource } from "./skill.ts";
import { installWithSkillshare, refreshSkillshare, skillshareStatus, type SkillshareRun } from "./skillshare.ts";

// A stand-in for the skillshare CLI with a real source folder: install copies,
// --update replaces, list reports each skill's recorded source.
async function fakeSkillshare(t: TestContext, { failSync = false, missing = false } = {}) {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-skillshare-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const source = join(home, "skillshare", "skills");
  await mkdir(source, { recursive: true });
  const entries = new Map<string, string>();
  const calls: string[][] = [];
  let diff: { code: number; stdout: string; stderr: string } = { code: 0, stdout: JSON.stringify({ targets: [] }), stderr: "" };
  let syncFails = failSync;
  let syncRepairsTargets = false;
  const run: SkillshareRun = async (args) => {
    calls.push(args);
    if (missing) return { code: -1, stdout: "", stderr: "spawn skillshare ENOENT" };
    const [command, ...rest] = args;
    if (command === "status") return { code: 0, stdout: JSON.stringify({ source: { path: source } }), stderr: "" };
    if (command === "list") return { code: 0, stdout: JSON.stringify([...entries].map(([name, from]) => ({ name, source: from }))), stderr: "" };
    if (command === "diff") return diff;
    if (command === "install") {
      const from = rest[0]!;
      const name = rest[rest.indexOf("--name") + 1]!;
      if (entries.has(name) && !rest.includes("--update")) return { code: 0, stdout: JSON.stringify({ skills: [] }), stderr: "" };
      await rm(join(source, name), { recursive: true, force: true });
      await cp(from, join(source, name), { recursive: true });
      entries.set(name, from);
      return { code: 0, stdout: JSON.stringify({ skills: [name] }), stderr: "" };
    }
    if (command === "uninstall") {
      // skillshare moves an uninstalled skill to its trash; the fake just drops it.
      entries.delete(rest[0]!);
      await rm(join(source, rest[0]!), { recursive: true, force: true });
      return { code: 0, stdout: "{}", stderr: "" };
    }
    if (command === "sync") {
      if (syncFails) return { code: 1, stdout: "", stderr: "claude: permission denied" };
      if (syncRepairsTargets) diff = { code: 0, stdout: JSON.stringify({ targets: [] }), stderr: "" };
      return { code: 0, stdout: "{}", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: `unknown ${command}` };
  };
  // Orca's installed copy (#282): a version folder named by its hash, beside a `current` file.
  const plugin = await installCopy(home, HASH.a);
  await setCurrent(home, HASH.a);
  await writeFile(join(skillSource(plugin), "SKILL.md"), "---\nname: fishbone-progress\n---\nv1\n");
  return { home, source, entries, calls, run, plugin, setDiff: (value: { code: number; stdout: string; stderr: string }) => { diff = value; }, setSyncFails: (value: boolean) => { syncFails = value; }, setSyncRepairsTargets: (value: boolean) => { syncRepairsTargets = value; } };
}

test("without skillshare, its status is null and the agent-folder install stays as it was", async (t) => {
  const s = await fakeSkillshare(t, { missing: true });
  assert.equal(await skillshareStatus(s.plugin, s.run), null);
});

test("Install puts the skill in skillshare's source and syncs it to every agent", async (t) => {
  const s = await fakeSkillshare(t);
  const path = join(s.source, "fishbone-progress");
  assert.deepEqual(await skillshareStatus(s.plugin, s.run), { state: "missing", targets: [{ path, state: "missing" }], manager: "skillshare" });
  assert.deepEqual(await installWithSkillshare(s.plugin, s.run), { state: "current", targets: [{ path, state: "current" }], manager: "skillshare" });
  assert.equal(s.entries.get("fishbone-progress"), skillSource(s.plugin), "installed from Orca's current copy, so updates can follow it");
  assert.ok(s.calls.some(([command]) => command === "sync"), "and synced");
  assert.ok(!s.calls.some((args) => args.includes("--force")), "never overrides skillshare's audit");
});

test("a plugin update makes the skill outdated, and the next start refreshes and syncs it", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  // The update (#282): a new version folder, `current` rewritten, the old folder deleted.
  const next = await installCopy(s.home, HASH.b);
  await setCurrent(s.home, HASH.b);
  await writeFile(join(skillSource(next), "SKILL.md"), "---\nname: fishbone-progress\n---\nv2\n");
  await removeCopy(s.home, HASH.a);
  assert.equal((await skillshareStatus(next, s.run))?.state, "outdated", "skillshare's source names the deleted copy");
  assert.equal(await refreshSkillshare(next, s.run), true);
  assert.match(await readFile(join(s.source, "fishbone-progress", "SKILL.md"), "utf8"), /v2/);
  assert.equal(s.entries.get("fishbone-progress"), skillSource(next), "now installed from the new copy");
  assert.equal((await skillshareStatus(next, s.run))?.state, "current");
  assert.equal(await refreshSkillshare(next, s.run), false, "nothing to do when current");
});

test("a skill already in skillshare's source from another copy of this plugin is taken over", async (t) => {
  const s = await fakeSkillshare(t);
  const checkout = join(s.home, "checkout");
  await mkdir(skillSource(checkout), { recursive: true });
  await writeFile(join(checkout, "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  await writeFile(join(skillSource(checkout), "SKILL.md"), "old\n");
  await installWithSkillshare(checkout, s.run);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "outdated");
  assert.equal((await installWithSkillshare(s.plugin, s.run)).state, "current");
  assert.equal(s.entries.get("fishbone-progress"), skillSource(s.plugin));
});

test("someone else's fishbone-progress skill in skillshare is left alone", async (t) => {
  const s = await fakeSkillshare(t);
  const theirs = join(s.home, "theirs", "fishbone-progress");
  await mkdir(theirs, { recursive: true });
  await writeFile(join(theirs, "SKILL.md"), "theirs\n");
  await cp(theirs, join(s.source, "fishbone-progress"), { recursive: true });
  s.entries.set("fishbone-progress", theirs);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "foreign");
  await assert.rejects(installWithSkillshare(s.plugin, s.run), /already has a fishbone-progress skill/);
  assert.equal(await refreshSkillshare(s.plugin, s.run), false);
  assert.equal(await readFile(join(s.source, "fishbone-progress", "SKILL.md"), "utf8"), "theirs\n");
});

test("a failing sync shows skillshare's own error", async (t) => {
  const s = await fakeSkillshare(t, { failSync: true });
  await assert.rejects(installWithSkillshare(s.plugin, s.run), /skillshare sync failed: claude: permission denied/);
});

test("a failed sync stays outdated and retry syncs the already-installed source", async (t) => {
  const s = await fakeSkillshare(t, { failSync: true });
  const target = join(s.home, ".claude", "skills");
  s.setDiff({ code: 0, stdout: JSON.stringify({ targets: [{ path: target, items: [{ name: "fishbone-progress", kind: "skill", action: "add", is_sync: true }] }] }), stderr: "" });
  await assert.rejects(installWithSkillshare(s.plugin, s.run), /skillshare sync failed/);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "outdated", "the source is installed but still needs target sync");
  const installsBeforeRetry = s.calls.filter(([command]) => command === "install").length;
  const syncBeforeRetry = s.calls.filter(([command]) => command === "sync").length;
  // Let the retry succeed and let the fixture report that the target is repaired.
  s.setSyncFails(false);
  s.setSyncRepairsTargets(true);
  const status = await installWithSkillshare(s.plugin, s.run);
  assert.equal(status.state, "current");
  assert.equal(s.calls.filter(([command]) => command === "install").length, installsBeforeRetry, "retry does not reinstall current source content");
  assert.equal(s.calls.filter(([command]) => command === "sync").length, syncBeforeRetry + 1);
});

test("only actionable fishbone-progress sync drift in configured targets affects health", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  s.setDiff({ code: 0, stdout: JSON.stringify({ targets: [
    { path: "/agents/one", items: [{ name: "other-skill", kind: "skill", action: "add", is_sync: true }] },
    { path: "/agents/two", items: [{ name: "fishbone-progress", kind: "skill", action: "", is_sync: true }] },
    { path: "/agents/three", items: [{ name: "fishbone-progress", kind: "skill", action: "add", is_sync: false }] },
    { path: "/agents/four", items: [{ name: "fishbone-progress", kind: "skill", action: "update", is_sync: true }] },
  ] }), stderr: "" });
  const status = await skillshareStatus(s.plugin, s.run);
  assert.equal(status?.state, "outdated", "one affected target makes the global skill need repair");
  assert.deepEqual(status?.targets.map(({ path, state }) => ({ path, state })), [
    { path: join(s.source, "fishbone-progress"), state: "current" },
    { path: "/agents/four", state: "outdated" },
  ]);
});

test("unrelated drift and local-only fishbone-progress differences remain current", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  s.setDiff({ code: 0, stdout: JSON.stringify({ targets: [{ path: "/agents/one", items: [
    { name: "other-skill", kind: "skill", action: "add", is_sync: true },
    { name: "fishbone-progress", kind: "skill", action: "add", is_sync: false },
    { name: "fishbone-progress", kind: "hook", action: "add", is_sync: true },
  ] }] }), stderr: "" });
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "current");
  assert.equal(await refreshSkillshare(s.plugin, s.run), false);
});

test("an explicit repair syncs an installed current source without reinstalling", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  s.setDiff({ code: 0, stdout: JSON.stringify({ targets: [{ path: "/agents/one", items: [{ name: "fishbone-progress", kind: "skill", action: "add", is_sync: true }] }] }), stderr: "" });
  const installs = s.calls.filter(([command]) => command === "install").length;
  assert.equal(await refreshSkillshare(s.plugin, s.run), true);
  assert.equal(s.calls.filter(([command]) => command === "install").length, installs);
  assert.ok(s.calls.some(([command]) => command === "sync"));
});

test("an unavailable or malformed diff keeps an installed skill repairable", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  for (const diff of [
    { code: 1, stdout: "", stderr: "diff unavailable" },
    { code: 0, stdout: "not json", stderr: "" },
    { code: 0, stdout: JSON.stringify({ targets: [{ items: "malformed" }] }), stderr: "" },
    { code: 0, stdout: JSON.stringify({ targets: [{ path: "/agent", items: [{ kind: "skill", action: "add", is_sync: true }] }] }), stderr: "" },
    { code: 0, stdout: JSON.stringify({ targets: [{ path: "/agent", items: [{ name: 42, kind: "skill", action: "add", is_sync: true }] }] }), stderr: "" },
    { code: 0, stdout: JSON.stringify({ targets: [{ path: "/agent", items: [{ name: "", kind: "skill", action: "add", is_sync: true }] }] }), stderr: "" },
  ]) {
    s.setDiff(diff);
    assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "outdated");
    assert.equal(await refreshSkillshare(s.plugin, s.run), true);
  }
});
