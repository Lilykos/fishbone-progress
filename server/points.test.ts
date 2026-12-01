// #230: the command line sizes tickets in story points. `--points` is the way; an
// old `--estimate` still works and converts to points with a note; a size that is
// not 1, 2, 3, 5 or 8 is refused with the valid ones.
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { runCli } from "./cli.ts";
import { outsideDirectory } from "./store.ts";
import { readProgress } from "./progress-file.ts";

// Real repos in these tests; the user's own git config stays out of them.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
// Working files live under the home folder, so each run gets its own.
const HOME = await realpath(await mkdtemp(join(tmpdir(), "points-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));
const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })).stdout;

const T0 = Date.parse("2026-09-27T19:59:00.000Z");
const minutes = (count: number) => new Date(T0 + count * 60_000);

async function worktree(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "points-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await git(directory, "init", "-q");
  const store = outsideDirectory(directory);
  let clock = 0;
  const output: string[] = [];
  return {
    directory,
    store,
    at(minute: number) {
      clock = minute;
    },
    async run(...argv: string[]) {
      output.length = 0;
      const code = await runCli(argv, { cwd: directory, now: () => minutes(clock), out: (line) => output.push(line) });
      return { code, text: output.join("\n") };
    },
    dashboard: (minute = clock) => readProgress(store, minutes(minute)),
  };
}

async function logLines(store: string): Promise<Array<Record<string, unknown>>> {
  const text = await readFile(join(store, "progress.jsonl"), "utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("ticket add --points 3 sizes the ticket and says so", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const added = await w.run("ticket", "add", "x", "--points", "3");
  assert.equal(added.code, 0);
  assert.equal(added.text, "Added T01: x (3 points)");
  const [, ticketAdd] = await logLines(w.store);
  assert.equal(ticketAdd.points, 3, "the event records the points");
  assert.equal(ticketAdd.estimateMin, undefined, "and no minutes");
  assert.equal((await w.dashboard()).dashboard.tickets[0].points, 3);
});

test("--points takes only 1, 2, 3, 5 or 8, and a refused size writes nothing", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const refused = await w.run("ticket", "add", "x", "--points", "4");
  assert.equal(refused.code, 1);
  assert.match(refused.text, /--points must be one of 1, 2, 3, 5, 8/, "the valid sizes are listed");
  assert.equal((await logLines(w.store)).length, 1, "only the run start is in the log");
  for (const bad of ["0", "13", "two", "2.5"]) {
    assert.equal((await w.run("ticket", "add", "x", "--points", bad)).code, 1, `${bad} is refused`);
  }
});

test("--estimate still works: 90 minutes records 3 points with a note", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const added = await w.run("ticket", "add", "x", "--estimate", "90");
  assert.equal(added.code, 0);
  assert.match(added.text, /^Added T01: x \(3 points\)/, "the ticket is sized 3 points");
  assert.match(added.text, /Note: --estimate is the old way; sized 3 points \(from 90m\)$/, "a note says how it was sized");
  const [, ticketAdd] = await logLines(w.store);
  assert.equal(ticketAdd.points, 3);
});

test("--estimate converts at each bucket edge", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const edges: Array<[string, string]> = [
    ["15", "1"],
    ["16", "2"],
    ["45", "2"],
    ["46", "3"],
    ["90", "3"],
    ["91", "5"],
    ["180", "5"],
    ["181", "8"],
  ];
  for (const [estimate, points] of edges) {
    const added = await w.run("ticket", "add", `at ${estimate}`, "--estimate", estimate);
    assert.match(added.text, new RegExp(`\\(${points} points?\\)`), `${estimate}m is ${points} points`);
  }
  assert.equal((await w.run("ticket", "add", "zero", "--estimate", "0")).code, 1, "a zero estimate is still refused");
});

