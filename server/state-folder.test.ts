// #252: the state folder moves from ~/.local/state/orca-progress to
// ~/.local/state/tidemark, once, without losing a run. Every test builds its
// own HOME; nothing here may reach the real folder.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, lstatSync, readlinkSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { migrateStateFolder, migrateStateOnStart, resolveStateRoot, stateFolders } from "./state-folder.ts";
import { renameSync } from "node:fs";
import { stateRoot } from "./store.ts";

async function home(t: TestContext): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "tidemark-migration-home-")));
  t.after(async () => {
    await chmod(join(directory, ".local", "state"), 0o755).catch(() => {});
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

// An old folder with a run in it, as 1.0.0 left it.
async function oldRun(where: string) {
  const { legacy } = stateFolders(where);
  await mkdir(join(legacy, "app-1234abcd", "attachments"), { recursive: true });
  await writeFile(join(legacy, "app-1234abcd", "progress.jsonl"), '{"type":"run.started"}\n');
  await writeFile(join(legacy, "app-1234abcd", "attachments", "report.md"), "# Report\n");
  await writeFile(join(legacy, "settings.json"), '{"questionMode":"stop"}\n');
}

test("a fresh install has nothing to move and uses the new folder", async (t) => {
  const where = await home(t);
  assert.deepEqual(migrateStateFolder(where), { state: "fresh" });
  const { current, legacy } = stateFolders(where);
  assert.equal(resolveStateRoot(where), current);
  assert.equal(stateRoot(where), current);
  assert.equal(existsSync(legacy), false, "no link is made where there was nothing");
});

test("an old folder alone is moved whole, and a link is left at the old path", async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { current, legacy } = stateFolders(where);
  assert.equal(resolveStateRoot(where), legacy, "until it moves, the old folder is the one in use");
  assert.equal(migrateStateFolder(where).state, "moved");
  assert.equal(await readFile(join(current, "app-1234abcd", "progress.jsonl"), "utf8"), '{"type":"run.started"}\n');
  assert.equal(await readFile(join(current, "app-1234abcd", "attachments", "report.md"), "utf8"), "# Report\n");
  assert.equal(await readFile(join(current, "settings.json"), "utf8"), '{"questionMode":"stop"}\n');
  assert.ok(lstatSync(legacy).isSymbolicLink());
  assert.equal(await realpath(legacy), current);
  // Something still writing at the old path writes into the new folder.
  await appendFile(join(legacy, "app-1234abcd", "progress.jsonl"), '{"type":"ticket.added"}\n');
  assert.match(await readFile(join(current, "app-1234abcd", "progress.jsonl"), "utf8"), /ticket\.added/);
  assert.equal(stateRoot(where), current);
});

test("the move is idempotent: a second run finds it done", async (t) => {
  const where = await home(t);
  await oldRun(where);
  migrateStateFolder(where);
  assert.equal(migrateStateFolder(where).state, "done");
  assert.equal(migrateStateFolder(where).state, "done");
  const { current } = stateFolders(where);
  assert.deepEqual((await readdir(current)).sort(), [".moved-from-orca-progress", "app-1234abcd", "settings.json"]);
});

test("a symlink already at the old path is left alone", async (t) => {
  const where = await home(t);
  const { current, legacy } = stateFolders(where);
  await mkdir(current, { recursive: true });
  await symlink("tidemark", legacy);
  assert.equal(migrateStateFolder(where).state, "done");
  assert.equal(readlinkSync(legacy), "tidemark");
});

test("when both folders exist, both are kept, the new one is used and the old one says so", async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { current, legacy } = stateFolders(where);
  await mkdir(join(current, "new-5678efgh"), { recursive: true });
  const result = migrateStateFolder(where);
  assert.equal(result.state, "both");
  assert.match(result.message ?? "", /Both .* exist/);
  assert.equal(stateRoot(where), current);
  assert.ok(existsSync(join(legacy, "app-1234abcd", "progress.jsonl")), "the old runs stay where they were");
  assert.ok(existsSync(join(current, "new-5678efgh")));
  assert.match(await readFile(join(legacy, "TIDEMARK-README.txt"), "utf8"), /Tidemark uses/);
  assert.equal(migrateStateFolder(where).state, "both", "and says so again, without rewriting the note");
});

