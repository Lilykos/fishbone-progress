// Story points (#230): a ticket is sized in points (1, 2, 3, 5, 8) and its time is
// still measured. Old logs say `estimateMin`; that converts to points by the buckets
// below, and nothing displays or computes from minutes any more.
import assert from "node:assert/strict";
import test from "node:test";
import { eventSchema, POINT_SIZES, pointsForMinutes } from "./events.ts";
import { forecastLeftMin, parseProgress, QUIET_AFTER_MIN, reduceProgress } from "./dashboard.ts";
import { dashboardText, recapText } from "./show.ts";

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const now = (minute: number) => T0 + minute * 60_000;

type Line = Record<string, unknown>;

function reduce(lines: Line[], nowMinute: number) {
  const text = lines.map((line) => `${JSON.stringify({ v: 1, ...line })}\n`).join("");
  return reduceProgress(parseProgress(text), new Date(now(nowMinute)));
}

const start: Line = { type: "run.start", ts: at(0), title: "Run" };
const add = (id: string, extra: Line = {}, minute = 0): Line => ({ type: "ticket.add", ts: at(minute), id, title: `${id}: Work`, ...extra });

test("the sizes are 1, 2, 3, 5 and 8, and the event schema refuses anything else", () => {
  assert.deepEqual([...POINT_SIZES], [1, 2, 3, 5, 8]);
  for (const points of [1, 2, 3, 5, 8]) {
    assert.ok(eventSchema.safeParse({ v: 1, ts: at(0), type: "ticket.add", id: "T01", title: "x", points }).success, `${points} is a size`);
  }
  for (const points of [0, 4, 6, 13, 2.5]) {
    assert.ok(!eventSchema.safeParse({ v: 1, ts: at(0), type: "ticket.add", id: "T01", title: "x", points }).success, `${points} is not a size`);
  }
});

test("an old --estimate converts to points by the buckets, each edge included", () => {
  const table: Array<[number, number]> = [
    [1, 1],
    [15, 1],
    [16, 2],
    [45, 2],
    [46, 3],
    [90, 3],
    [91, 5],
    [180, 5],
    [181, 8],
    [0, 1],
  ];
  for (const [minutes, points] of table) assert.equal(pointsForMinutes(minutes), points, `${minutes}m is ${points} points`);
});

test("a ticket's points come from its own points; an estimate alone sets them by the buckets; neither means 2", () => {
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 3 }),
      add("T02", { estimateMin: 90 }),
      add("T03"),
      add("T04", { estimateMin: 20 }),
    ],
    1,
  );
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.points),
    [3, 3, 2, 2],
    "points as given, 90m is 3, no size is the default 2, and 20m is 2",
  );
});

test("the latest points win; without points the latest estimate sets them; points beat a later estimate", () => {
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 3 }),
      { type: "ticket.update", ts: at(1), id: "T01", estimateMin: 200 },
      add("T02", { estimateMin: 200 }),
      { type: "ticket.update", ts: at(1), id: "T02", points: 1 },
      add("T03", { estimateMin: 90 }),
      { type: "ticket.update", ts: at(1), id: "T03", estimateMin: 10 },
      { type: "ticket.update", ts: at(2), id: "T03", points: 5 },
      { type: "ticket.update", ts: at(3), id: "T03", estimateMin: 200 },
    ],
    4,
  );
  const points = Object.fromEntries(dashboard.tickets.map((ticket) => [ticket.id, ticket.points]));
  assert.deepEqual(points, { T01: 3, T02: 1, T03: 5 }, "T01 keeps its points over a later 200m estimate; T02's later points win; T03's latest size was points");
});

test("an old log with minute estimates still loads, sized by the buckets", () => {
  const { dashboard } = reduce([start, add("T01", { estimateMin: 30 }), add("T02", { estimateMin: 240 })], 1);
  assert.deepEqual(
    dashboard.tickets.map((ticket) => [ticket.id, ticket.points]),
    [
      ["T01", 2],
      ["T02", 8],
    ],
  );
  assert.deepEqual(dashboard.issues, [], "nothing in the old log is skipped");
});

test("percent done counts points: done over every ticket not skipped", () => {
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 3, status: "working" }),
      add("T02", { points: 1 }),
      add("T03", { points: 2, status: "skipped" }),
      { type: "ticket.update", ts: at(5), id: "T01", status: "done" },
    ],
    6,
  );
  assert.equal(dashboard.progress.totalPoints, 4, "the skipped ticket is left out");
  assert.equal(dashboard.progress.donePoints, 3);
  assert.equal(dashboard.progress.percent, 75, "3 of 4 points");
  assert.deepEqual(dashboard.progress.segments, [
    { id: "T01", points: 3, status: "done", waiting: false },
    { id: "T02", points: 1, status: "not_started", waiting: false },
  ]);
  assert.equal(dashboard.progress.tookMin, undefined, "not every counted ticket is done yet");
});

test("a working ticket goes quiet after 30 minutes without an update, whatever its size", () => {
  assert.equal(QUIET_AFTER_MIN, 30);
  const events = [start, add("T01", { points: 1, status: "working" })];
  assert.deepEqual(reduce(events, 29).dashboard.reporting, [], "29 minutes with no update is still working");
  const gap = reduce(events, 31).dashboard.reporting;
  assert.deepEqual(gap, [{ ticketId: "T01", title: "Task 01: Work", since: at(0) }], "31 minutes is quiet; the gap no longer carries an estimate");
});

