// #172: a task is numbered from its id by the panel, and a title carries no
// numbering of its own: one shared rule strips a leading self-number from old
// logs and from new ones, and never strips a number that is part of the title.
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

test("every self-number form is stripped, whatever the separator and case", () => {
  for (const title of [
    "Task 03: Login screen",
    "task 03: Login screen",
    "Ticket 03: Login screen",
    "Ticket 03 – Login screen",
    "Ticket 03 — Login screen",
    "Ticket 03 - Login screen",
    "T03: Login screen",
    "T03 - Login screen",
    "t03 – Login screen",
    "#3: Login screen",
    "03. Login screen",
  ]) {
    assert.equal(stripSelfNumber(title), "Login screen", title);
  }
});

test("a number that is part of the title stays, and so does a title that would be left empty", () => {
  assert.equal(stripSelfNumber("E4 – reader appearance"), "E4 – reader appearance");
  assert.equal(stripSelfNumber("2FA: setup"), "2FA: setup");
  assert.equal(stripSelfNumber("Task 3-4 plan"), "Task 3-4 plan");
  assert.equal(stripSelfNumber("Plan 2: Phase one"), "Plan 2: Phase one");
  assert.equal(stripSelfNumber("Ticket 03:"), "Ticket 03:");
  assert.equal(stripSelfNumber("Login screen"), "Login screen");
});

test("the item word is always Task", () => {
  assert.equal(ITEM_LABEL, "Task");
});
