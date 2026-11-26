import assert from "node:assert/strict";
import test from "node:test";
import { orcaReply } from "./orca-transport.ts";

test("fake Orca replies round-trip JSON and include the output envelope in the 1 MiB budget", () => {
  assert.deepEqual(orcaReply({ text: "hello" }), { text: "hello" });
  assert.throws(() => orcaReply({ data: "x".repeat(1024 * 1024) }), /1 MiB/);
});
