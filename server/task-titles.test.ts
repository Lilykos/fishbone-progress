// #172: titles carry no numbering. The CLI stores a clean title whatever the
// agent typed, `show` says Task, and an old log (itemLabel "Ticket", numbered
// titles) reads right without being rewritten.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { readProgress } from "./progress-file.ts";
import { runCli, type CliOptions } from "./cli.ts";
import { findStore } from "./store.ts";
import { dashboardText } from "../shared/show.ts";
import { headlineText, parseProgress, reduceProgress } from "../shared/dashboard.ts";
import { taskTitle } from "../shared/task.ts";

const HOME = await realpath(await mkdtemp(join(tmpdir(), "task-titles-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

async function temp(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "task-titles-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function run(directory: string, argv: string[], options: Omit<CliOptions, "cwd" | "out"> = {}) {
  const output: string[] = [];
  const code = await runCli(argv, { cwd: directory, out: (line) => output.push(line), ...options });
  return { code, text: output.join("\n") };
}

async function titlesOf(directory: string) {
  return (await readProgress(findStore(directory).directory)).dashboard.tickets.map((ticket) => ticket.title);
}

test("ticket add and ticket update store the title without a self-number", async (t) => {
  const directory = await temp(t);
  assert.equal((await run(directory, ["start", "Reliability"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "Ticket 03: Login screen", "--estimate", "30"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "T04 – Export", "--estimate", "30"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "E4 – reader appearance", "--estimate", "30"])).code, 0);
  assert.equal((await run(directory, ["ticket", "update", "T01", "--title", "Task 02 - Sign in"])).code, 0);
  assert.deepEqual(await titlesOf(directory), ["Sign in", "Export", "E4 – reader appearance"]);
});

test("show says Task whatever the run was started with, and lists its tasks under that word", async (t) => {
  const directory = await temp(t);
  assert.equal((await run(directory, ["start", "Reliability", "--item-label", "Step"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "Login screen", "--estimate", "30"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "Export", "--estimate", "30", "--waits-for", "T01"])).code, 0);
  const shown = (await run(directory, ["show"])).text;
  assert.match(shown, /^0 of 2 tasks done/m, "the headline says tasks");
  assert.match(shown, /^Tasks$/m, "the section heading says Tasks");
  assert.doesNotMatch(shown, /\bsteps?\b|\btickets?\b/i, "no other item word appears");
});

// The reducer is what every reader of a log runs, so an old log's Ticket word and
// numbered titles are read here, not in a rewritten file.
test("an old log with itemLabel Ticket and numbered titles reads as Task NN", () => {
  const log = [
    { v: 1, ts: "2026-11-20T10:00:00.000Z", type: "run.start", title: "Old job", itemLabel: "Ticket" },
    { v: 1, ts: "2026-11-20T10:01:00.000Z", type: "ticket.add", id: "T01", title: "Ticket 01: Archived auth", estimateMin: 30 },
    { v: 1, ts: "2026-11-20T10:02:00.000Z", type: "ticket.add", id: "T02", title: "Task 02 – Export", estimateMin: 30, waitsFor: "T01" },
  ];
  const text = log.map((entry) => JSON.stringify(entry)).join("\n") + "\n";
  const { dashboard } = reduceProgress(parseProgress(text), new Date("2026-11-20T11:00:00.000Z"));
  assert.equal(dashboard.run?.itemLabel, "Task");
  assert.match(headlineText(dashboard), /0 of 2 tasks done/);
  assert.equal(taskTitle(dashboard.tickets[0]), "Task 01: Archived auth");
  assert.equal(taskTitle(dashboard.tickets[1]), "Task 02: Export");
  assert.match(dashboardText(dashboard, Date.parse("2026-11-20T11:00:00.000Z")), /^Tasks$/m);
});
