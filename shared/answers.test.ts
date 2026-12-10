// How the dashboard reads a recorded answer (#47): who recorded it, whether it
// was typed into the agent's terminal, and whether the agent acknowledged it.
// Events are folded straight from log text, so these are the format's own rules.
import assert from "node:assert/strict";
import test from "node:test";
import { parseProgress, reduceProgress } from "./dashboard.ts";

const NOW = new Date("2026-11-26T12:00:00Z");

function log(...events: object[]) {
  return (
    events
      .map((event, index) => JSON.stringify({ v: 1, ts: new Date(Date.parse("2026-11-26T10:00:00Z") + index * 60_000).toISOString(), ...event }))
      .join("\n") + "\n"
  );
}

function dashboard(...events: object[]) {
  return reduceProgress(parseProgress(log(...events)), NOW).dashboard;
}

const run = { type: "run.start", title: "Ship it" };
const ask = {
  type: "question.ask",
  id: "Q1",
  title: "Visibility",
  question: "Public or private?",
  options: [
    { letter: "A", label: "Public" },
    { letter: "B", label: "Private" },
  ],
  recommend: "A",
  mode: "work-around",
};

test("a panel-recorded answer is saved with its source, before anything is delivered", () => {
  const answered = dashboard(run, ask, { type: "question.answer", id: "Q1", choice: "A", source: "panel" });
  const question = answered.questions.answered[0]!;
  assert.equal(answered.questions.open.length, 0, "a recorded answer settles the question");
  assert.deepEqual(question.answer, { choice: "A", words: undefined, changedCourse: undefined, at: "2026-11-26T10:02:00.000Z", source: "panel" });
});

test("an answer written before this change has no source and reads as the agent's", () => {
  const question = dashboard(run, ask, { type: "question.answer", id: "Q1", choice: "B" }).questions.answered[0]!;
  assert.equal(question.answer?.source, "agent");
});

test("a repeat of the same answer keeps the first recording: same time, same words, nothing to report", () => {
  const answered = dashboard(
    run,
    ask,
    { type: "question.answer", id: "Q1", choice: "A", words: "ship it", source: "panel" },
    { type: "question.answer", id: "Q1", choice: "a", source: "panel" },
  );
  assert.equal(answered.issues.length, 0, "a duplicate click is not a file problem");
  assert.deepEqual(
    { at: answered.questions.answered[0]!.answer?.at, words: answered.questions.answered[0]!.answer?.words },
    { at: "2026-11-26T10:02:00.000Z", words: "ship it" },
  );
});

test("the agent acknowledging a panel answer keeps the user's recording and marks when the agent confirmed it", () => {
  const question = dashboard(
    run,
    ask,
    { type: "question.answer", id: "Q1", choice: "A", words: "go", source: "panel" },
    { type: "question.answer", id: "Q1", choice: "A" },
  ).questions.answered[0]!;
  assert.deepEqual(question.answer, {
    choice: "A",
    words: "go",
    changedCourse: undefined,
    at: "2026-11-26T10:02:00.000Z",
    source: "panel",
    acknowledgedAt: "2026-11-26T10:03:00.000Z",
  });
});

test("a different answer from the agent never overwrites the user's: it stays visible as a file issue", () => {
  const answered = dashboard(run, ask, { type: "question.answer", id: "Q1", choice: "A", source: "panel" }, { type: "question.answer", id: "Q1", choice: "B" });
  assert.equal(answered.questions.answered[0]!.answer?.choice, "A", "the answer the user recorded stands");
  assert.equal(answered.issues.length, 1);
  assert.match(answered.issues[0]!.reason, /Q1/);
  assert.match(answered.issues[0]!.reason, /A/);
  assert.match(answered.issues[0]!.reason, /B/);
});

test("the agent may still correct its own answer, as before", () => {
  const question = dashboard(run, ask, { type: "question.answer", id: "Q1", choice: "A" }, { type: "question.answer", id: "Q1", choice: "B" }).questions.answered[0]!;
  assert.equal(question.answer?.choice, "B");
  assert.equal(question.answer?.acknowledgedAt, undefined, "the agent's own later answer is not an acknowledgment");
});

test("a deliberate panel replacement takes the new choice and forgets the old delivery and acknowledgment", () => {
  const question = dashboard(
    run,
    ask,
    { type: "question.answer", id: "Q1", choice: "A", source: "panel" },
    { type: "question.update", id: "Q1", delivery: { state: "accepted" } },
    { type: "question.answer", id: "Q1", choice: "A" },
    { type: "question.answer", id: "Q1", choice: "B", source: "panel" },
  ).questions.answered[0]!;
  assert.equal(question.answer?.choice, "B");
  assert.equal(question.answer?.delivery, undefined);
  assert.equal(question.answer?.acknowledgedAt, undefined);
});

test("delivery acceptance is recorded on the answer and claims nothing about the agent", () => {
  const question = dashboard(
    run,
    ask,
    { type: "question.answer", id: "Q1", choice: "A", source: "panel" },
    { type: "question.update", id: "Q1", delivery: { state: "accepted" } },
  ).questions.answered[0]!;
  assert.deepEqual(question.answer?.delivery, { state: "accepted", at: "2026-11-26T10:03:00.000Z" });
  assert.equal(question.answer?.acknowledgedAt, undefined, "Orca accepting the text is not the agent acting on it");
  assert.equal(question.answer?.choice, "A", "a delivery update never changes the answer itself");
});

test("a failed delivery keeps the reason, so the panel can offer a retry", () => {
  const question = dashboard(
    run,
    ask,
    { type: "question.answer", id: "Q1", choice: "A", source: "panel" },
    { type: "question.update", id: "Q1", delivery: { state: "failed", reason: "the terminal is gone" } },
  ).questions.answered[0]!;
  assert.deepEqual(question.answer?.delivery, { state: "failed", reason: "the terminal is gone", at: "2026-11-26T10:03:00.000Z" });
});

test("a delivery update for a question with no answer changes nothing", () => {
  const open = dashboard(run, ask, { type: "question.update", id: "Q1", delivery: { state: "accepted" } });
  assert.equal(open.questions.open[0]!.answer, undefined);
});

test("a log written by a newer version still loads: its unknown fields are ignored, other lines still count", () => {
  const { events, issues } = parseProgress(
    log(
      run,
      ask,
      { type: "question.answer", id: "Q1", choice: "A", source: "panel", futureField: { nested: true } },
      { type: "question.reaction", id: "Q1", emoji: "thumbs-up" },
    ),
  );
  assert.equal(events.length, 3, "the answer loads; the unknown event type is the one line left out");
  assert.deepEqual(issues, [{ line: 4, reason: "invalid question.reaction event" }]);
  const { dashboard: read } = reduceProgress({ events, issues }, NOW);
  assert.equal(read.questions.answered[0]!.answer?.choice, "A");
});
