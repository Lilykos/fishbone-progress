// The agent's `recap` command (#52): the same deterministic handoff text the
// panel copies, read from the log, with no model call and no side effect.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { runCli } from "./cli.ts";
import { outsideDirectory } from "./store.ts";

process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await realpath(await mkdtemp(join(tmpdir(), "recap-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const git = async (cwd: string, ...args: string[]) => (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })).stdout;

const T0 = Date.parse("2026-11-26T10:00:00.000Z");
const minutes = (count: number) => new Date(T0 + count * 60_000);

async function worktree(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "recap-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await git(directory, "init", "-q");
  const store = outsideDirectory(directory);
  const output: string[] = [];
  let clock = 0;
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
  };
}

test("recap prints the handoff text for the current run and writes nothing", async (t) => {
  const w = await worktree(t);
  w.at(0);
  await w.run("start", "Recap run");
  await w.run("ticket", "add", "Ticket 01: Formatter", "--estimate", "30", "--status", "working", "--stage", "Build", "--source", "docs/spec.md=Spec");
  await w.run("ticket", "add", "Ticket 02: Panel action", "--estimate", "15");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--option", "A=CSV | Excel reads it", "--option", "B=JSON", "--recommend", "A", "--ticket", "T01");
  await w.run("deliverable", "add", "Recap draft", "drafts/recap.md", "--ticket", "T01");
  const before = await readFile(join(w.store, "progress.jsonl"), "utf8");

  w.at(90);
  const first = await w.run("recap");
  assert.equal(first.code, 0);
  const text = first.text;
  for (const expected of [
    `Workspace: ${w.directory}`,
    "# Handoff recap: Recap run",
    "A ticket's size is its story points, relative size, not hours; its time is every minute it was working",
    "Tasks (2)",
    "T01 working, Build stage (2 points)",
    "source: docs/spec.md (Spec)",
    "Open questions (1)",
    "Q1 (Format) [T01]: CSV or JSON?",
    "A) CSV: Excel reads it",
    "Deliverables (1)",
    "drafts/recap.md",
    "File presence not checked",
    "What to do next",
    "Ask the owner to answer Q1",
    "Continue T01 (Build stage).",
    "Record updates as you work with fishbone-progress ticket update",
  ])
    assert.ok(text.includes(expected), `missing: ${expected}\n\n${text}`);

  // Deterministic, and a read: the log is byte for byte the same afterwards.
  const second = await w.run("recap");
  assert.equal(second.text, text, "the same log gives the same recap");
  assert.equal(await readFile(join(w.store, "progress.jsonl"), "utf8"), before, "recap appends nothing");

  // The help the agent reads names it, and its own help explains it.
  const help = await w.run("--help");
  assert.match(help.text, /^ {2}recap \[--run <title, number, latest or #id>\]$/m);
  const own = await w.run("recap", "--help");
  assert.equal(own.code, 0);
  assert.match(own.text, /Usage: fishbone-progress recap/);
  assert.match(own.text, /plain.text/i, "the help says what the recap is for");
});

test("recap still works on a finished run, and names what is left to start", async (t) => {
  const w = await worktree(t);
  w.at(0);
  await w.run("start", "Finished run");
  await w.run("ticket", "add", "Ticket 01: One", "--estimate", "10", "--status", "working");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("finish", "Shipped it");
  const result = await w.run("recap");
  assert.equal(result.code, 0, "a closed run is still readable");
  assert.match(result.text, /Status: finished .*Shipped it/);
  assert.match(result.text, /Start new work with: fishbone-progress start/);
});

test("recap --run reads an earlier run and says it is archived", async (t) => {
  const w = await worktree(t);
  w.at(0);
  await w.run("start", "First job");
  await w.run("ticket", "add", "Ticket 01: Old work", "--estimate", "10", "--status", "working");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("finish", "Shipped the first job");
  w.at(60);
  await w.run("start", "Second job");
  await w.run("ticket", "add", "Ticket 01: New work", "--estimate", "20");

  w.at(90);
  const archived = await w.run("recap", "--run", "First");
  assert.equal(archived.code, 0);
  assert.match(archived.text, /# Handoff recap: First job/);
  assert.match(archived.text, /^Archived run: .*read-only/im);
  assert.match(archived.text, /Shipped the first job/);
  assert.doesNotMatch(archived.text, /New work/, "an earlier run's recap never mixes in the current run");

  const current = await w.run("recap");
  assert.match(current.text, /# Handoff recap: Second job/);
  assert.doesNotMatch(current.text, /Archived run/, "the latest run is the live one");

  const missing = await w.run("recap", "--run", "Nowhere");
  assert.equal(missing.code, 1);
  assert.match(missing.text, /No run matching "Nowhere"/);
  assert.match(missing.text, /First job/, "it says which runs it does have");
  assert.match(missing.text, /Usage: fishbone-progress recap/);
});

test("recap --run takes latest or a number from the newest, and names the runs and window it searched", async (t) => {
  const w = await worktree(t);
  const closed = async (title: string, outcome: string) => {
    await w.run("start", title);
    await w.run("ticket", "add", `${title} ticket`, "--estimate", "5", "--status", "done");
    await w.run("finish", outcome);
  };
  w.at(0);
  await closed("First job", "One");
  w.at(30);
  await closed("Second job", "Two");
  w.at(60);
  await closed("Second job", "Three");

  w.at(90);
  const latest = await w.run("recap", "--run", "latest");
  assert.equal(latest.code, 0);
  assert.match(latest.text, /Status: finished .*Three/, "latest is the newest run, even when a title repeats");
  const second = await w.run("recap", "--run", "2");
  assert.equal(second.code, 0);
  assert.match(second.text, /Status: finished .*Two/, "2 is the run before the newest");
  assert.match(second.text, /^Archived run:/m);
  const first = await w.run("recap", "--run", "3");
  assert.match(first.text, /Status: finished .*One/);

  // Two runs share the title, so the title alone cannot name one.
  const ambiguous = await w.run("recap", "--run", "Second job");
  assert.equal(ambiguous.code, 1);
  assert.match(ambiguous.text, /More than one run matches "Second job"/);
  assert.match(ambiguous.text, /started /, "each match carries the time it started");
  assert.match(ambiguous.text, /--run latest, --run <number>/);
  assert.match(ambiguous.text, /Usage: fishbone-progress recap/);

  const missing = await w.run("recap", "--run", "Nowhere");
  assert.equal(missing.code, 1);
  assert.match(missing.text, /No run matching "Nowhere" among the newest 50 runs/);

  const tooHigh = await w.run("recap", "--run", "9");
  assert.equal(tooHigh.code, 1);
  assert.match(tooHigh.text, /This worktree has 3 runs among the newest 50/);

  const zero = await w.run("recap", "--run", "0");
  assert.equal(zero.code, 1);
  assert.match(zero.text, /starts at 1 for the newest run/);
});

test("recap before any run says so instead of failing", async (t) => {
  const w = await worktree(t);
  const result = await w.run("recap");
  assert.equal(result.code, 0);
  assert.match(result.text, new RegExp(`^Workspace: ${w.directory}$`, "m"));
  assert.match(result.text, /No run recorded in this workspace yet/);
  assert.match(result.text, /fishbone-progress start "<title>"/);
});
