import assert from "node:assert/strict";
import test from "node:test";
import type { ProgressSegment, Ticket } from "../shared/dashboard.ts";
import { barTooltip, barTooltipLeft, segmentSpokenLabel } from "./bar-tooltip.ts";
import { formatClientTimeOfDay } from "./i18n.ts";
import { startedAt } from "../shared/dashboard.ts";

// #237: a segment's tooltip is its ticket's task, points, stage and start, read from the
// same ticket the bar draws. The clock is the panel's own time-of-day format.
const STARTED = "2026-11-26T10:00:00.000Z";
const NOW_ISO = "2026-11-26T10:21:00.000Z";
const NOW = Date.parse(NOW_ISO);
const clock = formatClientTimeOfDay(STARTED, NOW);

function ticket(overrides: Partial<Ticket> & Pick<Ticket, "id" | "title" | "points" | "status">): Ticket {
  return { statusSince: STARTED, history: [], ...overrides } as Ticket;
}

const segmentOf = (t: Ticket): ProgressSegment => ({ id: t.id, points: t.points, status: t.status, waiting: Boolean(t.waitingFor) });

test("a working ticket with a stage shows its task, points and stage, and when it started", () => {
  const t = ticket({
    id: "T05",
    title: "Export the audit trail",
    points: 3,
    status: "working",
    stage: "Build",
    workingSince: STARTED,
    history: [{ at: STARTED, status: "working" }],
  });
  const tip = barTooltip(t, NOW);
  assert.deepEqual(tip, {
    title: "Task 05: Export the audit trail",
    meta: "3 points · Build",
    time: `Started ${clock}`,
    spoken: `Task 05: Export the audit trail, 3 points, Build, Started ${clock}`,
  });
});

test("a working ticket with no stage yet shows the word Working for its state", () => {
  const t = ticket({ id: "T02", title: "Plan", points: 2, status: "working", workingSince: STARTED, history: [{ at: STARTED, status: "working" }] });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "2 points · Working");
  assert.equal(tip?.time, `Started ${clock}`);
});

test("a task not started has no start line", () => {
  const t = ticket({ id: "T04", title: "Notarize", points: 5, status: "not_started" });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "5 points · Not started");
  assert.equal(tip?.time, undefined, "no third line");
  assert.equal(tip?.spoken, "Task 04: Notarize, 5 points, Not started");
});

test("a task waiting on another reads Waiting for it, and is not started", () => {
  const t = ticket({ id: "T06", title: "Ship", points: 2, status: "not_started", waitingFor: { id: "T01", title: "T01: Build" } });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "2 points · Waiting for Task 01");
  assert.equal(tip?.time, undefined);
});

test("a blocked task reads Blocked when it has no stage", () => {
  const t = ticket({ id: "T03", title: "Sign", points: 2, status: "blocked", workingSince: STARTED, history: [{ at: STARTED, status: "working" }, { at: NOW_ISO, status: "blocked" }] });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "2 points · Blocked");
  assert.equal(tip?.time, `Started ${clock}`, "a blocked task keeps its start");
});

test("a done task with no stage reads Done, and says how long it took beside its start", () => {
  const t = ticket({
    id: "T01",
    title: "Rebuild the export",
    points: 1,
    status: "done",
    workingSince: STARTED,
    history: [{ at: STARTED, status: "working" }, { at: NOW_ISO, status: "done" }],
  });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "1 point · Done", "a single point is singular");
  assert.equal(tip?.time, `Started ${clock} · Took 21m`);
  assert.equal(tip?.spoken, `Task 01: Rebuild the export, 1 point, Done, Started ${clock}, Took 21m`);
});

test("a done task that never started still says what it took", () => {
  const t = ticket({ id: "T07", title: "Decide", points: 1, status: "done" });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.time, "Took 1m", "a finished task counts at least one minute (#227)");
});

test("the title drops the number a title carries from before the panel numbered tasks", () => {
  const t = ticket({ id: "T08", title: "Task 08: Export", points: 2, status: "not_started" });
  assert.equal(barTooltip(t, NOW)?.title, "Task 08: Export");
});

test("a title with markup-like text stays as plain text", () => {
  const t = ticket({ id: "T09", title: "<b>bold</b> & <img src=x>", points: 2, status: "not_started" });
  assert.equal(barTooltip(t, NOW)?.title, "Task 09: <b>bold</b> & <img src=x>");
});

test("a segment whose ticket is missing has no tooltip and no crash, but still a spoken label", () => {
  const segment: ProgressSegment = { id: "T07", points: 2, status: "working" };
  assert.equal(barTooltip(undefined, NOW), null);
  assert.equal(segmentSpokenLabel(segment, undefined, NOW), "Task 07, 2 points");
});

test("the spoken label is the tooltip's text as one sentence, without the middle dot", () => {
  const t = ticket({ id: "T05", title: "Export", points: 3, status: "working", stage: "Build", workingSince: STARTED, history: [{ at: STARTED, status: "working" }] });
  assert.equal(segmentSpokenLabel(segmentOf(t), t, NOW), `Task 05: Export, 3 points, Build, Started ${clock}`);
});

