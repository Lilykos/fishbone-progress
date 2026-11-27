import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { ProgressLanguageProvider } from "./language.tsx";
import { PreviewContent } from "./preview.tsx";

const delay = () => new Promise((resolve) => setTimeout(resolve, 30));

test("real preview keeps pending current-run reads, question and folder entries in their run", async () => {
  const calls: { name: string; input: any }[] = [];
  let release!: (value: unknown) => void;
  (globalThis as any).orca = { plugin: { request: (name: string, input: any) => {
    calls.push({ name, input });
    if (name === "progress.deliverable.preview") {
      if (input.runId === 1 && input.ref === "Q1.1") return new Promise((resolve) => { release = resolve; });
      return Promise.resolve({ kind: "text", path: "/w/verified.txt", text: `run ${input.runId}: ${input.ref}`, bytes: 10, truncated: false });
    }
    return Promise.resolve({ canOpen: false });
  } }, host: { call: async () => undefined }, settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) }, on: () => ({ dispose() {} }) };
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = async (runId: number, ref: string, path: string) => {
    await act(async () => { root.render(h(QueryClientProvider, { client }, h(ProgressLanguageProvider, null,
      h(PreviewContent, { colors: orcaTheme.colors, attachment: { ref, title: ref, path }, workspaceId: "w", workspaceDirectory: "/w", runId, fullScreen: false, leftFullScreen: false, ownScroll: false, onFullScreen() {}, onLong() {}, onOpenOnHost() {}, onOpenInOrca() {}, onCopyPath() {}, onOpenEntry() {} })))); await delay(); });
    await act(delay);
  };
  try {
    await render(1, "Q1.1", "same.txt");
    await render(2, "Q1.1", "same.txt");
    assert.match(container.textContent ?? "", /run 2: Q1\.1/);
    await act(async () => { release({ kind: "text", path: "/w/verified.txt", text: "old pending", bytes: 11, truncated: false }); await delay(); });
    assert.doesNotMatch(container.textContent ?? "", /old pending/);
    await render(1, "D1/a.txt", "folder/a.txt");
    await render(2, "D1/a.txt", "folder/a.txt");
    assert.match(container.textContent ?? "", /run 2: D1\/a.txt/);
    assert.deepEqual(calls.filter((c) => c.name === "progress.deliverable.preview").map((c) => [c.input.runId, c.input.ref]), [[1, "Q1.1"], [2, "Q1.1"], [1, "D1/a.txt"], [2, "D1/a.txt"]]);
  } finally { await act(async () => root.unmount()); client.clear(); container.remove(); }
});

test("piece reads and long-layout latches stay scoped to their run", async () => {
  Object.defineProperty(document.documentElement, "clientHeight", { value: 800, configurable: true });
  Object.defineProperty(document.documentElement, "clientWidth", { value: 1200, configurable: true });
  window.dispatchEvent(new window.Event("resize"));
  const pieces: any[] = [];
  (globalThis as any).orca = { plugin: { request: async (name: string, input: any) => {
    if (name === "progress.deliverable.preview") return input.ref === "D1" ? { kind: "video", path: "/w/verified.mp4", mimeType: "video/mp4", bytes: 10 } : { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false };
    if (name === "progress.deliverable.piece") { pieces.push(input); return new Promise(() => {}); }
    return { canOpen: false };
  } }, host: { call: async () => undefined }, settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) }, on: () => ({ dispose() {} }) };
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const longs: boolean[] = [];
  const render = async (runId: number, ref: string, path: string) => {
    await act(async () => { root.render(h(QueryClientProvider, { client }, h(ProgressLanguageProvider, null,
      h(PreviewContent, { colors: orcaTheme.colors, attachment: { ref, title: ref, path }, workspaceId: "w", workspaceDirectory: "/w", runId, fullScreen: false, leftFullScreen: false, ownScroll: false, onFullScreen() {}, onLong(v: boolean) { longs.push(v); }, onOpenOnHost() {}, onOpenInOrca() {}, onCopyPath() {}, onOpenEntry() {} })))); await delay(); });
    await act(delay);
  };
  try {
    await render(1, "D1", "video.mp4");
    await render(2, "D1", "video.mp4");
    assert.deepEqual(pieces.map((input) => [input.runId, input.ref, input.offset]), [[1, "D1", 0], [2, "D1", 0]]);
    client.setQueryData(["progress", "preview-long", "w", 1, "Q1.1", "report.md", ""], true);
    client.setQueryData(["progress", "preview", "w", 1, "Q1.1", "report.md", ""], { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false });
    client.setQueryData(["progress", "preview", "w", 2, "Q1.1", "report.md", ""], { kind: "markdown", path: "/w/verified.md", markdown: "short", bytes: 5, truncated: false });
    await render(1, "Q1.1", "report.md");
    assert.equal(longs.at(-1), true);
    await render(2, "Q1.1", "report.md");
    assert.equal(longs.at(-1), false);
  } finally { await act(async () => root.unmount()); client.clear(); container.remove(); }
});