test("no size on ticket add defaults to 2 points, and the output says so", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const added = await w.run("ticket", "add", "x");
  assert.equal(added.code, 0, "no flag is no longer an error");
  assert.match(added.text, /^Added T01: x \(2 points, the default; pass --points to size it\)$/, "the default is said");
  assert.equal((await w.dashboard()).dashboard.tickets[0].points, 2);
});

test("both --points and --estimate are refused: pick one", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const both = await w.run("ticket", "add", "x", "--points", "3", "--estimate", "90");
  assert.equal(both.code, 1);
  assert.match(both.text, /Pass --points or --estimate, not both/);
});

test("ticket update --points re-sizes, and --estimate converts", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "x", "--points", "2");
  assert.equal((await w.run("ticket", "update", "T01", "--points", "5")).text, "Updated T01: points 5");
  assert.equal((await w.dashboard()).dashboard.tickets[0].points, 5);
  const converted = await w.run("ticket", "update", "T01", "--estimate", "200");
  assert.match(converted.text, /^Updated T01: points 8/, "200m is 8 points");
  assert.match(converted.text, /sized 8 points \(from 200m\)/);
  assert.equal((await w.dashboard()).dashboard.tickets[0].points, 8);
  assert.equal((await w.run("ticket", "update", "T01", "--points", "4")).code, 1, "a refused size changes nothing");
  assert.equal((await w.dashboard()).dashboard.tickets[0].points, 8);
});

test("show reads points and actual time, and an old minute-estimate log still loads sized by the buckets", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Saved table", "--points", "3", "--status", "working");
  await w.run("ticket", "add", "Copy link", "--points", "2");
  w.at(21);
  await w.run("ticket", "update", "T01", "--status", "done");
  w.at(22);
  const shown = await w.run("show");
  assert.match(shown.text, /^\s+T01  Done  took 21m, 3 points  Saved table$/m);
  assert.match(shown.text, /^\s+T02  Not started  2 points  Copy link$/m);
  assert.match(shown.text, /^60% of the points done, worked 21m$/m, "the headline counts points and time");
  assert.doesNotMatch(shown.text, /estimat|Suggested/i);

  // An old log: a ticket written with minutes, no points at all.
  await appendFile(join(w.store, "progress.jsonl"), `${JSON.stringify({ v: 1, ts: minutes(23).toISOString(), type: "ticket.add", id: "T03", title: "Old", estimateMin: 240 })}\n`);
  const old = await w.dashboard(23);
  assert.equal(old.dashboard.tickets.find((ticket) => ticket.id === "T03")?.points, 8, "240 minutes is 8 points");
  assert.deepEqual(old.dashboard.issues, [], "the old line loads");
});

test("the help text documents --points and says --estimate is the old way", async (t) => {
  const w = await worktree(t);
  const help = await w.run("help");
  assert.match(help.text, /--points <1\|2\|3\|5\|8>/, "the usage shows the sizes");
  assert.match(help.text, /--estimate[^\n]*old way/, "--estimate is named as the old way");
});

// Review of #234: the CLI said "1 points" where `show` said "1 point". One helper
// now words every count the same way, so a 1-point ticket reads singular everywhere.
test("a 1-point ticket reads '1 point' in every CLI message, never '1 points'", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const added = await w.run("ticket", "add", "one", "--points", "1");
  assert.equal(added.text, "Added T01: one (1 point)");
  assert.equal((await w.run("ticket", "update", "T01", "--points", "1")).text, "Updated T01: points 1");
  const converted = await w.run("ticket", "add", "small", "--estimate", "15");
  assert.match(converted.text, /\(1 point\)\. Note: --estimate is the old way; sized 1 point \(from 15m\)$/, "the conversion note is singular too");
  assert.doesNotMatch(added.text + converted.text, /1 points/, "no CLI message says 1 points");
  assert.match((await w.run("ticket", "add", "two", "--points", "2")).text, /\(2 points\)$/, "plural stays for 2");
});
