import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { throwawayHome } from "../test-support/home.ts";
import { progressTools } from "./mcp-tools.ts";
import { readProgress } from "./progress-file.ts";
import { findStore } from "./store.ts";

const cli = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));

test("the built CLI documents mcp without starting a server", () => {
  const help = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 5000 });
  assert.match(help("--help"), /\n  mcp\n/);
  assert.match(help("help", "mcp"), /stdio/);
  assert.equal(help("help", "mcp"), help("mcp", "--help"));
});

test("MCP writes to the coordinator as the worker, with only JSON-RPC on stdout", { timeout: 20000 }, async (t) => {
  const home = await throwawayHome(t);
  const dashboard = join(home, "dashboard");
  const cwd = join(home, "worker");
  await mkdir(join(dashboard, ".git"), { recursive: true });
  await mkdir(cwd);
  const child = spawn(process.execPath, [cli, "mcp"], {
    cwd, env: { HOME: home, PATH: process.env.PATH, ORCA_TERMINAL_HANDLE: "term_test", ORCA_WORKSPACE_ID: "worker", ORCA_WORKSPACE_ROOT: cwd },
  });
  const lines = createInterface({ input: child.stdout });
  const output = lines[Symbol.asyncIterator]();
  let errors = "";
  child.stderr.on("data", (chunk) => { errors += chunk; });
  t.after(() => { lines.close(); child.kill(); });
  let id = 0;
  async function request(method: string, params: object) {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n");
    const line = await output.next();
    assert.ok(!line.done, errors || "MCP server closed before replying");
    const response = JSON.parse(line.value);
    assert.equal(response.id, id, line.value);
    assert.equal(response.jsonrpc, "2.0");
    assert.ok(!response.error, line.value);
    return response.result;
  }
  const init = await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.ok(init.capabilities.tools);
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const list = await request("tools/list", {});
  assert.deepEqual(list.tools.map((tool: { name: string }) => tool.name).sort(), progressTools.map((tool) => tool.name).sort());
  async function call(name: string, fields: object, failure = false) {
    const result = await request("tools/call", { name, arguments: { ...fields, dashboard } });
    assert.equal(Boolean(result.isError), failure, JSON.stringify(result));
    return result.content[0].text;
  }
  await call("progress_start", { title: "Test" });
  await call("progress_ticket_add", { title: "--dash", points: 3 });
  await call("progress_ticket_claim", { id: "T01", stage: "Build" });
  await call("progress_finish", { outcome: "too early" }, true);
  await call("fishbone_progress", { args: ["uninstall"] }, true);
  assert.match(await call("progress_show", {}), /--dash/);
  const [ticket] = (await readProgress(findStore(dashboard).directory)).dashboard.tickets;
  assert.equal(ticket?.owner?.terminalId, "term_test");
  assert.equal(ticket?.owner?.path, cwd);
  assert.equal(ticket?.points, 3);
  assert.equal((await readProgress(findStore(cwd).directory)).configured, false);
  const closed = once(child, "close");
  child.stdin.end();
  assert.deepEqual(await closed, [0, null], errors || "MCP must exit cleanly on stdin EOF");
});
