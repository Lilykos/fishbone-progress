// #85: a ticket's time is measured honestly. Active time counts only while the
// ticket is working and Progress has heard from it (its own update, a claim, an
// activity tagged to it) within the silent limit; a longer silence is left out,
// while elapsed time keeps every working minute. Estimates are shown beside the
// real time, and a suggestion is only ever offered.
import assert from "node:assert/strict";
import test from "node:test";
import { ACTIVE_GAP_MIN, parseProgress, reduceProgress, suggestedEstimate, ticketTime, type Ticket } from "./dashboard.ts";
import { formatActual, formatMinutes, formatWorkDone } from "./format.ts";
import { orcaReply } from "../test-support/orca-transport.ts";
import { dashboardText, recapText } from "./show.ts";

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const now = (minute: number) => T0 + minute * 60_000;

type Line = Record<string, unknown>;

// The real read path: JSONL text through the parser the panel uses.
function reduce(lines: Line[], nowMinute: number) {
  const text = lines.map((line) => `${JSON.stringify({ v: 1, ...line })}\n`).join("");
  return reduceProgress(parseProgress(text), new Date(now(nowMinute)));
}

const start: Line = { type: "run.start", ts: at(0), title: "Run" };
const add = (id: string, estimateMin: number, extra: Line = {}): Line => ({ type: "ticket.add", ts: at(0), id, title: `${id}: Work`, estimateMin, ...extra });
const working = (id: string, estimateMin: number): Line => add(id, estimateMin, { status: "working" });

test("the silent limit is thirty minutes, and it is the rule the panel states", () => {
  assert.equal(ACTIVE_GAP_MIN, 30);
});

test("a long pause is left out of active time, and elapsed time keeps it", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 120),
      { type: "ticket.update", ts: at(10), id: "T01", stage: "Build" },
      { type: "ticket.update", ts: at(130), id: "T01", status: "done" },
    ],
    140,
  );
  const time = ticketTime(dashboard.tickets[0], now(140));
  assert.equal(time.activeMin, 10 + ACTIVE_GAP_MIN, "the ten minutes before the silence, and at most the limit of it");
  assert.equal(time.elapsedMin, 130, "elapsed time is every working minute, the pause included");
});

test("work around a silence counts, and a silence is worth at most the limit", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 120),
      { type: "ticket.update", ts: at(20), id: "T01", stage: "Build" },
      { type: "ticket.update", ts: at(100), id: "T01", stage: "Fixes" },
      { type: "ticket.update", ts: at(120), id: "T01", status: "done" },
    ],
    120,
  );
  // 0-20 worked, 20-100 is silence (capped at the limit, not counted in full),
  // 100-120 worked.
  const time = ticketTime(dashboard.tickets[0], now(120));
  assert.equal(time.activeMin, 20 + ACTIVE_GAP_MIN + 20);
  assert.equal(time.elapsedMin, 120);
});

test("a still-working ticket stops counting once it has been silent for the limit", () => {
  const { dashboard } = reduce([start, working("T01", 120)], 200);
  const ticket = dashboard.tickets[0];
  assert.equal(ticketTime(ticket, now(29)).activeMin, 29, "inside the limit the open period counts");
  assert.equal(ticketTime(ticket, now(30)).activeMin, 30, "exactly at the limit still counts");
  assert.equal(ticketTime(ticket, now(31)).activeMin, ACTIVE_GAP_MIN, "past it, the clock stops at the limit");
  assert.equal(ticketTime(ticket, now(200)).activeMin, ACTIVE_GAP_MIN, "and an overnight wait never grows the number");
  assert.equal(ticketTime(ticket, now(200)).elapsedMin, 200, "elapsed still says how long it has been open");
});

test("a live owner explains the open tail, never the silence before it", () => {
  const { dashboard } = reduce([start, working("T01", 120)], 90);
  const ticket = dashboard.tickets[0];
  assert.equal(ticketTime(ticket, now(90)).activeMin, ACTIVE_GAP_MIN, "a 90 minute silence stops at the limit with or without an owner");
  assert.equal(ticketTime(ticket, now(90), { live: true }).activeMin, ACTIVE_GAP_MIN, "a live owner is one more sign of life at now, not a licence for the whole period");
});

