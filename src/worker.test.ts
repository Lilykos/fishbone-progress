import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
// The bundle Orca runs (npm test builds it first): upstream imports without extensions, as Paseo bundles it.
import activate, { deactivate } from "../dist/worker.mjs";

test("the worker starts upstream's server and answers every upstream RPC", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await mkdtemp(join(tmpdir(), "orca-progress-home-"));
  t.after(() => (process.env.HOME = previous));
  const handled: string[] = [];
  const commands: string[] = [];
  activate({
    commands: { register: (id: string) => (commands.push(id), { dispose() {} }) },
    panels: { handle: (name: string) => (handled.push(name), { dispose() {} }) },
    host: { call: async () => ({ workspaces: [] }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  await deactivate();
  assert.deepEqual(commands, ["progress.open"], "Open Progress in the command palette");
  assert.deepEqual(handled.sort(), [
    "adapter.agent",
    "adapter.open-agent",
    "adapter.workspace",
    "adapter.workspaces",
    "progress.attention",
    "progress.deliverable.open",
    "progress.deliverable.piece",
    "progress.deliverable.preview",
    "progress.folders.list",
    "progress.get",
    "progress.history.set",
    "progress.host.can-open",
    "progress.launcher.install",
    "progress.launcher.status",
    "progress.panel.opened",
    "progress.skill.install",
    "progress.skill.read",
    "progress.skill.status",
    "progress.tools.status",
    "progress.whats-new.dismiss",
    "progress.whats-new.get",
  ]);
});

// The hook Orca runs before it starts an agent CLI, as the worker registers it.
async function launchHook(workspaces: { id: string; path: string; hostId: string | null }[]) {
  let hook: ((event: unknown, next: (event?: unknown) => unknown) => unknown) | undefined;
  activate({
    panels: { handle: () => ({ dispose() {} }) },
    host: { call: async () => ({ workspaces }) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    hooks: { on: (name: string, handler: typeof hook) => (name === "agent.launch.before" && (hook = handler), { dispose() {} }) },
    log: () => {},
  } as never);
  await deactivate();
  assert.ok(hook, "the worker hooks agent launches");
  return (event: Record<string, unknown>) => hook!(event, (next) => ({ kind: "continue", event: next ?? event }));
}

const launch = { agent: "claude", workspaceKind: "worktree", command: "claude", env: { KEEP: "1" } };

test("an agent Orca starts in a workspace learns that workspace, so a subagent's checkout records there", async () => {
  const fire = await launchHook([{ id: "w1", path: "/repo/main", hostId: "local" }]);
  assert.deepEqual(await fire({ ...launch, workspaceId: "w1" }), {
    kind: "continue",
    event: { ...launch, workspaceId: "w1", env: { KEEP: "1", ORCA_PROGRESS_AGENT_CWD: "/repo/main" } },
  });
});

test("an agent outside a known local workspace starts unchanged", async () => {
  const fire = await launchHook([{ id: "r1", path: "/srv/repo", hostId: "ssh:box" }]);
  for (const workspaceId of [null, "r1", "missing"]) {
    const result = (await fire({ ...launch, workspaceId })) as { event?: { env: unknown } } | undefined;
    assert.ok(result === undefined || JSON.stringify(result.event?.env) === JSON.stringify(launch.env), `workspace ${workspaceId}`);
  }
});
