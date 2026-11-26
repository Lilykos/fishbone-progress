// The agent's side of a recorded answer (#47): acknowledging an answer the user
// recorded in the panel, refusing to overwrite it, and staying quiet about a
// repeat of its own answer. The panel side reaches the same rules.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFile, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { runCli } from "./cli.ts";
import { readProgress } from "./progress-file.ts";
import { outsideDirectory } from "./store.ts";

process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await realpath(await mkdtemp(join(tmpdir(), "answers-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const BASE = Date.parse("2026-11-26T09:00:00Z");
const minutes = (minute: number) => new Date(BASE + minute * 60_000);

async function worktree(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "answers-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await promisify(execFile)("git", ["init", "-q", directory]);
  const store = outsideDirectory(directory);
  const output: string[] = [];
  let clock = 0;
  const w = {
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
    dashboard: () => readProgress(store, minutes(clock)),
    // An answer the user recorded in the panel, as the panel's worker writes it.
    async recordedByPanel(id: string, choice: string) {
      await appendFile(
        join(store, "progress.jsonl"),
        JSON.stringify({ v: 1, ts: minutes(0).toISOString(), type: "question.answer", id, choice, source: "panel" }) + "\n",
      );
    },
    async answerEvents(id: string) {
      const lines = (await readFile(join(store, "progress.jsonl"), "utf8")).trim().split("\n");
      return lines.map((line) => JSON.parse(line)).filter((event) => event.type === "question.answer" && event.id === id);
    },
  };
  await w.run("start", "Ship it");
  await w.run("question", "ask", "Visibility", "Public or private?", "--option", "A=Public", "--option", "B=Private", "--recommend", "A");
  return w;
}

test("the agent acknowledges an answer the user recorded in the panel instead of recording it again", async (t) => {
  const w = await worktree(t);
  await w.recordedByPanel("Q1", "A");
  w.at(5);
  const acknowledged = await w.run("question", "answer", "Q1", "A");
  assert.equal(acknowledged.code, 0);
  assert.match(acknowledged.text, /acknowledged Q1/i, "the agent is told it confirmed the user's answer, not that it chose it");
  assert.match(acknowledged.text, /Build it now/, "and still what to do next");
  const { dashboard } = await w.dashboard();
  const [question] = dashboard.questions.answered;
  assert.equal(question.answer?.choice, "A");
  assert.equal(question.answer?.source, "panel", "the recording stays the user's");
  assert.equal(question.answer?.acknowledgedAt, minutes(5).toISOString());
  assert.equal((await w.answerEvents("Q1")).length, 2, "one event records it, one acknowledges it");
});

test("the agent never overwrites an answer the user recorded with a different one", async (t) => {
  const w = await worktree(t);
  await w.recordedByPanel("Q1", "A");
  const conflict = await w.run("question", "answer", "Q1", "B");
  assert.equal(conflict.code, 1);
  assert.match(conflict.text, /already answered A/);
  assert.match(conflict.text, /panel|user/i);
  assert.equal((await w.answerEvents("Q1")).length, 1, "nothing was appended");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.questions.answered[0].answer?.choice, "A");
});

test("a second run of the agent's own answer records nothing", async (t) => {
  const w = await worktree(t);
  assert.equal((await w.run("question", "answer", "Q1", "B", "--words", "stands out")).code, 0);
  w.at(9);
  const repeat = await w.run("question", "answer", "Q1", "B");
  assert.equal(repeat.code, 0);
  assert.match(repeat.text, /already answered B/);
  assert.match(repeat.text, /Nothing new to record/);
  assert.equal((await w.answerEvents("Q1")).length, 1);
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    { at: dashboard.questions.answered[0].answer?.at, words: dashboard.questions.answered[0].answer?.words },
    { at: minutes(0).toISOString(), words: "stands out" },
  );
});

test("an answer the agent records itself still reads exactly as before", async (t) => {
  const w = await worktree(t);
  w.at(3);
  const recorded = await w.run("question", "answer", "Q1", "B", "--words", "private please");
  assert.equal(recorded.code, 0);
  assert.match(recorded.text, /^Answered Q1: B \(not your recommendation, A\)\. Build it now\./);
  const { dashboard } = await w.dashboard();
  assert.deepEqual(dashboard.questions.answered[0].answer, {
    choice: "B",
    words: "private please",
    changedCourse: undefined,
    at: minutes(3).toISOString(),
    source: "agent",
  });
});

test("show names the answers recorded in the panel that the agent hasn't confirmed yet", async (t) => {
  const w = await worktree(t);
  await w.recordedByPanel("Q1", "A");
  const before = await w.run("show");
  assert.match(before.text, /Q1 \(Visibility\): A \(recorded in the panel; confirm it with: question answer Q1 A\)/);
  await w.run("question", "answer", "Q1", "A");
  const after = await w.run("show");
  assert.match(after.text, /Q1 \(Visibility\): A$/m, "no nag once the agent confirmed it");
});

test("the confirm hint quotes the user's own words, so it can be pasted as one argument", async (t) => {
  const w = await worktree(t);
  await w.recordedByPanel("Q1", String.raw`say "hi" $HOME\next`);
  const shown = await w.run("show");
  const expected = String.raw`confirm it with: question answer Q1 "say \"hi\" \$HOME\\next"`;
  assert.ok(shown.text.includes(expected), shown.text);
});

test("a free-text answer has a length limit, so the log stays a log", async (t) => {
  const w = await worktree(t);
  const long = await w.run("question", "answer", "Q1", "x".repeat(501));
  assert.equal(long.code, 1);
  assert.match(long.text, /500/);
  assert.deepEqual(await w.answerEvents("Q1"), []);
});