// Review fix round 1, finding 2: worked an hour, then silent for ten hours
// overnight, and the owner is running now. Presence now says nothing about the
// night, so the panel must say about an hour plus the capped tail, not eleven.
test("an overnight silence is not credited just because the owner is live now", () => {
  const events: Line[] = [start, working("T01", 120)];
  for (const minute of [15, 30, 45, 60]) events.push({ type: "ticket.update", ts: at(minute), id: "T01", stage: "Build" });
  const { dashboard } = reduce(events, 660);
  const ticket = dashboard.tickets[0];
  const live = ticketTime(ticket, now(660), { live: true });
  assert.equal(live.activeMin, 60 + ACTIVE_GAP_MIN, "the hour worked, plus at most the last 30 minutes before now");
  assert.ok(live.activeMin < 11 * 60, "not the ten hour silence as well");
  assert.equal(live.activeMin, ticketTime(ticket, now(660)).activeMin, "the panel and the CLI agree about the same ticket");
  assert.equal(live.elapsedMin, 660, "elapsed still says how long it has been open");
});

test("a reopened ticket counts each working period, and only those", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 60),
      { type: "ticket.update", ts: at(30), id: "T01", status: "done" },
      { type: "ticket.update", ts: at(100), id: "T01", status: "working" },
      { type: "ticket.update", ts: at(120), id: "T01", status: "done" },
    ],
    300,
  );
  const ticket = dashboard.tickets[0];
  const time = ticketTime(ticket, now(300));
  assert.equal(time.activeMin, 30 + 20, "each working period, not the time between them");
  assert.equal(time.elapsedMin, 50);
});

test("a ticket with no history still counts from workingSince", () => {
  const ticket: Ticket = {
    id: "T01",
    title: "T01: Work",
    estimateMin: 60,
    status: "done",
    statusSince: at(50),
    workingSince: at(5),
    lastUpdateAt: at(40),
    awake: [[at(5), at(5)], [at(40), at(40)]],
    history: [],
  };
  const time = ticketTime(ticket, now(200));
  assert.equal(time.activeMin, 30 + 10, "from workingSince to the status it ended in, with the silent stretch capped");
  assert.equal(time.elapsedMin, 45);
});

test("estimate and actual are shown together, labelled, and a missing estimate is never \"est 0m\"", () => {
  assert.equal(formatActual(35, 120, false), "35m of est 2h");
  assert.equal(formatActual(35, 120, true), "took 35m, estimated 2h");
  assert.equal(formatActual(35, 0, false), "35m active", "no usable estimate: the real time alone");
  assert.equal(formatActual(0, 120, false), "0m of est 2h");
  assert.equal(formatActual(0, 0, true), "took 0m");
  for (const line of [formatActual(35, 0, false), formatActual(35, 0, true)]) assert.doesNotMatch(line, /est 0m|estimated 0m|of 0m/);
});

test("the run's done summary says how long it took against the estimate", () => {
  assert.equal(formatWorkDone(120, 120, 95), "took 1h 35m, estimated 2h");
  assert.equal(formatWorkDone(30, 120), "30m of 2h", "while work remains, the bar is the estimate it is based on");
  assert.equal(formatMinutes(ACTIVE_GAP_MIN), "30m");
});

test("the suggestion is the median active time of finished tickets, and nothing applies it", () => {
  const lines: Line[] = [start];
  // An update halfway keeps the 20/40/60 stretches inside the silent limit, so
  // each finished ticket really took the minutes it names.
  const finish = (id: string, minutes: number): Line[] => [
    working(id, 60),
    { type: "ticket.update", ts: at(minutes / 2), id, stage: "Build" },
    { type: "ticket.update", ts: at(minutes), id, status: "done" },
  ];
  lines.push(...finish("T01", 20), ...finish("T02", 40), ...finish("T03", 60));
  const { dashboard } = reduce(lines, 200);
  assert.deepEqual(suggestedEstimate(dashboard.tickets, now(200)), { minutes: 40, sample: 3 }, "the median of 20, 40 and 60");
  assert.equal(dashboard.tickets[0].estimateMin, 60, "a finished ticket keeps the estimate it was given");

  const text = dashboardText(dashboard, now(200));
  assert.match(text, /Suggested estimate: 40m \(median active time of 3 finished tickets here\)/);
  assert.match(text, /nothing is applied for you/, "it is an offer, not a rewrite");
  // A suggestion is not written anywhere: it is recomputed from the log each time.
  assert.doesNotMatch(JSON.stringify(dashboard.tickets.map((ticket) => ticket.estimateMin)), /40/);
});

