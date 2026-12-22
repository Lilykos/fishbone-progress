import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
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

async function connect(t: TestContext, home: string, env: NodeJS.ProcessEnv) {
  const dashboard = join(home, "dashboard");
  const cwd = join(home, "worker");
  await mkdir(join(dashboard, ".git"), { recursive: true });
  await mkdir(cwd);
  const child = spawn(process.execPath, [cli, "mcp"], {
    cwd, env: { HOME: home, PATH: process.env.PATH, ...env },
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
  async function close() {
    const closed = once(child, "close");
    child.stdin.end();
    assert.deepEqual(await closed, [0, null], errors || "MCP must exit cleanly on stdin EOF");
  }
  return { call, close, cwd, dashboard };
}

test("MCP writes to the coordinator as the worker, with only JSON-RPC on stdout", { timeout: 20000 }, async (t) => {
  const home = await throwawayHome(t);
  const { call, close, cwd, dashboard } = await connect(t, home, {
    ORCA_TERMINAL_HANDLE: "term_test", ORCA_WORKSPACE_ID: "worker", ORCA_WORKSPACE_ROOT: join(home, "worker"),
  });
  await call("progress_start", { title: "Test" });
  await call("progress_ticket_add", { title: "--dash", points: 3 });
  await call("progress_ticket_claim", { id: "T01", stage: "Build" });
  await call("progress_finish", { outcome: "too early" }, true);
  await call("fishbone_progress", { args: ["uninstall"] }, true);
  assert.match(await call("progress_show", {}), /--dash/);
  const [ticket] = (await readProgress(findStore(dashboard).directory)).dashboard.tickets;
  assert.equal(ticket?.owner?.terminalId, "term_test");
  assert.equal(ticket?.owner?.workspaceId, "worker");
  assert.equal(ticket?.owner?.path, cwd);
  assert.equal(ticket?.points, 3);
  assert.equal((await readProgress(findStore(cwd).directory)).configured, false);
  await close();
});

test("MCP can claim with the caller's Orca session when Codex strips the server environment", async (t) => {
  const home = await throwawayHome(t);
  const orca = join(home, "orca");
  const session = "8d6cf387-04d2-48ba-a221-95df5f045de2";
  const { call, close, cwd, dashboard } = await connect(t, home, { ORCA_CLI_COMMAND: orca });
  await writeFile(orca, `#!/usr/bin/env node
const [command, verb, id, format] = process.argv.slice(2);
if (command !== "agent" || verb !== "show" || format !== "--json") process.exit(1);
const path = id === "${session}" ? ${JSON.stringify(cwd)} : "/other";
console.log(JSON.stringify({ result: { orcaSessionId: id, places: [{ worktreeId: "repo::" + path, agent: "codex", hostId: "local" }] } }));
`, { mode: 0o755 });
  await call("progress_start", { title: "Test" });
  await call("progress_ticket_add", { title: "One", points: 1 });
  await call("progress_ticket_add", { title: "Two", points: 2 });
  await call("progress_ticket_claim", { id: "T01", stage: "Build", orcaSessionId: "orca_session_id:" + session });
  // A shared server must never carry an earlier caller's identity to the next request.
  assert.match(await call("progress_ticket_claim", { id: "T02" }, true), /orcaSessionId/);
  await call("progress_ticket_claim", { id: "T02", orcaSessionId: "--help" }, true);
  await call("progress_ticket_claim", { id: "T02", orcaSessionId: "e62ea3a0-b46b-48c6-8a09-e866b51263af" }, true);
  const [one, two] = (await readProgress(findStore(dashboard).directory)).dashboard.tickets;
  assert.equal(one?.owner?.agentId, session);
  assert.equal(one?.owner?.agentKind, "codex");
  assert.equal(one?.owner?.path, cwd);
  assert.equal(one?.status, "working");
  assert.equal(one?.stage, "Build");
  assert.equal(two?.owner, undefined);
  await close();
});
