// #172 review: every place a ticket is named shows its panel name, "Task NN: <title>"
// or "Task NN" for a wait, so the dashboard, show and the recap read the same.
import assert from "node:assert/strict";
import test from "node:test";
import { headlineText, parseProgress, reduceProgress } from "../shared/dashboard.ts";
import { dashboardText, recapText } from "../shared/show.ts";

const at = (minute: number) => new Date(Date.parse("2026-11-20T10:00:00.000Z") + minute * 60_000).toISOString();
const line = (minute: number, body: Record<string, unknown>) => JSON.stringify({ v: 1, ts: at(minute), ...body });

function dashboardOf(lines: string[], nowMinute: number) {
  return reduceProgress(parseProgress(lines.join("\n") + "\n"), new Date(at(nowMinute))).dashboard;
}

test("a blocker and a quiet working ticket are named Task NN: <title> on the dashboard", () => {
  const dashboard = dashboardOf(
    [
      line(0, { type: "run.start", title: "Job" }),
      line(1, { type: "ticket.add", id: "T01", title: "Ticket 01: Login", estimateMin: 5, status: "working" }),
      line(2, { type: "ticket.add", id: "T02", title: "Export", estimateMin: 5, status: "blocked" }),
    ],
    60,
  );
  const blocked = dashboard.stuck.find((item) => item.kind === "blocked");
  assert.equal(blocked?.title, "Task 02: Export");
  assert.equal(dashboard.reporting[0]?.title, "Task 01: Login");
});

test("show names a waiting task by its number, and lists each task by its panel name", () => {
  const dashboard = dashboardOf(
    [
      line(0, { type: "run.start", title: "Job" }),
      line(1, { type: "ticket.add", id: "T01", title: "Login", estimateMin: 30 }),
      line(2, { type: "ticket.add", id: "T02", title: "Export", estimateMin: 30, waitsFor: "T01" }),
    ],
    5,
  );
  const text = dashboardText(dashboard, Date.parse(at(5)));
  assert.match(text, /T02 {2}Waiting for Task 01/);
  assert.match(text, /T01 {2}.*Login$/m);
  assert.match(text, /T02 {2}.*Export$/m);
  assert.doesNotMatch(text, /Task 0[12]: /, "the id is printed once, never followed by its own Task NN");
});

test("the recap names a blocker once, by its panel name", () => {
  const dashboard = dashboardOf(
    [
      line(0, { type: "run.start", title: "Job" }),
      line(1, { type: "ticket.add", id: "T01", title: "Ticket 01: Login", estimateMin: 30, status: "blocked" }),
    ],
    5,
  );
  const text = recapText({ dashboard, nowMs: Date.parse(at(5)), workspace: "/repo" });
  assert.match(text, /^- Task 01: Login — blocked/m);
  assert.doesNotMatch(text, /T01 Task 01/);
  assert.equal(headlineText(dashboard).includes("stuck"), true);
});
