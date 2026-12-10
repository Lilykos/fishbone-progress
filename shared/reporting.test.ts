import assert from "node:assert/strict";
import test from "node:test";
import { headlineText, livenessOf, parseProgress, reduceProgress } from "./dashboard.ts";
import { dashboardText } from "./show.ts";

// The dashboard's honest reporting (#48): a heartbeat is a sign of life, a quiet
// stretch is uncertainty rather than a blocker, and an unrelated agent can't keep
// a quiet run looking alive. Quiet is QUIET_AFTER_MIN (30 minutes) since the last
// update, whatever the ticket's size (#230).

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();

type Line = Record<string, unknown>;

// The real read path: JSONL text through the parser the panel uses.
function reduce(lines: Line[], nowMinute: number) {
  const text = lines.map((line) => `${JSON.stringify({ v: 1, ...line })}\n`).join("");
  return reduceProgress(parseProgress(text), new Date(T0 + nowMinute * 60_000));
}

const start: Line = { type: "run.start", ts: at(0), title: "Run" };
const working = (id = "T01", estimateMin = 60): Line => ({ type: "ticket.add", ts: at(0), id, title: `${id}: Work`, estimateMin, status: "working" });

test("a same-value ticket update is a sign of life", () => {
  const events = [start, working(), { type: "ticket.update", ts: at(50), id: "T01", status: "working", stage: "Build" }];
  const before = reduce(events, 79).dashboard;
  assert.deepEqual(before.reporting, [], "the update at minute 50 restarted the clock: 29 minutes later is inside the 30 minute quiet window");
  assert.equal(before.tickets[0]!.lastUpdateAt, at(50));

  const after = reduce(events, 81).dashboard;
  assert.deepEqual(
    after.reporting,
    [{ ticketId: "T01", title: "Task 01: Work", since: at(50) }],
    "one minute past the quiet window since the last update is a gap, not a blocker",
  );
  assert.deepEqual(after.stuck, [], "reporting gaps are never stuck");
});

test("activity tagged to a ticket is a sign of life, untagged activity is not", () => {
  const events = [
    start,
    working(),
    { type: "activity.add", ts: at(40), id: "A1", text: "Tests pass", ticket: "T01" },
    { type: "activity.add", ts: at(45), id: "A2", text: "Something else" },
  ];
  assert.deepEqual(reduce(events, 70).dashboard.reporting, [], "tagged activity at minute 40 covers the 30 minutes after it");
  assert.deepEqual(
    reduce(events, 71).dashboard.reporting.map((gap) => gap.since),
    [at(40)],
    "an untagged activity entry does not report on any ticket",
  );
});

test("a reporting gap starts one millisecond past the quiet window and ends the cached dashboard", () => {
  const events = [start, working()];
  const exact = reduce(events, 30);
  assert.deepEqual(exact.dashboard.reporting, [], "exactly at the quiet window is still inside it");
  assert.equal(exact.validUntil, T0 + 30 * 60_000 + 1, "the dashboard changes one millisecond later");

  const past = reduce(events, 31).dashboard;
  assert.deepEqual(
    past.reporting.map((gap) => gap.ticketId),
    ["T01"],
  );
  assert.equal(past.reporting[0]!.since, at(0));
  assert.equal("estimateMin" in past.reporting[0]!, false, "a gap carries no minute estimate any more (#230)");
});

test("finished work and a finished run never report a gap", () => {
  const events = [
    start,
    working(),
    { type: "ticket.add", ts: at(0), id: "T02", title: "T02: Done", estimateMin: 5, status: "working" },
    { type: "ticket.add", ts: at(0), id: "T03", title: "T03: Skipped", estimateMin: 5, status: "working" },
    { type: "ticket.update", ts: at(1), id: "T02", status: "done" },
    { type: "ticket.update", ts: at(1), id: "T03", status: "skipped" },
  ];
  const long = reduce(events, 500).dashboard;
  assert.deepEqual(
    long.reporting.map((gap) => gap.ticketId),
    ["T01"],
    "only the ticket still working can go quiet",
  );

  const closed = reduce([...events, { type: "run.finish", ts: at(2), outcome: "Shipped" }], 500).dashboard;
  assert.deepEqual(closed.reporting, [], "a finished run has nothing left to report on");
  assert.equal(closed.stale, false, "a finished run never goes stale");
});

