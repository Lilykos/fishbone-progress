// #172 review: the panel's own words for a wait name the task by its number,
// and a timeline step does too.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

test("a ticket dialog's wait reads Waits for Task NN, and a timeline step reads Waiting for Task NN", () => {
  const { messages, timelineLabel } = clientHarness(directory).load("client/i18n.ts");
  assert.equal(messages.waitingDetail("Task 01"), "Waits for Task 01");
  assert.equal(timelineLabel(messages, { kind: "waiting", id: "T01" }), "Waiting for Task 01");
});