test("a folder it cannot move stays in use, untouched", { skip: process.getuid?.() === 0 ? "root can write anywhere" : false }, async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { base, current, legacy } = stateFolders(where);
  await chmod(base, 0o555);
  const result = migrateStateFolder(where);
  assert.equal(result.state, "failed");
  assert.match(result.message ?? "", /keeps using/);
  assert.equal(existsSync(current), false);
  assert.equal(stateRoot(where), legacy, "the runs stay visible from the old folder");
  assert.equal(await readFile(join(legacy, "app-1234abcd", "progress.jsonl"), "utf8"), '{"type":"run.started"}\n');
  await chmod(base, 0o755);
  assert.equal(migrateStateFolder(where).state, "moved", "and it moves once it can");
});

test("a process that stopped between the move and the link is finished by the next one", async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { current, legacy } = stateFolders(where);
  await writeFile(join(legacy, ".moved-from-orca-progress"), "");
  const { rename } = await import("node:fs/promises");
  await rename(legacy, current);
  assert.equal(migrateStateFolder(where).state, "moved");
  assert.ok(lstatSync(legacy).isSymbolicLink());
});

test("an empty old folder made again after the move is replaced by the link", async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { legacy } = stateFolders(where);
  migrateStateFolder(where);
  await rm(legacy);
  await mkdir(legacy);
  assert.equal(migrateStateFolder(where).state, "moved", "the empty folder is replaced, not reported as a second folder");
  assert.equal(migrateStateFolder(where).state, "done");
  assert.ok(lstatSync(legacy).isSymbolicLink(), "no empty stray folder is left beside the new one");
});

test("many processes moving at once still leave one folder, every file and the link", async (t) => {
  const where = await home(t);
  await oldRun(where);
  for (let index = 0; index < 50; index++) await writeFile(join(stateFolders(where).legacy, `wt-${index}`), String(index));
  const cli = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where };
  delete env.NODE_TEST_CONTEXT;
  const runs = Array.from({ length: 6 }, () => promisify(execFile)(process.execPath, [cli, "--help"], { env, cwd: where }));
  await Promise.all(runs);
  const { current, legacy } = stateFolders(where);
  assert.ok(lstatSync(legacy).isSymbolicLink());
  const names = await readdir(current);
  for (let index = 0; index < 50; index++) assert.ok(names.includes(`wt-${index}`), `wt-${index} survived`);
  assert.ok(names.includes("app-1234abcd"));
});

test("under node:test the entry points never move the real folder", () => {
  assert.equal(migrateStateOnStart(undefined, { NODE_TEST_CONTEXT: "child-v8" }), null);
});

test("agents recording while the folder moves lose nothing: every ticket lands in the moved run", async (t) => {
  const where = await home(t);
  const worktree = await realpath(await mkdtemp(join(tmpdir(), "tidemark-migration-worktree-")));
  t.after(() => rm(worktree, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where };
  delete env.NODE_TEST_CONTEXT;
  delete env.TIDEMARK_DASHBOARD;
  delete env.ORCA_PROGRESS_DASHBOARD;
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], { env, cwd: worktree });
  await run("start", "Before the rename");
  // As 1.0.0 left it: the run in the old folder, nothing in the new one.
  const { current, legacy } = stateFolders(where);
  const { rename } = await import("node:fs/promises");
  await rename(current, legacy);
  await Promise.all(Array.from({ length: 6 }, (_, index) => run("ticket", "add", `Step ${index + 1}`, "--points", "1")));
  const shown = (await run("show")).stdout;
  assert.match(shown, /Before the rename/);
  for (let index = 1; index <= 6; index++) assert.match(shown, new RegExp(`Step ${index}\\b`));
  assert.ok(lstatSync(legacy).isSymbolicLink());
});

