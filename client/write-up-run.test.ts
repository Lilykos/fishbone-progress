import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { EMPTY_DASHBOARD } from "../shared/dashboard.ts";
import { ProgressLanguageProvider } from "./language.tsx";
import { TicketStoryView } from "./ticket-dialog.tsx";

const delay = () => new Promise((resolve) => setTimeout(resolve, 30));

test("ticket story pins a pending source excerpt and cache to its run", async () => {
  const calls: any[] = [];
  let release!: (value: unknown) => void;
  (globalThis as any).orca = { plugin: { request: (name: string, input: any) => {
    if (name === "progress.deliverable.preview") {
      calls.push(input);
      if (input.runId === 1) return new Promise((resolve) => { release = resolve; });
      return Promise.resolve({ kind: "text", path: "/w/verified.txt", text: `run ${input.runId}`, bytes: 5, truncated: false });
    }
    return Promise.resolve({});
  } }, host: { call: async () => undefined }, settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) }, on: () => ({ dispose() {} }) };
  const ticket: any = { id: "T01", title: "Ticket", status: "not_started", estimateMin: 30, source: { path: "spec.txt" }, history: [], awake: [] };
  const dashboard = { ...EMPTY_DASHBOARD, tickets: [ticket] };
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = async (runId: number) => {
    await act(async () => { root.render(h(QueryClientProvider, { client }, h(ProgressLanguageProvider, null, h(TicketStoryView, { colors: orcaTheme.colors, dashboard, ticket, now: Date.now(), liveness: "paused", compact: false, context: { workspaceId: "w", workspaceDirectory: "/w", runId }, onOpenAttachment() {}, onOpenQuestion() {} })))); await delay(); });
    await act(delay);
  };
  try {
    await render(1); await render(2);
    assert.match(container.textContent ?? "", /run 2/);
    await act(async () => { release({ kind: "text", path: "/w/verified.txt", text: "old pending", bytes: 11, truncated: false }); await delay(); });
    assert.doesNotMatch(container.textContent ?? "", /old pending/);
    assert.deepEqual(calls.map(({ runId, ref }) => [runId, ref]), [[1, "T01.source"], [2, "T01.source"]]);
    await render(1);
    assert.match(container.textContent ?? "", /old pending/);
  } finally { await act(async () => root.unmount()); client.clear(); container.remove(); }
});
