// #172: a task is numbered from its id by the panel, and a title carries no
// numbering of its own: one shared rule strips a clearly self-numbering prefix
// from old logs and from new ones, and never strips an issue or a real number.
import assert from "node:assert/strict";
import test from "node:test";
import { ITEM_LABEL, stripSelfNumber, taskLabel, taskTitle } from "./task.ts";

test("a task reads Task NN from its id, two digits or more", () => {
  assert.equal(taskLabel("T01"), "Task 01");
  assert.equal(taskLabel("T12"), "Task 12");
  assert.equal(taskLabel("T105"), "Task 105");
  assert.equal(taskTitle({ id: "T03", title: "Login" }), "Task 03: Login");
  assert.equal(taskTitle({ id: "T03", title: "Ticket 03: Login" }), "Task 03: Login", "an old self-number is not shown twice");
});

test("a clearly self-numbering prefix is stripped, whatever the separator and case", () => {
  for (const title of [
    "Task 03: Login screen",
    "task 03: Login screen",
    "Task #03: Login screen",
    "Ticket 03: Login screen",
    "Ticket 03 – Login screen",
    "Ticket 03 — Login screen",
    "Ticket 03 - Login screen",
    "T03: Login screen",
    "T03 - Login screen",
    "t03 – Login screen",
  ]) {
    assert.equal(stripSelfNumber(title), "Login screen", title);
  }
});

test("issue numbers, real numbers and bare numbers stay whole", () => {
  for (const title of [
    "#172: fix",
    "#172 - fix login",
    "#3: Login screen",
    "03. Login screen",
    "2024. Year plan",
    "Task 3 - 4 plan",
    "T3 - 4 things",
    "Task 3-4 plan",
    "Plan 2: Phase one",
    "E4 – reader appearance",
    "2FA: setup",
    "Ticket 03:",
    "Login screen",
  ]) {
    assert.equal(stripSelfNumber(title), title, title);
  }
});

test("the item word is always Task", () => {
  assert.equal(ITEM_LABEL, "Task");
});