// Review of #263: a user who keeps the state elsewhere links the old path to it.
async function elsewhereLink(where: string, t: TestContext) {
  const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "tidemark-elsewhere-")));
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  await mkdir(join(elsewhere, "app-9"));
  await writeFile(join(elsewhere, "app-9", "progress.jsonl"), '{"type":"run.started"}\n');
  const { base, legacy } = stateFolders(where);
  await mkdir(base, { recursive: true });
  await symlink(elsewhere, legacy);
  return elsewhere;
}

test("a link the user put at the old path to a folder elsewhere stays in use and is never moved", async (t) => {
  const where = await home(t);
  const elsewhere = await elsewhereLink(where, t);
  const { current, legacy } = stateFolders(where);
  assert.equal(resolveStateRoot(where), legacy, "the runs behind the link stay visible");
  assert.equal(migrateStateFolder(where).state, "done");
  assert.equal(existsSync(current), false, "no new, empty folder takes over");
  assert.equal(readlinkSync(legacy), elsewhere, "the link is left as the user made it");
  assert.ok(existsSync(join(stateRoot(where), "app-9", "progress.jsonl")));
});

test("a link to a link to a folder elsewhere is followed the same way", async (t) => {
  const where = await home(t);
  const elsewhere = await elsewhereLink(where, t);
  const { base, legacy } = stateFolders(where);
  await rm(legacy);
  await symlink(elsewhere, join(base, "hop"));
  await symlink(join(base, "hop"), legacy);
  assert.equal(resolveStateRoot(where), legacy);
  assert.equal(migrateStateFolder(where).state, "done");
  assert.equal(existsSync(stateFolders(where).current), false);
});

test("a dangling link at the old path is not used, and nothing is moved", async (t) => {
  const where = await home(t);
  const { base, current, legacy } = stateFolders(where);
  await mkdir(base, { recursive: true });
  await symlink(join(where, "gone"), legacy);
  assert.equal(resolveStateRoot(where), current);
  assert.equal(migrateStateFolder(where).state, "done");
  assert.equal(readlinkSync(legacy), join(where, "gone"));
});

test("the move's own link still resolves to the new folder", async (t) => {
  const where = await home(t);
  await oldRun(where);
  migrateStateFolder(where);
  const { current, legacy } = stateFolders(where);
  assert.equal(readlinkSync(legacy), "tidemark");
  assert.equal(resolveStateRoot(where), current);
  assert.equal(migrateStateFolder(where).state, "done");
});

test("a user's link elsewhere beside a new folder is reported as both, and nothing is written behind it", async (t) => {
  const where = await home(t);
  const elsewhere = await elsewhereLink(where, t);
  await mkdir(stateFolders(where).current, { recursive: true });
  assert.equal(migrateStateFolder(where).state, "both");
  assert.equal(existsSync(join(elsewhere, "TIDEMARK-README.txt")), false);
});

test("losing the race to another process's rename still leaves the link (the retry)", async (t) => {
  const where = await home(t);
  await oldRun(where);
  const { current, legacy } = stateFolders(where);
  let raced = false;
  // Another process renames first and has not linked yet; this one's rename then fails.
  const result = migrateStateFolder(where, {
    rename: (from, to) => {
      if (!raced) {
        raced = true;
        renameSync(from, to);
        throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
      }
      renameSync(from, to);
    },
  });
  assert.equal(result.state, "moved");
  assert.ok(lstatSync(legacy).isSymbolicLink(), "the loser finishes the link the winner hadn't made yet");
  assert.ok(existsSync(join(current, "app-1234abcd", "progress.jsonl")));
});

test("the command says once on stderr when both folders exist, and stdout is unchanged", async (t) => {
  const where = await home(t);
  await oldRun(where);
  await mkdir(stateFolders(where).current, { recursive: true });
  const cli = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: where };
  delete env.NODE_TEST_CONTEXT;
  const ran = await promisify(execFile)(process.execPath, [cli, "--help"], { env, cwd: where });
  const lines = ran.stderr.split("\n").filter((line) => line.includes("Both "));
  assert.equal(lines.length, 1, ran.stderr);
  assert.match(lines[0], /^fishbone-progress: Both .* Tidemark uses /);
  assert.doesNotMatch(ran.stdout, /Both /);
  assert.match(ran.stdout, /^Usage: fishbone-progress/);
});
