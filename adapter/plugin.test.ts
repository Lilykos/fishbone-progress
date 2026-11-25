import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { callPluginRpc, defineRpc, defineSettings } from "@getpaseo/plugin";
import { questionSettings } from "../shared/settings.ts";
import { DEFAULT_QUESTION_MODE } from "../shared/question-modes.ts";

const ping = defineRpc({ name: "spike.ping", input: z.object({ n: z.number() }), output: z.object({ n: z.number() }) });

test("defineRpc keeps the contract and trims its name", () => {
  const contract = defineRpc({ name: " progress.get ", input: z.object({}), output: z.object({}) });
  assert.equal(contract.name, "progress.get");
});

test("defineRpc refuses a name Orca's request names would not carry", () => {
  assert.throws(() => defineRpc({ name: "Progress Get", input: z.object({}), output: z.object({}) }), /Invalid plugin RPC method/);
});

test("callPluginRpc rejects invalid input before invoking", async () => {
  let invoked = false;
  await assert.rejects(callPluginRpc(ping, async () => ((invoked = true), { n: 1 }), { n: "x" } as never));
  assert.equal(invoked, false);
});

test("callPluginRpc invokes the contract's name with parsed input and returns parsed output", async () => {
  const calls: unknown[] = [];
  const result = await callPluginRpc(ping, async (name, input) => (calls.push([name, input]), { n: 2, extra: true }), { n: 1 });
  assert.deepEqual(calls, [["spike.ping", { n: 1 }]]);
  assert.deepEqual(result, { n: 2 });
});

test("callPluginRpc rejects output that breaks the contract", async () => {
  await assert.rejects(callPluginRpc(ping, async () => ({ n: "two" }), { n: 1 }));
});

test("defineSettings keeps the schema and its defaults", () => {
  assert.deepEqual(questionSettings.schema.parse({}), { mode: DEFAULT_QUESTION_MODE });
  assert.equal(questionSettings.id, "questions");
});

test("defineSettings refuses a bad id, a non-host scope and a bad version", () => {
  const schema = z.object({});
  assert.throws(() => defineSettings({ id: "Bad Id", scope: "host", version: 1, schema }), /Invalid settings ID/);
  assert.throws(() => defineSettings({ id: "ok", scope: "user" as "host", version: 1, schema }), /host-scoped/);
  assert.throws(() => defineSettings({ id: "ok", scope: "host", version: 0, schema }), /Invalid settings version/);
});
