// The e2e panel checks wait for a state, not for a guessed number of sleeps
// (#101). These tests pin the two properties that make that safe: a wait ends at
// once when the state holds, and a wait that never holds says what it wanted and
// what it last saw instead of timing out with no evidence.
import assert from "node:assert/strict";
import test from "node:test";
import { waitFor } from "./wait.ts";

test("a wait ends at the first read that matches, without spending its timeout", async () => {
  let reads = 0;
  const started = Date.now();
  const value = await waitFor(
    () => (++reads >= 3 ? "ready" : "waiting"),
    (state) => state === "ready",
    "the state to change",
    { timeout: 5_000, step: 5 },
  );
  assert.equal(value, "ready");
  assert.equal(reads, 3, "it stops at the matching read");
  assert.ok(Date.now() - started < 1_000, "it does not sleep out a fixed budget after the state is reached");
});

test("a wait that never matches names the state and the last value it saw", async () => {
  await assert.rejects(
    waitFor(
      () => "the review strip",
      () => false,
      "the review strip to clear",
      { timeout: 50, step: 5 },
    ),
    /Timed out after 50ms waiting for the review strip to clear; last value: "the review strip"/,
  );
});
