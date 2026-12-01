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

test("a still-working ticket keeps counting for as long as it stays working, and an hour of nothing recorded anywhere stops the clock (#229)", () => {
  const { dashboard } = reduce([start, working("T01", 120)], 200);
  const ticket = dashboard.tickets[0];
  assert.equal(ticketTime(ticket, now(29)).activeMin, 29);
  // Changed by #229: nothing was recorded in the run since minute 0, so from the first
  // minute over an hour (61) the open tail is left out. Exactly an hour still counts.
  assert.equal(ticketTime(ticket, now(60)).activeMin, 60, "exactly 60 minutes of silence is not yet a pause");
  assert.equal(ticketTime(ticket, now(90)).activeMin, 0, "was 90 before #229: the run has been silent over an hour, so the time since its last event is left out");
  assert.equal(ticketTime(ticket, now(200)).activeMin, 0, "and it does not keep accruing");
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
  assert.equal(formatWorkDone(120, 30), "worked 30m, estimated 2h", "while work remains, the time worked beside the estimate");
  assert.equal(formatMinutes(30), "30m");
  assert.equal(formatWorkDone(120, 100), "worked 1h 40m, estimated 2h", "while work remains, the time actually worked beside the estimate (owner request)");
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
  // Changed by #229: nothing at all was recorded in the run from minute 10 to 130, so that
  // 2h silence is a run-wide pause and is left out. It was "took 2h 10m" before. A quiet
  // worker while others keep recording still counts in full (see the 7-hour tests).
  assert.match(line, /took 10m, estimated 2h/, "only the 10 minutes before the run went quiet");
  assert.doesNotMatch(line, /elapsed/, "nothing differs, so nothing is said twice");
  assert.match(line, /100% of estimated work done, took 10m, estimated 2h/, "and the run's figure is the sum of the tickets'");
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

// #227: a finished task counts at least one minute, because nothing is finished in 0 minutes.
const atSec = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const doneAt = (id: string, seconds: number): Line => ({ type: "ticket.update", ts: atSec(seconds), id, status: "done" });
const workingAt = (id: string, seconds: number): Line => ({ type: "ticket.update", ts: atSec(seconds), id, status: "working" });
const addAt = (id: string, seconds: number, estimateMin: number): Line => ({ type: "ticket.add", ts: atSec(seconds), id, title: `${id}: Work`, estimateMin });
const doneTime = (lines: Line[], id: string) => {
  const { dashboard } = reduce(lines, 10);
  const ticket = dashboard.tickets.find((t: Ticket) => t.id === id)!;
  return ticketTime(ticket, now(10));
};

test("a finished task counts at least one minute: claimed and done 20 seconds later reads 1m", () => {
  const lines = [start, addAt("T01", 0, 30), workingAt("T01", 0), doneAt("T01", 20)];
  assert.equal(doneTime(lines, "T01").activeMin, 1);
});

test("a finished task marked done without ever working reads 1m (a decision ticket)", () => {
  const lines = [start, addAt("T01", 0, 30), doneAt("T01", 20)];
  assert.equal(doneTime(lines, "T01").activeMin, 1);
});

test("the floor does not round up: a task worked 90 seconds reads 1.5 minutes", () => {
  const lines = [start, addAt("T01", 0, 30), workingAt("T01", 0), doneAt("T01", 90)];
  assert.equal(doneTime(lines, "T01").activeMin, 1.5);
});

test("a reopened task worked 10 s then 20 s reads 1 minute: the floor applies to the total of its periods", () => {
  const lines = [start, addAt("T01", 0, 30), workingAt("T01", 0), doneAt("T01", 10), workingAt("T01", 100), doneAt("T01", 120)];
  assert.equal(doneTime(lines, "T01").activeMin, 1);
});

test("a skipped task is not raised to a minute and stays out of the run's worked total", () => {
  const lines = [start, addAt("T01", 0, 30), workingAt("T01", 0), { type: "ticket.update", ts: atSec(20), id: "T01", status: "skipped" }];
  const { dashboard } = reduce(lines, 10);
  const ticket = dashboard.tickets[0];
  assert.equal(ticketTime(ticket, now(10)).activeMin, 20 / 60, "its real time, under a minute, not the floor");
  assert.equal(workedMinutes(dashboard.tickets, now(10)), 0);
});

test("a working task under a minute still reads its real value", () => {
  const lines = [start, addAt("T01", 0, 30), workingAt("T01", 0)];
  const { dashboard } = reduce(lines, 0);
  const ticket = dashboard.tickets[0];
  const { activeMin } = ticketTime(ticket, T0 + 20 * 1000);
  assert.ok(Math.abs(activeMin - 20 / 60) < 1e-9, "20 seconds of work, not raised");
});

test("two finished tasks under a minute make the run's worked total 2 and the took figure follows", () => {
  const { dashboard } = reduce(
    [
      start,
      addAt("T01", 0, 30),
      addAt("T02", 0, 30),
      workingAt("T01", 0),
      workingAt("T02", 0),
      doneAt("T01", 20),
      doneAt("T02", 30),
    ],
    10,
  );
  assert.equal(workedMinutes(dashboard.tickets, now(10)), 2);
  assert.equal(dashboard.progress.tookMin, 2);
});

test("the suggested estimate counts every finished task at least a minute (#227): two 20-second tasks make a median of 1m", () => {
  const { dashboard } = reduce(
    [start, addAt("T01", 0, 30), addAt("T02", 0, 30), workingAt("T01", 0), workingAt("T02", 0), doneAt("T01", 20), doneAt("T02", 40)],
    10,
  );
  assert.deepEqual(suggestedEstimate(dashboard.tickets, now(10)), { minutes: 1, sample: 2 });
});

// #229: a pause that nothing was recorded through, anywhere in the run, is not work. A
// quiet gap is more than 60 minutes with no event of any kind in the current run; the time
// inside it is left out of every ticket that was working then, and so is the open tail
// after the run's last event while the run is not finished.
const claim = (id: string, minute: number): Line => add(id, 60, { ts: at(minute), status: "working" });
const added = (id: string, minute: number): Line => add(id, 60, { ts: at(minute) });
const work = (id: string, minute: number): Line => ({ type: "ticket.update", ts: at(minute), id, status: "working" });
const done = (id: string, minute: number): Line => ({ type: "ticket.update", ts: at(minute), id, status: "done" });
const stage = (id: string, minute: number, name = "Build"): Line => ({ type: "ticket.update", ts: at(minute), id, stage: name });
const timeOf = (lines: Line[], id: string, nowMinute: number) => {
  const { dashboard } = reduce(lines, nowMinute);
  const ticket = dashboard.tickets.find((candidate: Ticket) => candidate.id === id)!;
  return ticketTime(ticket, now(nowMinute)).activeMin;
};

test("a 7-hour silence that nothing else recorded is left out of the ticket working through it (Verbatim's Task 2)", () => {
  // Working at 0, a stage at 10, then nothing at all until it is done at 430.
  const lines = [start, claim("T01", 0), stage("T01", 10), done("T01", 430)];
  assert.equal(timeOf(lines, "T01", 430), 10, "only the 10 minutes before the silence");
});

test("the same silence is counted when another ticket recorded every 30 minutes meanwhile", () => {
  const lines: Line[] = [start, claim("T01", 0), added("T02", 0)];
  for (let minute = 30; minute <= 420; minute += 30) lines.push(stage("T02", minute, "Build"));
  lines.push(done("T01", 430));
  assert.equal(timeOf(lines, "T01", 430), 430, "a quiet worker while others record is still working");
});

test("a gap of exactly 60 minutes is not quiet: it is counted", () => {
  // Nothing recorded from 0 to 60 except the start; the ticket is still working at 60.
  const lines = [start, claim("T01", 0), added("T02", 60)];
  assert.equal(timeOf(lines, "T01", 60), 60);
});

test("a gap of 61 minutes is quiet: the ticket working through it counts nothing of it", () => {
  const lines = [start, claim("T01", 0), added("T02", 61)];
  assert.equal(timeOf(lines, "T01", 61), 0, "0 to 61 is left out entirely");
});

test("a gap that covers the start of a working span leaves that start out", () => {
  // Claimed at 0, then nothing at all until a second ticket is added at 100, and done at 150.
  const lines = [start, added("T02", 0), claim("T01", 0), added("T03", 100), done("T01", 150)];
  assert.equal(timeOf(lines, "T01", 150), 50, "only 100 to 150 counts");
});

test("a gap in the middle of a working span is left out, and the time before and after it counts", () => {
  // Working 0 to 10, quiet 10 to 100, working again 100 to 110.
  const lines = [start, claim("T01", 0), stage("T01", 10), added("T02", 100), done("T01", 110)];
  assert.equal(timeOf(lines, "T01", 110), 10 + 10, "0 to 10 and 100 to 110");
});

test("two quiet gaps are both left out", () => {
  // Working 0 to 10, quiet 10 to 100, recorded at 100 and 105, quiet 105 to 200, done at 210.
  const lines = [start, claim("T01", 0), stage("T01", 10), added("T02", 100), stage("T01", 105, "Verify"), stage("T02", 200), done("T01", 210)];
  assert.equal(timeOf(lines, "T01", 210), 10 + 5 + 10, "0 to 10, 100 to 105 and 200 to 210");
});

test("out-of-order timestamps: gaps are found on the sorted times, not the file order", () => {
  // The file lists 130 before 10, but the run was quiet only from 10 to 130.
  const lines: Line[] = [start, claim("T01", 0), stage("T01", 130, "Verify"), { type: "activity.add", ts: at(10), id: "A1", text: "Note", ticket: "T01" }, done("T01", 140)];
  assert.equal(timeOf(lines, "T01", 140), 10 + 10, "0 to 10 and 130 to 140");
});

test("a reopened ticket leaves out a quiet gap inside its second period", () => {
  // Period one 0 to 10; reopened at 20, quiet from 20 to 100, done at 110.
  const lines = [start, claim("T01", 0), done("T01", 10), work("T01", 20), added("T02", 100), done("T01", 110)];
  assert.equal(timeOf(lines, "T01", 110), 10 + 10, "each period counts; the quiet part of the second does not");
});

test("an open tail: a running run that has recorded nothing for over an hour stops the clock at its last event", () => {
  // Last event at 10, the run is still running; the time from 10 on is left out once it is over 60 minutes old.
  const lines = [start, claim("T01", 0), stage("T01", 10)];
  assert.equal(timeOf(lines, "T01", 70), 70, "at exactly 60 minutes since the last event, it still counts");
  assert.equal(timeOf(lines, "T01", 71), 10, "one minute later the time from the last event is left out");
  assert.equal(timeOf(lines, "T01", 500), 10, "and it does not keep accruing");
});

test("an open tail is not applied to a finished run: a run finished at 10 keeps its ticket's time as recorded", () => {
  // The run finished at 10 with T01 still working; there is no open tail to subtract.
  const lines = [start, claim("T01", 0), stage("T01", 10), { type: "run.finish", ts: at(10), outcome: "Stopped" }];
  assert.equal(timeOf(lines, "T01", 500), 500, "no tail: the working span runs to now, as before");
});

test("a single-event stream has no closed gap, and its open tail applies only after an hour", () => {
  // Only one event in the whole file: a ticket added as working at 0.
  const lines = [claim("T01", 0)];
  assert.equal(timeOf(lines, "T01", 30), 30);
  assert.equal(timeOf(lines, "T01", 90), 0, "over an hour since the only event: the open tail takes all of it");
});

test("the 1-minute minimum for a done task still applies after the quiet gaps are subtracted", () => {
  // Claimed at 0 and done at 100, with nothing recorded between: the whole span is a quiet gap.
  const lines = [start, added("T02", 0), claim("T01", 0), done("T01", 100)];
  assert.equal(timeOf(lines, "T01", 100), 1, "the gap wipes the time; the floor is applied after it");
});

test("a 59-minute silence is no quiet gap: the whole time counts", () => {
  const lines = [start, claim("T01", 0), added("T02", 59), done("T01", 60)];
  assert.equal(timeOf(lines, "T01", 60), 60);
});

test("the run's worked total follows the quiet gap for every started ticket", () => {
  // Events at 0, 5 and 300: the silence from 5 to 300 is quiet for both working tickets.
  const lines = [start, claim("T01", 0), added("T02", 0), claim("T02", 0), stage("T01", 5), done("T01", 300)];
  const { dashboard } = reduce(lines, 300);
  assert.equal(workedMinutes(dashboard.tickets, now(300)), 5 + 5, "T01 counts 0 to 5 and so does T02");
});

test("the stamp is small: closed gaps as pairs, and the run's last event while it is not finished", () => {
  const lines = [start, claim("T01", 0), stage("T01", 10), added("T02", 100), done("T01", 110)];
  const { dashboard } = reduce(lines, 110);
  const ticket = dashboard.tickets.find((candidate: Ticket) => candidate.id === "T01")!;
  assert.deepEqual(ticket.quietGaps, [[at(10), at(100)]]);
  assert.equal(ticket.runLastEventAt, at(110));
});
