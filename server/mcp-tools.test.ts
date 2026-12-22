import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { z } from "zod";
import { progressTools } from "./mcp-tools.ts";
import { runCli } from "./cli.ts";

const byName = (name: string) => progressTools.find((tool) => tool.name === name)!;
test("tool schemas are strict Zod objects with JSON Schema support", () => {
  for (const tool of progressTools) {
    assert.ok(tool.inputSchema instanceof z.ZodObject);
    assert.doesNotThrow(() => z.toJSONSchema(tool.inputSchema));
    assert.throws(() => tool.inputSchema.parse({ unexpected: true }));
  }
});

test("argv keeps dashed positionals safe and dashboard path in a flag value", async () => {
  const tool = byName("progress_ticket_add");
  const args = tool.toArgs({ title: "--nope", estimateMinutes: 10, dashboard: "/tmp/a --help" });
  assert.deepEqual(args, ["ticket", "add", "--estimate=10", "--dashboard=/tmp/a --help", "--", "--nope"]);
  const dir = await mkdtemp(join(tmpdir(), "mcp-tools-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const output: string[] = [];
    assert.equal(await runCli(["start", "Fixture"], { cwd: dir, out: (line) => output.push(line) }), 0);
    const actualArgs = tool.toArgs({ title: "--nope", estimateMinutes: 10, dashboard: dir });
    assert.equal(await runCli(actualArgs, { cwd: dir, out: (line) => output.push(line) }), 0, output.join("\n"));
    assert.match(output.join("\n"), /Added|Ticket/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("generic tool accepts only dashboard command roots and rejects global flags", () => {
  const tool = byName("fishbone_progress");
  for (const args of [["install-launcher"], ["uninstall"], ["mcp"], ["shell"], ["--dashboard", "/tmp"], ["--json"]]) {
    assert.throws(() => tool.toArgs({ args }));
  }
  assert.deepEqual(tool.toArgs({ args: ["recap"], dashboard: "/tmp/d" }), ["recap", "--dashboard=/tmp/d"]);
});
