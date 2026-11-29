// #85: a ticket's time is measured, not inferred from the estimate. It is every
// minute the ticket was in the working status, from the recorded status changes
// (a reopened ticket counts each period, a block counts for nothing); a worker
// that goes quiet while it works still counts (owner request: Verbatim's Task 01
// ran an hour and read 35m under the old 30-minute silence cap). Estimates are
// shown beside the real time, and a suggestion is only ever offered.
import assert from "node:assert/strict";
import test from "node:test";
import { parseProgress, reduceProgress, suggestedEstimate, ticketTime, workedMinutes, type Ticket } from "./dashboard.ts";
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

test("a working ticket counts every minute from its claim to its done, however long it was silent (Verbatim's Task 01)", () => {
  // Claimed at 8:45, recorded nothing for 54 minutes while its agent ran, then Verify and done.
  const { dashboard } = reduce(
    [
      start,
      working("T01", 240),
      { type: "ticket.update", ts: at(54), id: "T01", stage: "Verify" },
      { type: "ticket.update", ts: at(61), id: "T01", status: "done" },
    ],
    70,
  );
  const time = ticketTime(dashboard.tickets[0], now(70));
  assert.equal(time.activeMin, 61, "the whole hour it was working, the quiet stretch included");
  assert.equal(time.elapsedMin, 61);
});

test("time out of the working status is not counted: a block, or the time between two periods", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 120),
      { type: "ticket.update", ts: at(20), id: "T01", status: "blocked" },
      { type: "ticket.update", ts: at(100), id: "T01", status: "working" },
      { type: "ticket.update", ts: at(120), id: "T01", status: "done" },
    ],
    130,
  );
  assert.equal(ticketTime(dashboard.tickets[0], now(130)).activeMin, 20 + 20, "0-20 and 100-120, not the blocked hour");
});

test("a still-working ticket keeps counting for as long as it stays working", () => {
  const { dashboard } = reduce([start, working("T01", 120)], 200);
  const ticket = dashboard.tickets[0];
  assert.equal(ticketTime(ticket, now(29)).activeMin, 29);
  assert.equal(ticketTime(ticket, now(90)).activeMin, 90, "a long silence does not stop the clock");
  assert.equal(ticketTime(ticket, now(200)).activeMin, 200);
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
  const time = ticketTime(dashboard.tickets[0], now(300));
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
    history: [],
  };
  const time = ticketTime(ticket, now(200));
  assert.equal(time.activeMin, 45, "from workingSince to the status it ended in");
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
  assert.equal(formatMinutes(30), "30m");
  assert.equal(formatWorkDone(30, 120, undefined, 100), "worked 1h 40m, estimated 2h", "while work remains, the time actually worked beside the estimate (owner request)");
});

test("the run's worked time is what every started ticket has taken so far, running ones included, skipped ones left out", () => {
  const { dashboard } = reduce(
    [
      start,
      working("T01", 240),
      { type: "ticket.update", ts: at(40), id: "T01", status: "done" },
      add("T02", 240, { status: "working", ts: at(10) }),
      add("T03", 60),
      add("T04", 60, { status: "skipped" }),
    ],
    70,
  );
  // T01 took 40m; T02 has been working since minute 10, so 60m at minute 70.
  assert.equal(workedMinutes(dashboard.tickets, now(70)), 40 + 60);
  assert.equal(workedMinutes(dashboard.tickets, now(100)), 40 + 90, "and it grows with the clock while a ticket keeps working");
  const text = dashboardText(dashboard, now(70));
  assert.match(text, /worked 1h 40m, estimated 9h/, "show says the same: not the estimates of the finished tickets");
  assert.doesNotMatch(text, /of 9h/, "and no longer sets estimate against estimate");
});

test("the suggestion is the median active time of finished tickets, and nothing applies it", () => {
  const lines: Line[] = [start];
  // Each finished ticket really took the minutes it names.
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

test("a quiet worker's time is everything it was working, with no elapsed aside to explain a gap", () => {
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
  assert.match(line, /took 2h 10m, estimated 2h/, "the ticket took the whole 2h 10m it was working");
  assert.doesNotMatch(line, /elapsed/, "nothing differs, so nothing is said twice");
  assert.match(line, /100% of estimated work done, took 2h 10m, estimated 2h/, "and the run's figure is the sum of the tickets'");
});

test("the recap no longer calls every number an estimate", () => {
  const { dashboard } = reduce(
    [start, working("T01", 60), { type: "ticket.update", ts: at(30), id: "T01", status: "done" }],
    60,
  );
  const recap = recapText({ dashboard, nowMs: now(60), workspace: "/repo/worktree" });
  assert.doesNotMatch(recap, /Minutes are estimates, not measurements/);
  assert.match(recap, /every minute it was working/i);
  assert.match(recap, /T01 done \(took 30m, estimated 1h\)/);
});

test("the event format is unchanged: no new event type carries the time", () => {
  const { events } = parseProgress(`${JSON.stringify({ v: 1, type: "run.start", ts: at(0), title: "Run" })}\n${JSON.stringify({ v: 1, type: "ticket.add", ts: at(0), id: "T01", title: "T01: Work", estimateMin: 60, status: "working" })}\n`);
  assert.deepEqual(events.map(({ event }) => event.type), ["run.start", "ticket.add"]);
  assert.equal("signals" in events[1].event, false, "nothing about time is written: it is derived from the status changes");
});

// The dashboard is a panel reply, capped at 1 MiB by Orca. A heartbeat per minute for a
// long run must not push it over: the ticket carries no per-event list at all.
test("a long run's dashboard stays inside Orca's 1 MiB reply budget", () => {
  const count = 40_000;
  const lines: Line[] = [start, working("T01", 120)];
  for (let minute = 1; minute <= count; minute++) lines.push({ type: "ticket.update", ts: at(minute), id: "T01", status: "working" });
  const { dashboard } = reduce(lines, count);
  // The reply the panel would actually receive, through the transport guard.
  const reply = orcaReply(JSON.parse(JSON.stringify(dashboard)));
  assert.equal(reply.tickets.length, 1, "the whole dashboard fits, not a failure the panel can't show");
  assert.equal(ticketTime(reply.tickets[0], now(count)).activeMin, count, "and it has been working for all of it");
});
