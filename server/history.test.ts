// Save health for the repo's chosen run-history folder: whether the last
// attempt actually wrote the run's file, why not when it didn't, and that a
// retry after the repo is fixed saves it (#58).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { runCli } from "./cli.ts";
import { handleGetDashboard, handleListFolders, handleSetHistoryFolder } from "./dashboard.ts";
import { findStore, historyFolder, lastSaveStatus } from "./store.ts";

// Real repos in these tests; the user's own git config stays out of them.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
// Working files live under the home folder, so each test run gets its own.
const HOME = await realpath(await mkdtemp(join(tmpdir(), "progress-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));
const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })).stdout;

const context = { paseo: {} as PluginHandlerContext["paseo"] };
// The folder the panel suggests.
const SUGGESTED = "progress-history";
const START_TS = "2026-09-01T10:00:00.000Z";
const SAVED_NAME = "20260901-100000-first-run.jsonl";

// A fresh repo whose run is recorded through the real command, as an agent
// would, with a folder picked in the panel.
async function newRepo(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "progress-history-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await git(directory, "init", "-q");
  return {
    directory,
    async start(title = "First run") {
      assert.equal(await runCli(["start", title], { cwd: directory, now: () => new Date(START_TS), out: () => {} }), 0);
    },
    async activity(text = "Did a thing") {
      assert.equal(await runCli(["activity", "add", text], { cwd: directory, now: () => new Date(START_TS), out: () => {} }), 0);
    },
    async set(folder: string | null) {
      return handleSetHistoryFolder({ workspaceId: "ws-1", workspaceDirectory: directory, folder }, context);
    },
    async dashboard() {
      const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: directory }, context);
      assert.ok("dashboard" in result);
      return result;
    },
    // What `git status` lists, one path per line.
    async visible() {
      return (await git(directory, "status", "--porcelain", "-uall"))
        .split("\n")
        .filter(Boolean)
        .map((line) => line.slice(3));
    },
  };
}

test("the last save says whether the run's file was written, and the dashboard shows it", async (t) => {
  const repo = await newRepo(t);
  assert.equal(await lastSaveStatus(repo.directory), null, "nothing is saved before the user picks a folder");
  await repo.start();
  assert.deepEqual(await repo.visible(), [], "no folder picked, so nothing is in the repo");

  assert.deepEqual(await repo.set(SUGGESTED), { savedTo: SUGGESTED });
  assert.match(await readFile(join(repo.directory, SUGGESTED, SAVED_NAME), "utf8"), /First run/);
  const status = await lastSaveStatus(repo.directory);
  assert.equal(status?.folder, SUGGESTED);
  assert.equal(status?.ok, true);
  assert.equal(status?.problem, undefined);
  assert.ok(status && Math.abs(Date.now() - Date.parse(status.at)) < 60_000, "stamped with when the attempt happened");

  const dashboard = await repo.dashboard();
  assert.equal(dashboard.savedTo, SUGGESTED);
  assert.deepEqual(dashboard.lastSave, status, "the panel reads the result through progress.get");
});

test("the chosen folder is the repository's, so every worktree saves there", async (t) => {
  const repo = await newRepo(t);
  await repo.set(SUGGESTED);
  const linked = `${repo.directory}-linked`;
  t.after(() => rm(linked, { recursive: true, force: true }));
  await git(repo.directory, "add", "-A");
  await git(repo.directory, "commit", "-q", "--allow-empty", "-m", "init");
  await git(repo.directory, "worktree", "add", "-q", linked);

  assert.equal(await historyFolder(linked), SUGGESTED, "a linked worktree reads the same setting");
  assert.equal(await runCli(["start", "Linked run"], { cwd: linked, now: () => new Date(START_TS), out: () => {} }), 0);
  assert.deepEqual(await readdir(join(linked, SUGGESTED)), ["20260901-100000-linked-run.jsonl"], "saved in its own worktree");
  assert.deepEqual(
    { folder: (await lastSaveStatus(linked))?.folder, ok: (await lastSaveStatus(linked))?.ok },
    { folder: SUGGESTED, ok: true },
    "each worktree reports its own last save",
  );
});

