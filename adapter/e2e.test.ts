// The whole port, headless: the orca-progress command writes a run, the bundled
// worker serves it, and upstream's index.client.tsx draws it through the host.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { act } from "react";
import { runCli } from "../server/cli.ts";
import activate, { deactivate } from "../dist/worker.mjs";
import { mountClient } from "./host.tsx";
import contribute from "../index.client.tsx";
import { orcaReply } from "../test-support/orca-transport.ts";

const WORKSPACE = "identity:wt2:local:e2e";

test("a run recorded with the command shows on upstream's dashboard in the Orca panel", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-e2e-home-"));
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await mkdtemp(join(tmpdir(), "orca-progress-e2e-")));
  execFileSync("git", ["init", "-q", root]);
  const cli = (...argv: string[]) => runCli(argv, { cwd: root, out: () => {} });
  await cli("start", "Port Paseo Progress to Orca");
  await cli("ticket", "add", "Ticket 01: Vendor upstream", "--estimate", "30");
  await cli("ticket", "add", "Ticket 02: Draw the panel", "--estimate", "60");
  await cli("ticket", "update", "T01", "--status", "done");
  await cli("ticket", "update", "T02", "--status", "working", "--stage", "Review");
  await cli("ticker", "set", "Checking the panel in Orca");
  await cli("question", "ask", "Repo visibility", "Should the repo be public?", "--option", "A=Public | Others can install it", "--option", "B=Private | Only you", "--recommend", "A");

  // The worker, as Orca runs it, with this one workspace on this computer.
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree", name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" } };
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string) => (method === "workspace.list" ? { workspaces: [row] } : method === "agents.list" ? { agents: [] } : { sessions: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());

  // The panel's `orca`, wired to that worker the way plugin.request is.
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" })) },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));

  const text = async () => {
    for (let wait = 0; wait < 60 && !/Port Paseo Progress to Orca/.test(element.textContent ?? ""); wait++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    }
    return element.textContent ?? "";
  };
  const shown = await text();
  assert.match(shown, /Port Paseo Progress to Orca/);
  assert.match(shown, /Checking the panel in Orca/, "the now line");
  assert.match(shown, /Ticket 02/);
  assert.match(shown, /1 of 2 tickets done, 1 question waiting for you/, "the headline");
  assert.match(shown, /Q1Should the repo be public\?Waiting for you/, "the open question");
  assert.match(shown, /1 question/, "the attention pill in the strip");

  // Save to repo: the folder picker lists the repo's folders, and Use <folder>
  // starts saving the run history there.
  await mkdir(join(root, "docs"));
  const press = async (label: RegExp) => {
    let button: HTMLElement | undefined;
    for (let wait = 0; wait < 40 && !button; wait++) {
      button = [...document.querySelectorAll<HTMLElement>("[role=button]")].find((element) => label.test(element.textContent ?? ""));
      if (!button) await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    }
    assert.ok(button, `a button ${label} shows`);
    await act(async () => void button.click());
  };
  await press(/^Save to repo…$/);
  await press(/^docs$/);
  await press(/^Use docs$/);
  let savedTo: unknown = null;
  for (let wait = 0; wait < 40 && !savedTo; wait++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    savedTo = ((await handlers.get("progress.get")!({ workspaceId: WORKSPACE, workspaceDirectory: "x" }, {})) as { savedTo?: string }).savedTo;
  }
  assert.equal(savedTo, "docs", "the run history is saved to docs");
});

// #17: a remote workspace says Progress isn't available there, and a workspace
// that disappears while its panel is open stops showing its old dashboard.
test("the panel for a remote workspace says so, and one whose workspace disappears drops its dashboard", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-e2e-home-"));
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await mkdtemp(join(tmpdir(), "orca-progress-e2e-")));
  execFileSync("git", ["init", "-q", root]);
  await runCli(["start", "Soon gone"], { cwd: root, out: () => {} });

  let rows: Record<string, unknown>[] = [{ id: WORKSPACE, kind: "worktree", name: "e2e", path: "/remote/repo", branch: "main", hostId: "ssh-box", status: { state: "working" } }];
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string) => (method === "workspace.list" ? { workspaces: rows } : method === "agents.list" ? { agents: [] } : { sessions: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" })) },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const waitFor = async (pattern: RegExp, tries = 80) => {
    for (let wait = 0; wait < tries && !pattern.test(element.textContent ?? ""); wait++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    }
    return element.textContent ?? "";
  };

  assert.match(await waitFor(/remote workspaces/), /Progress isn't available for remote workspaces yet/);

  rows = [{ id: WORKSPACE, kind: "worktree", name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" } }];
  await act(async () => void (await import("@tanstack/react-query")));
  // The panel polls; the local dashboard arrives, then the workspace goes away.
  assert.match(await waitFor(/Soon gone/), /Soon gone/);
  rows = [];
  const after = await waitFor(/isn't a workspace Orca knows/);
  assert.match(after, /This isn't a workspace Orca knows on this computer/);
  assert.doesNotMatch(after, /Soon gone/, "the old dashboard is gone");
});

// #60: the fake transport is the headless Orca boundary. An over-budget reply is
// refused there, the panel's real query retries, and the next (bounded) reply draws.
test("an over-budget panel reply is refused and the next poll recovers", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-e2e-home-"));
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await mkdtemp(join(tmpdir(), "orca-progress-e2e-")));
  execFileSync("git", ["init", "-q", root]);
  await runCli(["start", "Recovered run"], { cwd: root, out: () => {} });

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree", name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" } };
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string) => (method === "workspace.list" ? { workspaces: [row] } : method === "agents.list" ? { agents: [] } : { sessions: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());

  let dashboardRequests = 0;
  let refused = 0;
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => {
        const output = await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" });
        if (name === "progress.get") {
          dashboardRequests++;
          if (dashboardRequests === 1) {
            try {
              // The real reply plus one field over Orca's 1 MiB encoded limit: the
              // transport must refuse it before the panel ever sees the value.
              return orcaReply({ ...(output as Record<string, unknown>), ticker: "x".repeat(1024 * 1024) });
            } catch (error) {
              refused++;
              throw error;
            }
          }
        }
        return orcaReply(output);
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const waitFor = async (pattern: RegExp, tries = 100) => {
    for (let wait = 0; wait < tries && !pattern.test(element.textContent ?? ""); wait++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    }
    return element.textContent ?? "";
  };

  assert.match(await waitFor(/Recovered run/), /Recovered run/, "the retry after the refused reply draws the dashboard");
  assert.equal(refused, 1, "the transport refused the over-budget reply");
  assert.ok(dashboardRequests >= 2, `the panel retried (${dashboardRequests} progress.get requests)`);
});
