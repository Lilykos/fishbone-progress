// #1: with skillshare on this computer, the skill goes into skillshare's source
// and `skillshare sync` links it into every agent it manages.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skillSource } from "./skill.ts";
import { installWithSkillshare, refreshSkillshare, skillshareStatus, type SkillshareRun } from "./skillshare.ts";

// A stand-in for the skillshare CLI with a real source folder: install copies,
// --update replaces, list reports each skill's recorded source.
async function fakeSkillshare(t: TestContext, { failSync = false, missing = false } = {}) {
  const home = await mkdtemp(join(tmpdir(), "progress-skillshare-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const source = join(home, "skillshare", "skills");
  await mkdir(source, { recursive: true });
  const entries = new Map<string, string>();
  const calls: string[][] = [];
  const run: SkillshareRun = async (args) => {
    calls.push(args);
    if (missing) return { code: -1, stdout: "", stderr: "spawn skillshare ENOENT" };
    const [command, ...rest] = args;
    if (command === "status") return { code: 0, stdout: JSON.stringify({ source: { path: source } }), stderr: "" };
    if (command === "list") return { code: 0, stdout: JSON.stringify([...entries].map(([name, from]) => ({ name, source: from }))), stderr: "" };
    if (command === "install") {
      const from = rest[0];
      const name = rest[rest.indexOf("--name") + 1];
      if (entries.has(name) && !rest.includes("--update")) return { code: 0, stdout: JSON.stringify({ skills: [] }), stderr: "" };
      await rm(join(source, name), { recursive: true, force: true });
      await cp(from, join(source, name), { recursive: true });
      entries.set(name, from);
      return { code: 0, stdout: JSON.stringify({ skills: [name] }), stderr: "" };
    }
    if (command === "sync") return failSync ? { code: 1, stdout: "", stderr: "claude: permission denied" } : { code: 0, stdout: "{}", stderr: "" };
    return { code: 1, stdout: "", stderr: `unknown ${command}` };
  };
  const plugin = join(home, "plugins", "local.progress", "current");
  await mkdir(skillSource(plugin), { recursive: true });
  await writeFile(join(skillSource(plugin), "SKILL.md"), "---\nname: orca-progress\n---\nv1\n");
  return { home, source, entries, calls, run, plugin };
}

test("without skillshare, its status is null and the agent-folder install stays as it was", async (t) => {
  const s = await fakeSkillshare(t, { missing: true });
  assert.equal(await skillshareStatus(s.plugin, s.run), null);
});

test("Install puts the skill in skillshare's source and syncs it to every agent", async (t) => {
  const s = await fakeSkillshare(t);
  const path = join(s.source, "orca-progress");
  assert.deepEqual(await skillshareStatus(s.plugin, s.run), { state: "missing", targets: [{ path, state: "missing" }], manager: "skillshare" });
  assert.deepEqual(await installWithSkillshare(s.plugin, s.run), { state: "current", targets: [{ path, state: "current" }], manager: "skillshare" });
  assert.equal(s.entries.get("orca-progress"), skillSource(s.plugin), "installed from Orca's current copy, so updates can follow it");
  assert.ok(s.calls.some(([command]) => command === "sync"), "and synced");
  assert.ok(!s.calls.some((args) => args.includes("--force")), "never overrides skillshare's audit");
});

test("a plugin update makes the skill outdated, and the next start refreshes and syncs it", async (t) => {
  const s = await fakeSkillshare(t);
  await installWithSkillshare(s.plugin, s.run);
  await writeFile(join(skillSource(s.plugin), "SKILL.md"), "---\nname: orca-progress\n---\nv2\n");
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "outdated");
  assert.equal(await refreshSkillshare(s.plugin, s.run), true);
  assert.match(await readFile(join(s.source, "orca-progress", "SKILL.md"), "utf8"), /v2/);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "current");
  assert.equal(await refreshSkillshare(s.plugin, s.run), false, "nothing to do when current");
});

test("a skill already in skillshare's source from another copy of this plugin is taken over", async (t) => {
  const s = await fakeSkillshare(t);
  const checkout = join(s.home, "checkout");
  await mkdir(skillSource(checkout), { recursive: true });
  await writeFile(join(checkout, "orca-plugin.json"), JSON.stringify({ id: "progress" }));
  await writeFile(join(skillSource(checkout), "SKILL.md"), "old\n");
  await installWithSkillshare(checkout, s.run);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "outdated");
  assert.equal((await installWithSkillshare(s.plugin, s.run)).state, "current");
  assert.equal(s.entries.get("orca-progress"), skillSource(s.plugin));
});

test("someone else's orca-progress skill in skillshare is left alone", async (t) => {
  const s = await fakeSkillshare(t);
  const theirs = join(s.home, "theirs", "orca-progress");
  await mkdir(theirs, { recursive: true });
  await writeFile(join(theirs, "SKILL.md"), "theirs\n");
  await cp(theirs, join(s.source, "orca-progress"), { recursive: true });
  s.entries.set("orca-progress", theirs);
  assert.equal((await skillshareStatus(s.plugin, s.run))?.state, "foreign");
  await assert.rejects(installWithSkillshare(s.plugin, s.run), /already has an orca-progress skill/);
  assert.equal(await refreshSkillshare(s.plugin, s.run), false);
  assert.equal(await readFile(join(s.source, "orca-progress", "SKILL.md"), "utf8"), "theirs\n");
});

test("a failing sync shows skillshare's own error", async (t) => {
  const s = await fakeSkillshare(t, { failSync: true });
  await assert.rejects(installWithSkillshare(s.plugin, s.run), /skillshare sync failed: claude: permission denied/);
});