test("the tooltip is clamped inside the bar at its first and last segment", () => {
  // A 240px tooltip over a 296px bar: centred on the first segment it would start at -100,
  // on the last one it would end at 336. Both are pulled back inside.
  assert.equal(barTooltipLeft(20, 296, 240), 0, "over the first segment: flush left");
  assert.equal(barTooltipLeft(280, 296, 240), 56, "over the last segment: flush right");
  assert.equal(barTooltipLeft(148, 296, 240), 28, "in the middle: centred");
  assert.equal(barTooltipLeft(40, 200, 240), 0, "a bar narrower than the tooltip: flush left");
});

// #237 review: a reopened ticket keeps its first start, and its time taken is every period
// worked (the one-minute floor applies to the total). The task dialog reads the same start.
const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 10, 26, hour, minute)).toISOString();
const now = Date.parse(at(12));
const dialogStarted = (t: Ticket) => formatClientTimeOfDay(startedAt(t) ?? "", now);

test("a reopened done ticket: Started is its first start, Took is every period worked", () => {
  const t = ticket({
    id: "T10",
    title: "Reopened",
    points: 2,
    status: "done",
    workingSince: at(11),
    history: [
      { at: at(10), status: "working" },
      { at: at(10, 20), status: "done" },
      { at: at(11), status: "working" },
      { at: at(11, 10), status: "done" },
    ],
  });
  const tip = barTooltip(t, now);
  assert.equal(tip?.time, `Started ${dialogStarted(t)} · Took 30m`, "the tooltip's start is the dialog's start");
  assert.equal(dialogStarted(t), formatClientTimeOfDay(at(10), now), "and that is the first start, not the resume");
});

test("a reopened done ticket whose periods total under a minute still reads 1m", () => {
  const t = ticket({
    id: "T11",
    title: "Quick reopen",
    points: 1,
    status: "done",
    history: [
      { at: at(10), status: "working" },
      { at: new Date(Date.parse(at(10)) + 10_000).toISOString(), status: "done" },
      { at: at(11), status: "working" },
      { at: new Date(Date.parse(at(11)) + 10_000).toISOString(), status: "done" },
    ],
  });
  assert.equal(barTooltip(t, now)?.time, `Started ${dialogStarted(t)} · Took 1m`, "20 seconds in all is one minute (#227)");
});

test("a working ticket that was blocked and resumed: Started is the first start", () => {
  const t = ticket({
    id: "T12",
    title: "Blocked once",
    points: 3,
    status: "working",
    workingSince: at(10, 30),
    history: [
      { at: at(10), status: "working" },
      { at: at(10, 10), status: "blocked" },
      { at: at(10, 30), status: "working" },
    ],
  });
  const tip = barTooltip(t, now);
  assert.equal(tip?.time, `Started ${dialogStarted(t)}`);
  assert.equal(dialogStarted(t), formatClientTimeOfDay(at(10), now), "the first start, not the resume at 10:30");
});

// #239: a finished task reads Done, not the stage it last had (a reviewer's claim sets
// Review and the done update keeps it). Line 2 shows the stage only while the ticket works.
test("a done task whose last stage was Review reads Done, not Review", () => {
  const t = ticket({
    id: "T13",
    title: "Reviewed",
    points: 1,
    status: "done",
    stage: "Review",
    workingSince: STARTED,
    history: [{ at: STARTED, status: "working" }, { at: NOW_ISO, status: "done" }],
  });
  const tip = barTooltip(t, NOW);
  assert.equal(tip?.meta, "1 point · Done");
  assert.equal(tip?.spoken, `Task 13: Reviewed, 1 point, Done, Started ${clock}, Took 21m`);
});

test("a blocked task reads Blocked, not the stage it had before it blocked", () => {
  const t = ticket({ id: "T14", title: "Stuck", points: 2, status: "blocked", stage: "Build", workingSince: STARTED, history: [{ at: STARTED, status: "working" }, { at: NOW_ISO, status: "blocked" }] });
  assert.equal(barTooltip(t, NOW)?.meta, "2 points · Blocked");
});

test("a waiting task names the task it waits for, even with a stage left over", () => {
  const t = ticket({ id: "T15", title: "Ship", points: 2, status: "not_started", stage: "Build", waitingFor: { id: "T01", title: "T01: Build" } });
  assert.equal(barTooltip(t, NOW)?.meta, "2 points · Waiting for Task 01");
});

test("a not-started task reads Not started, even with a stage left over", () => {
  const t = ticket({ id: "T16", title: "Later", points: 3, status: "not_started", stage: "Plan" });
  assert.equal(barTooltip(t, NOW)?.meta, "3 points · Not started");
});

test("a working task with a stage reads the stage, and one with no stage reads Working", () => {
  const withStage = ticket({ id: "T17", title: "Staged", points: 2, status: "working", stage: "Verify", workingSince: STARTED, history: [{ at: STARTED, status: "working" }] });
  const noStage = ticket({ id: "T18", title: "Bare", points: 2, status: "working", workingSince: STARTED, history: [{ at: STARTED, status: "working" }] });
  assert.equal(barTooltip(withStage, NOW)?.meta, "2 points · Verify");
  assert.equal(barTooltip(noStage, NOW)?.meta, "2 points · Working");
});

test("a quiet working task still reads its stage, and a waiting one names its task", () => {
  const quiet = ticket({ id: "T19", title: "Quiet", points: 1, status: "working", stage: "Build", workingSince: STARTED, history: [{ at: STARTED, status: "working" }] });
  assert.equal(barTooltip(quiet, NOW)?.meta, "1 point · Build");
});
