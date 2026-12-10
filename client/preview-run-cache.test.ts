import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { QueryClient } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { mount } from "../test-support/mount.tsx";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { PreviewContent } from "./preview.tsx";

const delay = () => new Promise((resolve) => setTimeout(resolve, 30));

// A unit render (#304): no host method is ever called, and one that were is
// refused loudly, never answered undefined. allowWorkerCalls because the
// mounted tree is the panel request being served.
const host = () => fakeOrcaHost({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: "/w" }], focused: "w", allowWorkerCalls: true }).host;

function preview(runId: number, ref: string, path: string, onLong: (long: boolean) => void = () => {}) {
  return h(PreviewContent, { colors: orcaTheme.colors, attachment: { ref, title: ref, path }, workspaceId: "w", workspaceDirectory: "/w", runId, fullScreen: false, leftFullScreen: false, ownScroll: false, onFullScreen() {}, onLong, onOpenOnHost() {}, onOpenInOrca() {}, onCopyPath() {}, onOpenEntry() {} });
}

test("real preview keeps pending current-run reads, question and folder entries in their run", async () => {
  const calls: { name: string; input: { runId?: number; ref?: string } }[] = [];
  let release!: (value: unknown) => void;
  (globalThis as Record<string, unknown>).orca = { plugin: { request: (name: string, input: { runId?: number; ref?: string }) => {
    calls.push({ name, input });
    if (name === "progress.deliverable.preview") {
      if (input.runId === 1 && input.ref === "Q1.1") return new Promise((resolve) => { release = resolve; });
      return Promise.resolve({ kind: "text", path: "/w/verified.txt", text: `run ${input.runId}: ${input.ref}`, bytes: 10, truncated: false });
    }
    return Promise.resolve({ canOpen: false });
  } }, host: host(), settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) }, on: () => ({ dispose() {} }) };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = await mount(preview(1, "Q1.1", "same.txt"), { client, settleMs: 30 });
  const container = view.container;
  const render = async (runId: number, ref: string, path: string) => {
    await view.rerender(preview(runId, ref, path), 30);
  };
  try {
    await render(2, "Q1.1", "same.txt");
    assert.match(container.textContent ?? "", /run 2: Q1\.1/);
    await act(async () => { release({ kind: "text", path: "/w/verified.txt", text: "old pending", bytes: 11, truncated: false }); await delay(); });
    assert.doesNotMatch(container.textContent ?? "", /old pending/);
    await render(1, "D1/a.txt", "folder/a.txt");
    await render(2, "D1/a.txt", "folder/a.txt");
    assert.match(container.textContent ?? "", /run 2: D1\/a\.txt/);
    assert.deepEqual(calls.filter((c) => c.name === "progress.deliverable.preview").map((c) => [c.input.runId, c.input.ref]), [[1, "Q1.1"], [2, "Q1.1"], [1, "D1/a.txt"], [2, "D1/a.txt"]]);
  } finally { await view.unmount(); client.clear(); }
});

test("piece reads and long-layout latches stay scoped to their run", async () => {
  Object.defineProperty(document.documentElement, "clientHeight", { value: 800, configurable: true });
  Object.defineProperty(document.documentElement, "clientWidth", { value: 1200, configurable: true });
  window.dispatchEvent(new window.Event("resize"));
  const pieces: Array<{ runId?: number; ref?: string; offset?: number }> = [];
  (globalThis as Record<string, unknown>).orca = { plugin: { request: async (name: string, input: { runId?: number; ref?: string }) => {
    if (name === "progress.deliverable.preview") return input.ref === "D1" ? { kind: "video", path: "/w/verified.mp4", mimeType: "video/mp4", bytes: 10 } : { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false };
    if (name === "progress.deliverable.piece") { pieces.push(input); return new Promise(() => {}); }
    return { canOpen: false };
  } }, host: host(), settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) }, on: () => ({ dispose() {} }) };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const longs: boolean[] = [];
  const view = await mount(preview(1, "D1", "video.mp4", (v) => void longs.push(v)), { client, settleMs: 30 });
  const render = async (runId: number, ref: string, path: string) => {
    await view.rerender(preview(runId, ref, path, (v) => void longs.push(v)), 30);
  };
  try {
    await render(2, "D1", "video.mp4");
    assert.deepEqual(pieces.map((input) => [input.runId, input.ref, input.offset]), [[1, "D1", 0], [2, "D1", 0]]);
    client.setQueryData(["progress", "preview-long", "w", 1, "Q1.1", "report.md", ""], true);
    client.setQueryData(["progress", "preview", "w", 1, "Q1.1", "report.md", ""], { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false });
    client.setQueryData(["progress", "preview", "w", 2, "Q1.1", "report.md", ""], { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false });
    await render(1, "Q1.1", "report.md");
    assert.equal(longs.at(-1), true);
    await render(2, "Q1.1", "report.md");
    assert.equal(longs.at(-1), false);
  } finally { await view.unmount(); client.clear(); }
});
