import assert from "node:assert/strict";
import test from "node:test";
import * as z from "zod";
import { progressTools } from "./mcp-tools.ts";

const byName = (name: string) => progressTools.find((tool) => tool.name === name)!;

test("the 12 tools expose strict, distinct input schemas", () => {
  assert.equal(new Set(progressTools.map((tool) => tool.name)).size, 12);
  for (const tool of progressTools) {
    const schema = z.toJSONSchema(tool.inputSchema);
    assert.equal(schema.additionalProperties, false, tool.name);
    assert.ok(schema.properties?.dashboard);
  }
  assert.throws(() => byName("progress_show").toArgs({ agentId: "another-session" }));
  assert.throws(() => byName("progress_ticket_add").toArgs({ title: "Test", points: 4 }));
});

test("dashed values stay data and CLI field names map once", () => {
  assert.deepEqual(byName("progress_ticket_add").toArgs({ title: "--nope", dashboard: "/tmp/a --help" }),
    ["ticket", "add", "--dashboard=/tmp/a --help", "--", "--nope"]);
  const update = byName("progress_ticket_update").toArgs({ id: "T02", waitsFor: "T01", note: "--help", points: 3 });
  assert.deepEqual(update, ["ticket", "update", "--points=3", "--waits-for=T01", "--note=--help", "--", "T02"]);
  const ask = byName("progress_question_ask").toArgs({
    title: "Plan", question: "Which?", ticket: "T01", recommend: "A", raisedBy: "Reviewer",
    options: [{ letter: "A", label: "Now", consequence: "Today" }, { letter: "B", label: "Later", consequence: "Tomorrow" }],
    files: [{ target: "draft.md", label: "Draft" }],
  });
  assert.ok(ask.includes("--raised-by=Reviewer"));
  assert.ok(ask.includes("--file=draft.md=Draft"));
  assert.deepEqual(ask.filter((arg) => arg.startsWith("--option=")), ["--option=A=Now | Today", "--option=B=Later | Tomorrow"]);
});

test("the generic tool only accepts dashboard operations and cannot hide setup commands behind global flags", () => {
  const tool = byName("fishbone_progress");
  for (const args of [
    ["install-launcher"], ["uninstall"], ["mcp"], ["shell"], ["--dashboard", "/tmp", "uninstall"],
    ["--dashboard=/tmp", "install-launcher"], ["show", "--dashboard=/tmp"], ["--json"], [],
  ]) assert.throws(() => tool.toArgs({ args }));
  assert.deepEqual(tool.toArgs({ args: ["recap"], dashboard: "/tmp/d" }), ["--dashboard=/tmp/d", "recap"]);
  assert.deepEqual(tool.toArgs({ args: ["stuck", "clear"] }), ["stuck", "clear"]);
});
