import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import { MAX_PAGE_BYTES, ORCA_REPLY_LIMIT_BYTES, REPLY_BUDGET_BYTES, replyBytes } from "../shared/page.ts";
import type { DashboardResult } from "../shared/rpc.ts";
import { boundReply } from "./dashboard.ts";
import { RUN_REPLY_BYTES } from "./progress-file.ts";
import { ORCA_REPLY_BYTES } from "../test-support/orca-transport.ts";

// #298: one budget, one measurer. The 900 KiB plugin budget sits under Orca's
// 1 MiB platform ceiling, and every production reply is measured the way
// Orca's transport encodes it: the `{ output: value }` envelope, in UTF-8.
test("one reply budget under the platform ceiling, and the fake transport models the ceiling", () => {
  assert.equal(MAX_PAGE_BYTES, REPLY_BUDGET_BYTES, "the page budget is the reply budget, not a second copy of it");
  assert.equal(RUN_REPLY_BYTES, REPLY_BUDGET_BYTES, "the dashboard budget is the reply budget, not a second copy of it");
  assert.ok(REPLY_BUDGET_BYTES < ORCA_REPLY_LIMIT_BYTES, "the plugin budget leaves headroom under Orca's ceiling");
  assert.equal(ORCA_REPLY_BYTES, ORCA_REPLY_LIMIT_BYTES, "the fake transport's limit is the platform constant, so it cannot drift from it");
});

test("replyBytes counts the envelope Orca will encode, in UTF-8 bytes", () => {
  const value = { text: "héllo 字", list: [1, null, true] };
  assert.equal(replyBytes(value), Buffer.byteLength(JSON.stringify({ output: value }), "utf8"));
  assert.ok(replyBytes(value) > Buffer.byteLength(JSON.stringify(value), "utf8"), "the envelope overhead is counted");
});

test("a payload at the budget fits and one byte over does not", () => {
  const overhead = replyBytes("");
  const exact = "x".repeat(REPLY_BUDGET_BYTES - overhead);
  assert.equal(replyBytes(exact), REPLY_BUDGET_BYTES, "the boundary payload fills the budget exactly");
  assert.ok(replyBytes(exact) <= REPLY_BUDGET_BYTES, "exactly at the budget is accepted");
  assert.equal(replyBytes(exact.slice(0, -1)), REPLY_BUDGET_BYTES - 1, "one under the budget");
  assert.equal(replyBytes(`${exact}x`), REPLY_BUDGET_BYTES + 1, "one over the budget");
  assert.ok(replyBytes(`${exact}x`) > REPLY_BUDGET_BYTES, "one over is refused by the same comparison the handlers use");
});

// The production path: boundReply, the dashboard handlers' last resort, leaves
// a just-under reply untouched and cuts a just-over one, saying so.
test("boundReply passes a just-under reply through untouched and cuts a just-over one", () => {
  const item = "x".repeat(10);
  const perItem = replyBytes({ items: [item, item], trimmed: {} }) - replyBytes({ items: [item], trimmed: {} });
  const count = Math.floor((REPLY_BUDGET_BYTES - replyBytes({ items: [item], trimmed: {} })) / perItem) + 1;
  const under: { items: string[]; trimmed: NonNullable<DashboardResult["trimmed"]> } = { items: Array.from({ length: count }, () => item), trimmed: {} };
  assert.ok(replyBytes(under) <= REPLY_BUDGET_BYTES, "the fixture is just under the budget");
  assert.ok(REPLY_BUDGET_BYTES - replyBytes(under) < perItem, "and within one item of it");
  assert.equal(boundReply(under), under, "a reply that fits is returned as itself");

  const over: typeof under = { items: [...under.items, item], trimmed: {} };
  assert.ok(replyBytes(over) > REPLY_BUDGET_BYTES, "one more item puts the fixture just over");
  const cut = boundReply(over);
  assert.notEqual(cut, over, "an over-budget reply is cut, not returned whole");
  assert.equal(cut.trimmed?.items, true, "the cut is marked");
  assert.ok(replyBytes(cut) <= REPLY_BUDGET_BYTES, `the cut reply fits: ${replyBytes(cut)} bytes`);
});
