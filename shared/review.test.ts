// Deliverable reviews (#53): the owner says whether what the agent produced is
// ready, reviewed, or needs changes. The log records each review additively, and
// a deliverable nobody reviewed yet reads as Ready to review, so every log
// written before this feature keeps loading unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import { parseProgress, reduceProgress, type Dashboard } from "./dashboard.ts";
import { MAX_REVIEW_COMMENT_CHARS } from "./events.ts";
import { dashboardText, recapText } from "./show.ts";

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const NOW = T0 + 60 * 60_000;

type Line = Record<string, unknown>;

function reduce(lines: Line[], now = NOW): Dashboard {
  const text = lines.map((line) => `${JSON.stringify({ v: 1, ...line })}\n`).join("");
  return reduceProgress(parseProgress(text), new Date(now)).dashboard;
}

const event = (type: string, ts: string, body: Line = {}): Line => ({ type, ts, ...body });

// A run with two deliverables: one the agent finished, one it is still working on.
const run = (): Line[] => [
  event("run.start", at(0), { title: "Review deliverables", subtitle: "Issue #53" }),
  event("ticket.add", at(0), { id: "T01", title: "Ticket 01: Panel", estimateMin: 60, status: "working", stage: "Build" }),
  event("deliverable.add", at(1), { id: "D1", title: "Panel screenshot", path: "shots/panel.png", ticket: "T01" }),
  event("deliverable.add", at(2), { id: "D2", title: "Handoff recap", path: "docs/recap.md" }),
];

const review = (id: string, state: string, comment?: string, ts = at(10)): Line =>
  event("deliverable.review", ts, { id, state, ...(comment ? { comment } : {}) });

test("a deliverable nobody reviewed yet is Ready to review, exactly as old logs read", () => {
  const dashboard = reduce(run());
  assert.deepEqual(
    dashboard.deliverables.map((deliverable) => [deliverable.id, deliverable.review]),
    [
      ["D2", undefined],
      ["D1", undefined],
    ],
  );
});

test("a review is durable on the deliverable it names, with the time it was recorded", () => {
  const dashboard = reduce([...run(), review("D1", "reviewed")]);
  const reviewed = dashboard.deliverables.find((deliverable) => deliverable.id === "D1")!;
  assert.deepEqual(reviewed.review, { state: "reviewed", at: at(10) });
  assert.equal(dashboard.deliverables.find((deliverable) => deliverable.id === "D2")!.review, undefined, "the other deliverable keeps its own state");
});

test("Changes requested keeps the short comment, and the latest review wins", () => {
  const first = reduce([...run(), review("D1", "reviewed")]);
  assert.equal(first.deliverables.find((deliverable) => deliverable.id === "D1")!.review!.state, "reviewed");
  const second = reduce([...run(), review("D1", "reviewed"), review("D1", "changes_requested", "The header still says Paseo", at(20))]);
  assert.deepEqual(second.deliverables.find((deliverable) => deliverable.id === "D1")!.review, {
    state: "changes_requested",
    comment: "The header still says Paseo",
    at: at(20),
  });
  const cleared = reduce([...run(), review("D1", "changes_requested", "Rename it"), review("D1", "reviewed", undefined, at(30))]);
  assert.deepEqual(cleared.deliverables.find((deliverable) => deliverable.id === "D1")!.review, { state: "reviewed", at: at(30) }, "a later Reviewed drops the earlier request");
});

test("the owner's review carries no session, so the panel can name who recorded it", () => {
  // The worker appends the owner's review without `by`; an agent session would be named there.
  const dashboard = reduce([...run(), review("D1", "reviewed")]);
  assert.equal(dashboard.deliverables.find((deliverable) => deliverable.id === "D1")!.review!.by, undefined, "not attributed to an agent");
  const fromSession = reduce([...run(), event("deliverable.review", at(10), { id: "D1", state: "reviewed", by: "s1" })]);
  assert.equal(fromSession.deliverables.find((deliverable) => deliverable.id === "D1")!.review!.by, "s1", "a named session is kept as it was written");
});

test("a review of a deliverable that isn't in the run is a file issue, and changes nothing else", () => {
  const dashboard = reduce([...run(), review("D9", "reviewed")]);
  assert.deepEqual(dashboard.issues.map((issue) => issue.reason), ["unknown deliverable D9"]);
  assert.deepEqual(
    dashboard.deliverables.map((deliverable) => deliverable.review),
    [undefined, undefined],
  );
});

test("a review is not work: it leaves the ticket, the headline and the liveness alone", () => {
  const before = reduce(run());
  const after = reduce([...run(), review("D1", "changes_requested", "Show the marker")]);
  assert.deepEqual(after.tickets, before.tickets, "no ticket status or stage moves");
  assert.deepEqual(after.headline, before.headline);
  assert.deepEqual(after.progress, before.progress);
});

test("`show` and the recap tell the agent what the owner asked for, so it can act on it", () => {
  const dashboard = reduce([...run(), review("D1", "changes_requested", "Use the Orca mark, not the Paseo one")]);
  const recap = recapText({ dashboard, nowMs: NOW, workspace: "/repo/worktree" });
  assert.match(recap, /D1 Panel screenshot: shots\/panel\.png \(T01\)/);
  assert.match(recap, /changes requested: Use the Orca mark, not the Paseo one/);
  const text = dashboardText(dashboard, NOW);
  assert.match(text, /D1 {2}Panel screenshot: shots\/panel\.png/);
  assert.match(text, /changes requested: Use the Orca mark, not the Paseo one/);
});

test("a reviewed deliverable says so in the agent's text, and a comment is clipped instead of blowing the budget", () => {
  const dashboard = reduce([...run(), review("D1", "reviewed"), review("D2", "changes_requested", "x".repeat(MAX_REVIEW_COMMENT_CHARS))]);
  const recap = recapText({ dashboard, nowMs: NOW, workspace: "/repo/worktree" });
  assert.match(recap, /D1 Panel screenshot: shots\/panel\.png \(T01\) — reviewed/);
  assert.ok(recap.length < 4 * 1024, "the recap keeps its budget");
  for (const line of recap.split("\n")) assert.ok(line.length < 400, `a clipped comment: ${line.slice(0, 40)}…`);
});