test("a blocked folder writes nothing, reports it, and a retry after the fix saves the run", async (t) => {
  const outsideDir = await realpath(await mkdtemp(join(tmpdir(), "progress-outside-")));
  t.after(() => rm(outsideDir, { recursive: true, force: true }));
  const repo = await newRepo(t);
  await repo.start();
  // What a cloned repo can commit: a link where the chosen folder goes.
  await symlink(outsideDir, join(repo.directory, SUGGESTED));
  await repo.set(SUGGESTED);

  const failed = await repo.dashboard();
  assert.equal(failed.savedTo, SUGGESTED);
  assert.deepEqual(
    { folder: failed.lastSave?.folder, ok: failed.lastSave?.ok, problem: failed.lastSave?.problem },
    { folder: SUGGESTED, ok: false, problem: "folderUnusable" },
    "the panel can say the save failed and why",
  );
  assert.deepEqual(await readdir(outsideDir), [], "nothing was written through the link");

  // The panel's Retry asks for the same folder again; by now the link is a folder.
  await rm(join(repo.directory, SUGGESTED));
  await mkdir(join(repo.directory, SUGGESTED));
  assert.deepEqual(await repo.set(SUGGESTED), { savedTo: SUGGESTED });

  const fixed = await repo.dashboard();
  assert.equal(fixed.lastSave?.ok, true, "the retry's result replaces the failure");
  assert.notEqual(fixed.version, failed.version, "the panel refreshes to the new result");
  assert.match(await readFile(join(repo.directory, SUGGESTED, SAVED_NAME), "utf8"), /First run/);
  assert.deepEqual(await readdir(outsideDir), []);
});

test("a run file that cannot be written is reported instead of failing the command", async (t) => {
  const repo = await newRepo(t);
  await repo.start();
  await repo.set(SUGGESTED);
  // Something already sits where this run's file goes.
  await rm(join(repo.directory, SUGGESTED, SAVED_NAME));
  await mkdir(join(repo.directory, SUGGESTED, SAVED_NAME));

  await repo.activity("Did a thing");
  assert.deepEqual(
    { ok: (await lastSaveStatus(repo.directory))?.ok, problem: (await lastSaveStatus(repo.directory))?.problem },
    { ok: false, problem: "writeFailed" },
  );
  assert.match(await readFile(join(findStore(repo.directory).directory, "progress.jsonl"), "utf8"), /Did a thing/, "the event still went in");
});

test("nothing is written to the repo until the user picks the suggested folder", async (t) => {
  const repo = await newRepo(t);
  await repo.start();
  await repo.activity();
  const list = (folder: string) => handleListFolders({ workspaceId: "ws-1", workspaceDirectory: repo.directory, folder }, context);

  assert.deepEqual(await list(""), { folder: "", folders: [] }, "the suggested folder is offered by the panel, not made here");
  assert.deepEqual(await repo.visible(), []);
  assert.equal(await lastSaveStatus(repo.directory), null);
  assert.equal((await repo.dashboard()).savedTo, null);

  await repo.set(SUGGESTED);
  assert.deepEqual(await repo.visible(), [`${SUGGESTED}/${SAVED_NAME}`], "the run is saved once the user acts");
});

test("stopping saving keeps the files already written", async (t) => {
  const repo = await newRepo(t);
  await repo.start();
  await repo.set(SUGGESTED);
  const file = join(repo.directory, SUGGESTED, SAVED_NAME);
  const saved = await readFile(file, "utf8");

  assert.deepEqual(await repo.set(null), { savedTo: null });
  await repo.activity("Not saved");
  assert.equal(await readFile(file, "utf8"), saved, "the file is as it was");
  assert.equal((await repo.dashboard()).savedTo, null);
  assert.deepEqual(await repo.visible(), [`${SUGGESTED}/${SAVED_NAME}`], "the folder and its file stay in the repo");
});