test("blocked tickets and flagged blockers stay stuck, and keep the headline's alert", () => {
  const events = [
    start,
    working(),
    { type: "ticket.add", ts: at(0), id: "T02", title: "T02: Waiting on the key", estimateMin: 30 },
    { type: "ticket.update", ts: at(2), id: "T02", status: "blocked", note: "Waiting on the API key" },
    { type: "stuck.set", ts: at(3), id: "S1", reason: "Staging is down", ticket: "T01" },
  ];
  const dashboard = reduce(events, 500).dashboard;
  assert.deepEqual(
    dashboard.stuck.map((item) => item.key),
    ["blocked:T02", "manual:S1"],
  );
  assert.deepEqual(
    dashboard.reporting.map((gap) => gap.ticketId),
    ["T01"],
    "the quiet ticket is uncertainty, not one of the blockers",
  );
  assert.equal(headlineText(dashboard), "0 of 2 tasks done, 2 stuck");
  assert.deepEqual(dashboard.headline.at(-1), { text: "2 stuck", tone: "danger" });
});

test("a quiet working ticket alone does not put stuck in the headline", () => {
  const dashboard = reduce([start, working()], 500).dashboard;
  assert.equal(headlineText(dashboard), "0 of 1 task done");
  assert.deepEqual(dashboard.headline.map((part) => part.tone), ["normal"]);
});

test("the now line stops describing the run once a newer ticket change lands", () => {
  const kept = reduce(
    [
      start,
      working(),
      { type: "ticket.update", ts: at(5), id: "T01", stage: "Build" },
      { type: "ticker.set", ts: at(6), text: "Building the tests" },
    ],
    7,
  ).dashboard;
  assert.deepEqual(kept.ticker, { text: "Building the tests", since: at(6) });

  const movedOn = reduce(
    [
      start,
      working(),
      { type: "ticker.set", ts: at(5), text: "Review fixes ready" },
      { type: "ticket.update", ts: at(7), id: "T01", status: "done" },
    ],
    8,
  ).dashboard;
  assert.equal(movedOn.ticker, null, "the now line no longer describes the newest recorded work");

  const newActivity = reduce(
    [
      start,
      working(),
      { type: "ticker.set", ts: at(5), text: "Review fixes ready" },
      { type: "activity.add", ts: at(7), id: "A1", text: "Merged #51" },
    ],
    8,
  ).dashboard;
  assert.equal(newActivity.ticker, null, "a newer activity entry supersedes it too");

  const reset = reduce(
    [
      start,
      working(),
      { type: "ticker.set", ts: at(5), text: "Review fixes ready" },
      { type: "ticket.update", ts: at(7), id: "T01", status: "done" },
      { type: "ticker.set", ts: at(8), text: "Merged #51, starting #48" },
    ],
    9,
  ).dashboard;
  assert.equal(reset.ticker?.text, "Merged #51, starting #48", "a later now line shows again");
});

test("a run is possibly stalled only when it is stale and no working ticket's agent runs", () => {
  // `ownerRunning` is about the run's own working tickets, never another agent
  // in the workspace: a stale run whose ticket agent still runs reads as working.
  assert.equal(livenessOf({ stale: true }, true), "running", "a silent but running ticket agent is working, not stalled");
  // An unrelated agent running in the workspace is not passed in at all, so it
  // cannot keep a stale run looking alive.
  assert.equal(livenessOf({ stale: true }, false), "stalled", "stale, with no working ticket's agent running: an unrelated agent in the workspace does not count");
  assert.equal(livenessOf({ stale: false }, true), "running");
  assert.equal(livenessOf({ stale: false }, false), "paused");
});

test("a stale run holds its state neutral while a ticket agent's first poll is pending", () => {
  // An unanswered poll is no more evidence of a stall than of work, so the
  // run-level banner waits for the answer instead of making a claim (#48).
  assert.equal(livenessOf({ stale: true }, false, true), "paused", "stale, but the owner poll has not answered: no stall claim");
  assert.equal(livenessOf({ stale: true }, false, false), "stalled", "answered, and not running");
  assert.equal(livenessOf({ stale: true }, true, true), "running", "an answered running owner still wins over a pending one");
  assert.equal(livenessOf({ stale: false }, false, true), "paused", "fresh runs read paused whether or not a poll is pending");
});

test("the text output calls inactivity uncertain instead of stuck", () => {
  const text = dashboardText(reduce([start, working()], 180).dashboard, T0 + 180 * 60_000);
  assert.match(text, /No recent progress update/);
  assert.match(text, /no progress update for 3h/);
  assert.doesNotMatch(text, /stuck/i);
  assert.doesNotMatch(text, /blocked/i);
});