test("one finished ticket is not a median, so there is no suggestion yet", () => {
  const { dashboard } = reduce(
    [start, working("T01", 60), { type: "ticket.update", ts: at(30), id: "T01", status: "done" }, working("T02", 60)],
    120,
  );
  assert.equal(suggestedEstimate(dashboard.tickets, now(120)), null);
  assert.doesNotMatch(dashboardText(dashboard, now(120)), /Suggested estimate/);
});

test("show prints each ticket's real time beside its estimate, and the percent says its basis", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 60),
      working("T02", 120),
      { type: "ticket.update", ts: at(30), id: "T01", status: "done" },
    ],
    30,
  );
  const text = dashboardText(dashboard, now(30));
  assert.match(text, /33% of estimated work done/, "the percent-done line names the estimates it is based on");
  assert.match(text, /T01 {2}Done {2}took 30m, estimated 1h {2}Work/);
  assert.match(text, /T02 {2}Working {2}30m of est 2h {2}Work/);
});

test("a ticker's elapsed time stays available when a pause makes it differ", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 120),
      { type: "ticket.update", ts: at(10), id: "T01", stage: "Build" },
      { type: "ticket.update", ts: at(130), id: "T01", status: "done" },
    ],
    200,
  );
  const line = dashboardText(dashboard, now(200));
  assert.match(line, /took 40m, estimated 2h \(2h 10m elapsed\)/, "the pause is in elapsed, and said so");
  assert.match(line, /100% of estimated work done, took 40m, estimated 2h/, "the run summary is what its tickets took (40m), not the wall clock (2h 10m), beside the estimate");
});

test("the recap no longer calls every number an estimate", () => {
  const { dashboard } = reduce(
    [start, working("T01", 60), { type: "ticket.update", ts: at(30), id: "T01", status: "done" }],
    60,
  );
  const recap = recapText({ dashboard, nowMs: now(60), workspace: "/repo/worktree" });
  assert.doesNotMatch(recap, /Minutes are estimates, not measurements/);
  assert.match(recap, /active time/i);
  assert.match(recap, /T01 done \(took 30m, estimated 1h\)/);
});

test("the event format is unchanged: no new event type carries the time", () => {
  const { events } = parseProgress(`${JSON.stringify({ v: 1, type: "run.start", ts: at(0), title: "Run" })}\n${JSON.stringify({ v: 1, type: "ticket.add", ts: at(0), id: "T01", title: "T01: Work", estimateMin: 60, status: "working" })}\n`);
  assert.deepEqual(events.map(({ event }) => event.type), ["run.start", "ticket.add"]);
  assert.equal("signals" in events[1].event, false, "signs of life are derived, never written");
  assert.equal("awake" in events[1].event, false, "and the intervals are derived too");
});

// Review fix round 1, finding 1: the dashboard is a panel reply, capped at 1 MiB
// by Orca. A heartbeat per minute for a long run must not push it over, so the
// reducer collapses signs of life into awake intervals instead of keeping a
// point per event, and the panel-visible answer is the same.
test("a long run's dashboard stays inside Orca's 1 MiB reply budget", () => {
  const count = 40_000;
  const lines: Line[] = [start, working("T01", 120)];
  for (let minute = 1; minute <= count; minute++) lines.push({ type: "ticket.update", ts: at(minute), id: "T01", status: "working" });
  const { dashboard } = reduce(lines, count);
  // The reply the panel would actually receive, through the transport guard.
  const reply = orcaReply(JSON.parse(JSON.stringify(dashboard)));
  assert.equal(reply.tickets.length, 1, "the whole dashboard fits, not a failure the panel can't show");

  const ticket = reply.tickets[0];
  assert.equal(ticket.awake?.length, 1, "one awake interval, not one point per heartbeat");
  assert.deepEqual(ticket.awake?.[0], [at(0), at(count)], "reaching the last sign of life");
  assert.equal(ticketTime(ticket, now(count)).activeMin, count, "and the active time is unchanged by the collapse");
});
