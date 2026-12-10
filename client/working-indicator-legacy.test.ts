// #276: a value this build no longer offers, such as the removed `agent` style, reads as
// the spinner in the mounted panel. The Settings dropdown still opens with Spinner selected,
// instead of the section reporting the setting as invalid. A file of its own, because the
// panel's settings store binds to the first Orca stub a file mounts.
import { clearThemeVariables } from "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { openSettingsFromGear } from "../test-support/gear-test-support.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { settleUntil } from "../test-support/mount.tsx";
import { openListbox, optionTexts } from "../test-support/gear-test-support.ts";

const WORKSPACE = "identity:working-indicator:local";
const DIRECTORY = "/tmp/working-indicator-checkout";

function stubOrca(options: { tickets: unknown[]; agent: unknown; run: unknown; stored?: Record<string, unknown> }) {
  const writes: [string, unknown][] = [];
  // What Orca already holds, such as a value saved by an earlier build (#276).
  const settings: Record<string, unknown> = { ...options.stored };
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "working-indicator-checkout",
    title: null,
    status: "done",
  };
  const dashboard = {
    configured: true,
    dashboard: {
      run: options.run,
      updatedAt: "2026-11-27T12:00:00.000Z",
      stale: false,
      headline: [],
      stuck: [],
      reporting: [],
      questions: { open: [], answered: [] },
      deliverables: [],
      activity: [],
      ticker: null,
      progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
      tickets: options.tickets,
      issues: [],
    },
    panelOpened: true,
    file: "/tmp/home/.local/state/fishbone-progress/workspaces/x.jsonl",
    savedTo: null,
    inRepo: true,
    lastSave: null,
    root: DIRECTORY,
    version: "v1",
  };
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string) => {
        switch (name) {
          case "adapter.workspace":
            return workspace;
          case "adapter.agent":
            return options.agent;
          case "progress.get":
            return dashboard;
          case "adapter.workspaces":
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "working-indicator-checkout", status: "done" }];
          case "progress.attention":
            return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true };
          case "progress.whats-new.get":
            return null;
          case "progress.launcher.status":
            return { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true };
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] };
          case "progress.skill.read":
            return { markdown: "# fishbone-progress", description: "Record progress" };
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    // The panel's host, realistic (#90): scoped agents.list, no silent undefined
    // for a method Orca refuses. allowWorkerCalls because mounting the panel is
    // serving its request; its effects call the host outside any one handler.
    host: fakeOrcaHost({ workspaces: [{ id: WORKSPACE, kind: "worktree", name: "working-indicator-checkout", path: DIRECTORY }], focused: WORKSPACE, allowWorkerCalls: true }).host,
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => {
        writes.push([key, value]);
        settings[key] = value;
      },
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };
  return { writes };
}


for (const stored of ["agent"]) {
  test(`a stored working indicator of "${stored}" reads as the spinner in the row and the dropdown (#276)`, async () => {
    stubOrca({
      stored: { "display.workingIndicator": stored },
      run: {
        title: "Legacy run",
        itemLabel: "Ticket",
        startedAt: "2026-11-27T09:00:00.000Z",
        finished: { at: "2026-11-27T12:00:00.000Z", outcome: "Done" },
      },
      tickets: [
        {
          id: "T01",
          title: "T01: Legacy value",
          points: 2,
          status: "working",
          statusSince: "2026-11-27T09:00:00.000Z",
          workingSince: "2026-11-27T09:00:00.000Z",
          lastUpdateAt: "2026-11-27T11:55:00.000Z",
          owner: { agentId: "agent-live", claimed: true },
          history: [],
        },
      ],
      agent: { title: "Claude", agent: "claude", requiresAttention: false, attentionReason: null, status: "running" },
    });
    const element = document.createElement("div");
    document.body.append(element);
    let unmount!: () => void;
    await act(async () => void (unmount = mountClient(contribute, element)));
    await settleUntil(() => /Legacy value/.test(element.textContent ?? ""));
    await settleUntil(() => Boolean(element.querySelector('[data-testid="working-indicator-spinner"]')));
    assert.ok(element.querySelector('[data-testid="working-indicator-spinner"]'), "the row draws the spinner");
    assert.equal(element.querySelector(`[data-testid="working-indicator-${stored}"]`), null, "and never the stored value");

    await openSettingsFromGear(element);
    await settleUntil(() => /Working indicator/.test(document.body.textContent ?? ""));
    const options = await openListbox(document.body, "Working indicator");
    assert.ok(options.length, "the dropdown still opens");
    assert.equal(optionTexts(options).selected, "Spinner", "and shows Spinner as the selected style");
    await act(async () => void unmount());
  });
}