test("the forecast waits for three finished tickets", () => {
  const two = reduce(
    [
      start,
      add("T01", { points: 1, status: "working" }),
      add("T02", { points: 1, status: "working" }),
      add("T03", { points: 5 }),
      { type: "ticket.update", ts: at(10), id: "T01", status: "done" },
      { type: "ticket.update", ts: at(12), id: "T02", status: "done" },
    ],
    20,
  ).dashboard;
  assert.equal(two.progress.forecastLeftMin, null, "two finished tickets are not enough to forecast");
});

test("the forecast is remaining points times the median minutes per point of the finished tickets", () => {
  // Minutes per point: T01 10/1 = 10, T02 30/2 = 15, T03 45/3 = 15: median 15. T04 has 5 points left.
  // T05 is skipped and left out.
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 1, status: "working" }),
      add("T02", { points: 2, status: "working" }),
      add("T03", { points: 3, status: "working" }),
      add("T04", { points: 5 }),
      add("T05", { points: 2, status: "skipped" }),
      { type: "ticket.update", ts: at(10), id: "T01", status: "done" },
      { type: "ticket.update", ts: at(30), id: "T02", status: "done" },
      { type: "ticket.update", ts: at(45), id: "T03", status: "done" },
    ],
    50,
  );
  assert.equal(dashboard.progress.forecastLeftMin, 75, "5 points x 15 minutes");
  assert.equal(forecastLeftMin(dashboard.tickets, now(50)), 75, "the same figure from the ticket list");
});

test("the forecast's median of an even count is the middle pair's average", () => {
  // Minutes per point: 10, 20, 20, 40 (T01 to T04, each 1 point) -> median 20. T05 has 2 points left.
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 1, status: "working" }),
      add("T02", { points: 1, status: "working" }),
      add("T03", { points: 1, status: "working" }),
      add("T04", { points: 1, status: "working" }),
      add("T05", { points: 2 }),
      { type: "ticket.update", ts: at(10), id: "T01", status: "done" },
      { type: "ticket.update", ts: at(20), id: "T02", status: "done" },
      { type: "ticket.update", ts: at(20), id: "T03", status: "done" },
      { type: "ticket.update", ts: at(40), id: "T04", status: "done" },
    ],
    41,
  );
  assert.equal(dashboard.progress.forecastLeftMin, 40, "2 points x a median of 20 minutes");
});

test("a finished ticket's one-minute floor counts in the forecast", () => {
  // Three tickets done in the same minute they started: each is 1 minute, 1 point, so 1 per point.
  const { dashboard } = reduce(
    [
      start,
      add("T01", { points: 1, status: "working" }),
      add("T02", { points: 1, status: "working" }),
      add("T03", { points: 1, status: "working" }),
      add("T04", { points: 2 }),
      { type: "ticket.update", ts: at(0), id: "T01", status: "done" },
      { type: "ticket.update", ts: at(0), id: "T02", status: "done" },
      { type: "ticket.update", ts: at(0), id: "T03", status: "done" },
    ],
    1,
  );
  assert.equal(dashboard.progress.forecastLeftMin, 2, "2 points x 1 minute per point, not 0");
});

test("show prints points and actual time, the headline with the forecast, and no minute estimate anywhere", () => {
  // T01 3 points done after 21m; T02 2 points done after 14m; T03 1 point done after 7m: 7 minutes
  // per point. T04 is 5 points still to do. Worked 42m, 55% of 11 points done, about 35m left.
  const events = [
    start,
    add("T01", { points: 3, status: "working" }),
    add("T02", { points: 2, status: "working" }),
    add("T03", { points: 1, status: "working" }),
    add("T04", { points: 5 }),
    { type: "ticket.update", ts: at(7), id: "T03", status: "done" },
    { type: "ticket.update", ts: at(14), id: "T02", status: "done" },
    { type: "ticket.update", ts: at(21), id: "T01", status: "done" },
  ];
  const { dashboard } = reduce(events, 21);
  const text = dashboardText(dashboard, now(21));
  assert.match(text, /^55% of the points done, worked 42m, about 35m left$/m, "the headline");
  assert.match(text, /^\s+T01  Done  took 21m, 3 points  /m, "a finished row");
  assert.match(text, /^\s+T04  Not started  5 points  /m, "a row with no time yet shows its points alone");
  assert.doesNotMatch(text, /estimat|est |Suggested/i, "no minute estimate in the text");
});

test("show without three finished tickets says worked, with no forecast", () => {
  const { dashboard } = reduce([start, add("T01", { points: 3, status: "working" }), add("T02", { points: 2 })], 10);
  const text = dashboardText(dashboard, now(10));
  assert.match(text, /^0% of the points done, worked 10m$/m, "no 'about … left' before three finished tickets");
  assert.match(text, /^\s+T01  Working  10m, 3 points  /m, "a working row shows its time and points");
});

test("show's quiet line says how long without an update, not the estimate", () => {
  const { dashboard } = reduce([start, add("T01", { points: 3, status: "working" })], 40);
  const text = dashboardText(dashboard, now(40));
  assert.match(text, /no Progress update for 40m/, "the quiet ticket's silence");
  assert.doesNotMatch(text, /its estimate/);
});

test("the recap sizes each ticket in points and says what the time is", () => {
  const { dashboard } = reduce(
    [start, add("T01", { points: 3, status: "working" }), add("T02", { points: 5 }), { type: "ticket.update", ts: at(21), id: "T01", status: "done" }],
    30,
  );
  const text = recapText({ dashboard, nowMs: now(30), workspace: "/w" });
  assert.match(text, /^- T01 done \(took 21m, 3 points\)/m);
  assert.match(text, /^- T02 not started \(5 points\)/m);
  assert.match(text, /% of the points done/);
  assert.match(text, /A ticket's size is its story points, relative size, not hours/);
  assert.doesNotMatch(text, /estimate|Estimate/);
});
