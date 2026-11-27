import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };
type Query = { data?: unknown; error?: unknown; isPending?: boolean; isPlaceholderData?: boolean; refetch?: () => void };

type Window = { width: number; height: number };

// Renders an image preview, in full screen unless told otherwise, by calling the
// component with its effects run once. Returns what it drew, the full-screen
// layer if drawn, and what the preview asked full screen to become.
function renderPreview(
  query: Query,
  {
    window = { width: 1200, height: 800 },
    fullScreen = true,
    leftFullScreen = false,
    canOpen = false,
    path = "shot.png",
  }: { window?: Window; fullScreen?: boolean; leftFullScreen?: boolean; canOpen?: boolean; path?: string } = {},
): { preview: unknown; layer: Element | undefined; fullScreenCalls: boolean[]; openInOrcaCalls: number[]; openOnHostCalls: number[] } {
  let messages: unknown;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState: (initial: unknown) => [initial, () => {}],
      useRef: (current: unknown) => ({ current }),
      useEffect: (effect: () => void) => effect(),
      useMemo: (make: () => unknown) => make(),
      useContext: () => ({ locale: "en", messages }),
    },
    "react-native": { Platform: { OS: "web" }, useWindowDimensions: () => window },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) => queryKey[1] === "can-open"
        ? { data: { canOpen } }
        : ({ isPending: false, isPlaceholderData: false, ...query }),
    },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: () => null, useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PreviewContent } = h.load("client/preview.tsx");
  const shot = { ref: "shot", title: "Shot", path };
  const fullScreenCalls: boolean[] = [];
  const openInOrcaCalls: number[] = [];
  const openOnHostCalls: number[] = [];
  const preview = PreviewContent({
    colors: { surface0: "#000000", surface1: "#000000" },
    attachment: shot,
    workspaceId: "w",
    workspaceDirectory: "/w",
    fullScreen,
    leftFullScreen,
    onFullScreen(on: boolean) {
      fullScreenCalls.push(on);
    },
    onLong() {},
    onOpenOnHost() {
      openOnHostCalls.push(1);
    },
    onOpenInOrca() { openInOrcaCalls.push(1); },
    onCopyPath() {},
    onOpenEntry() {},
  });
  return { preview, layer: findElement(preview, (props) => "onExit" in props), fullScreenCalls, openInOrcaCalls, openOnHostCalls };
}

const renderFullScreen = (query: Query) => renderPreview(query);

function findElement(node: unknown, matches: (props: Record<string, any>) => boolean): Element | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map((child) => findElement(child, matches)).find(Boolean);
  const element = node as Element;
  return matches(element.props ?? {}) ? element : findElement(element.props?.children, matches);
}

function image(size: { width: number; height: number }, type = "image/png") {
  return { kind: "image", dataUri: `data:${type};base64,`, width: size.width, ratio: size.width / size.height };
}

function fullScreenText(size: { width: number; height: number }, window?: Window): string[] {
  const { layer } = renderPreview({ data: image(size) }, { window });
  const text = (node: unknown): string[] => {
    if (typeof node === "string") return [node];
    if (Array.isArray(node)) return node.flatMap(text);
    return node && typeof node === "object" ? text((node as Element).props?.children) : [];
  };
  return text((layer!.type as (props: unknown) => unknown)(layer!.props));
}

test("full screen offers Fit to width only for an image too long to read whole", () => {
  assert.ok(fullScreenText({ width: 1170, height: 6000 }).includes("Fit to width"));
  assert.ok(!fullScreenText({ width: 1600, height: 900 }).includes("Fit to width"));
  const desktop = { width: 1848, height: 1150 };
  assert.ok(!fullScreenText({ width: 2880, height: 2000 }, desktop).includes("Fit to width"), "a window screenshot");
  assert.ok(fullScreenText({ width: 1170, height: 2532 }, desktop).includes("Fit to width"), "a phone screenshot");
});

test("full screen ends when the image stepped onto fails to load", () => {
  const { layer, fullScreenCalls } = renderFullScreen({ error: new Error("too large to preview") });
  assert.equal(layer, undefined);
  assert.deepEqual(fullScreenCalls, [false]);
});

test("an image preview failure offers an explicit Open in Orca action even without a host opener", () => {
  const { preview, openInOrcaCalls } = renderPreview({ error: new Error("shots/large.png is 721 KiB, too large to preview here (720 KiB inline image limit).") });
  assert.match(JSON.stringify(preview), /too large to preview/);
  const action = findElement(preview, (props) => props.accessibilityLabel === "Open in Orca");
  assert.ok(action, "fallback is visible as a button");
  assert.deepEqual(openInOrcaCalls, [], "a preview error does not auto-open a tab");
  action!.props.onPress();
  assert.deepEqual(openInOrcaCalls, [1], "the worker route is reached only by the click handler");
});

test("preview failures keep the default-app action available", () => {
  const video = renderPreview({ error: new Error("too large to preview") }, { canOpen: true, path: "clip.mp4" });
  assert.ok(findElement(video.preview, (props) => props.accessibilityLabel === "Open in its default app"));

  const imageError = renderPreview({ error: new Error("too large to preview") }, { canOpen: true });
  assert.ok(findElement(imageError.preview, (props) => props.accessibilityLabel === "Open in Orca"));
  assert.ok(findElement(imageError.preview, (props) => props.accessibilityLabel === "Open in its default app"));
});

test("full screen stays on the last image while the next one loads", () => {
  const { layer, fullScreenCalls } = renderFullScreen({ data: image({ width: 1600, height: 900 }), isPlaceholderData: true });
  assert.ok(layer);
  assert.deepEqual(fullScreenCalls, []);
});

// The width the full-screen image is drawn at.
function drawnWidth(data: unknown): number {
  const { layer } = renderFullScreen({ data });
  return findElement((layer!.type as (props: unknown) => unknown)(layer!.props), (props) => "source" in props)!.props.style.width;
}

test("full screen draws a small bitmap at its own pixels, and an SVG as big as the screen allows", () => {
  assert.equal(drawnWidth(image({ width: 24, height: 24 })), 24);
  assert.equal(drawnWidth(image({ width: 24, height: 24 }, "image/svg+xml")), 800 - 48 - 52);
});

// The style on the Full screen button's focusable element, where the focus ring draws.
function fullScreenButtonStyle(options: { fullScreen: boolean; leftFullScreen: boolean }): { outlineWidth?: number } | undefined {
  const { preview } = renderPreview({ data: image({ width: 1600, height: 900 }) }, options);
  return findElement(preview, (props) => props.accessibilityLabel === "Full screen")!.props.outerStyle;
}

test("leaving full screen puts focus back on the Full screen button without a focus ring", () => {
  assert.equal(fullScreenButtonStyle({ fullScreen: false, leftFullScreen: true })?.outlineWidth, 0);
  assert.equal(fullScreenButtonStyle({ fullScreen: false, leftFullScreen: false }), undefined);
});

type MarkdownCase = { markdown: string; truncated?: boolean; ownScroll?: boolean; latched?: boolean; stepping?: boolean };

const Markdown = () => null;

function renderMarkdown({ markdown, truncated = false, ownScroll = false, latched = false, stepping = false }: MarkdownCase) {
  let messages: unknown;
  const latches: unknown[] = [];
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState: (initial: unknown) => [initial, () => {}],
      useRef: (current: unknown) => ({ current }),
      useEffect: (effect: () => void) => effect(),
      useMemo: (make: () => unknown) => make(),
      useContext: () => ({ locale: "en", messages }),
    },
    "react-native": {
      Platform: { OS: "web" },
      useWindowDimensions: () => ({ width: 1200, height: 800 }),
      View: "View",
      Text: "Text",
      ActivityIndicator: "ActivityIndicator",
      AccessibilityInfo: { isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({ setQueryData: (key: unknown, value: unknown) => latches.push([key, value]) }),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
        queryKey[1] === "preview-long"
          ? { data: latched ? true : undefined }
          : queryKey[1] === "preview"
            ? { isPending: false, isPlaceholderData: stepping, data: { kind: "markdown", markdown, bytes: markdown.length, truncated } }
            : {},
    },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: "ScrollView", Markdown, useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PreviewContent, markdownFloor, roomForContent } = h.load("client/preview.tsx");
  // Expanding the mark the way the browser would: its own render carries the
  // progressbar role and the accessible name.
  const { LoadingMark } = h.load("client/motion.tsx");
  const doc = { ref: "D1", title: "Report", path: "docs/report.md" };
  const longCalls: boolean[] = [];
  const preview = PreviewContent({
    colors: { surface0: "#000000", surface1: "#000000" },
    attachment: doc,
    workspaceId: "w",
    workspaceDirectory: "/w",
    fullScreen: false,
    leftFullScreen: false,
    ownScroll,
    onFullScreen() {},
    onLong(long: boolean) {
      longCalls.push(long);
    },
    onOpenOnHost() {},
    onOpenInOrca() {},
    onCopyPath() {},
    onOpenEntry() {},
  });
  return {
    long: longCalls.at(-1),
    markdown: findType(preview, Markdown),
    wrapper: findElement(preview, (props) => [props.children].flat().some((child) => (child as Element)?.type === Markdown)),
    spinner: (() => {
      const mark = findElement(preview, (props) => props.label === "Loading preview");
      return mark ? (LoadingMark(mark.props) as Element) : undefined;
    })(),
    scrolls: findType(preview, "ScrollView") !== undefined,
    latches: () => JSON.parse(JSON.stringify(latches)),
    markdownFloor: markdownFloor as (markdown: string) => number,
    room: (roomForContent as (windowHeight: number) => number)(800),
  };
}

function findType(node: unknown, type: unknown): Element | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map((child) => findType(child, type)).find(Boolean);
  const element = node as Element;
  return element.type === type ? element : findType(element.props?.children, type);
}

const lines = (count: number) => Array.from({ length: count }, (_, index) => `Line ${index + 1}`).join("\n");

test("a short Markdown file draws formatted in the dialog sized to it, and is measured there", () => {
  const short = renderMarkdown({ markdown: "# Report\n\nAll good." });
  assert.equal(short.long, false);
  assert.equal(short.markdown?.props.children, "# Report\n\nAll good.");
  assert.equal(short.scrolls, false);
  assert.equal(typeof short.wrapper?.props.onLayout, "function");
});

test("a Markdown file drawn taller than the dialog latches long; one that fits doesn't", () => {
  const { wrapper, latches, room } = renderMarkdown({ markdown: lines(30) });
  wrapper!.props.onLayout({ nativeEvent: { layout: { height: 0 } } });
  wrapper!.props.onLayout({ nativeEvent: { layout: { height: room - 50 } } });
  assert.deepEqual(latches(), [], "Paseo's first empty layout and a height that fits leave it alone");
  wrapper!.props.onLayout({ nativeEvent: { layout: { height: room * 2 } } });
  assert.deepEqual(latches(), [[["progress", "preview-long", "w", "current", "D1", "docs/report.md", ""], true]]);
});

test("a latched Markdown file stays long and isn't measured again", () => {
  for (const ownScroll of [false, true]) {
    const latched = renderMarkdown({ markdown: lines(30), latched: true, ownScroll });
    assert.equal(latched.long, true);
    assert.ok(latched.markdown, "drawn until the host's remount replaces it");
    assert.equal(latched.wrapper?.props.onLayout, undefined);
  }
});

test("a Markdown file too tall for any text size is long at once, and waits for the host's scroll area", () => {
  const waiting = renderMarkdown({ markdown: lines(200) });
  assert.equal(waiting.long, true);
  assert.equal(waiting.markdown, undefined, "not parsed in the dialog it's about to leave");
  assert.ok(waiting.spinner, "the waiting state draws a loading mark");
  assert.equal(waiting.spinner?.type, "ActivityIndicator", "a named progressbar, not a roleless wrapper");
  assert.equal(waiting.spinner?.props.accessibilityLabel, "Loading preview");
  const drawn = renderMarkdown({ markdown: lines(200), ownScroll: true });
  assert.equal(drawn.long, true);
  assert.ok(drawn.markdown);
  assert.equal(drawn.scrolls, true);
  assert.equal(drawn.wrapper?.props.onLayout, undefined);
});

test("while stepping, the dimmed Markdown file on screen isn't measured", () => {
  const { wrapper } = renderMarkdown({ markdown: lines(30), stepping: true });
  assert.equal(wrapper?.props.onLayout, undefined);
  assert.equal(wrapper?.props.style.opacity, 0.6);
});

test("a cut Markdown file says so below the Markdown, not inside it", () => {
  const { wrapper, markdown } = renderMarkdown({ markdown: "```\nopen fence", truncated: true });
  const note = [wrapper!.props.children].flat().find((child) => (child as Element)?.type === "Text") as Element;
  assert.match([note.props.children].flat().join(""), /^Showing the first 256 KB\./);
  assert.equal(markdown?.props.children, "```\nopen fence");
});

test("the Markdown floor stays under the real height at Paseo's smallest text sizes", () => {
  const { markdownFloor } = renderMarkdown({ markdown: "" });
  // Paseo 0.13 clamps content text to 10px (drawn at 1.4: 14px lines) and code to 9px
  // (1.45: 13px), so no line draws under 13px.
  const document = ["# Title", "", "Prose", "- item", "1. item", "| a | b |", "```", "code", "```", "> quote"].join("\n");
  const drawnLines = document.split("\n").filter((line) => line.trim()).length;
  assert.ok(markdownFloor(document) <= drawnLines * 13);
});

function renderPdf(query: Query & { isFetching?: boolean }, loading?: number) {
  let messages: unknown;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState: (initial: unknown) => [initial, () => {}],
      useRef: (current: unknown) => ({ current }),
      useEffect: (effect: () => void) => effect(),
      useMemo: (make: () => unknown) => make(),
      useContext: () => ({ locale: "en", messages }),
    },
    "react-native": {
      Platform: { OS: "web" },
      useWindowDimensions: () => ({ width: 1200, height: 800 }),
      View: "View",
      Text: "Text",
      ActivityIndicator: "ActivityIndicator",
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
        queryKey[1] === "preview-loading" ? { data: loading } : queryKey[1] === "preview" ? { isPending: false, isPlaceholderData: false, ...query } : {},
    },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: "ScrollView", useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PreviewContent, roomForContent } = h.load("client/preview.tsx");
  const { PdfFrame } = h.load("client/pdf.tsx");
  const spec = { ref: "D1", title: "Spec", path: "docs/spec.pdf" };
  const longCalls: boolean[] = [];
  const preview = PreviewContent({
    colors: { surface0: "#000000", surface1: "#000000" },
    attachment: spec,
    workspaceId: "w",
    workspaceDirectory: "/w",
    fullScreen: false,
    leftFullScreen: false,
    ownScroll: false,
    onFullScreen() {},
    onLong(long: boolean) {
      longCalls.push(long);
    },
    onOpenOnHost() {},
    onOpenInOrca() {},
    onCopyPath() {},
    onOpenEntry() {},
  });
  const text = (node: unknown): string[] => {
    if (typeof node === "string") return [node];
    if (Array.isArray(node)) return node.flatMap(text);
    return node && typeof node === "object" ? text((node as Element).props?.children) : [];
  };
  return { frame: findType(preview, PdfFrame), long: longCalls.at(-1), text: text(preview), room: (roomForContent as (windowHeight: number) => number)(800) };
}

test("a PDF fills the width and the dialog's room, like a video, without scrolling the dialog", () => {
  const blob = { size: 10 };
  const pdf = renderPdf({ data: { kind: "pdf", bytes: 10, blob } });
  assert.equal(pdf.frame?.props.blob, blob);
  assert.equal(pdf.frame?.props.style.width, "100%");
  assert.equal(pdf.frame?.props.style.height, Math.min(640, Math.max(200, pdf.room)));
  assert.equal(pdf.long, false, "the PDF scrolls its own pages, so the dialog doesn't scroll");
});

test("a PDF shows how much of it has arrived while it loads", () => {
  const pdf = renderPdf({ isPending: true, isFetching: true }, 0.4);
  assert.ok(pdf.text.includes("Loading PDF, 40%"));
  assert.equal(pdf.frame, undefined);
});

// #53: a file that is missing, changed or unreadable says so and offers an
// explicit Refresh; nothing opens a file or reaches the worker by itself.
test("a failed preview says why and offers Refresh, which re-reads only when pressed", () => {
  const refetches: number[] = [];
  const { preview, openInOrcaCalls, openOnHostCalls } = renderPreview(
    { error: new Error("There is no file at that path any more."), refetch: () => refetches.push(1) },
    { path: "shot.png" },
  );
  assert.match(textOf(preview), /Could not preview it: There is no file at that path any more\./);
  const refresh = findElement(preview, (props) => props.accessibilityLabel === "Read the file again");
  assert.ok(refresh, "the failure state offers Refresh");
  assert.deepEqual(refetches, [], "nothing is re-read before the press");
  assert.deepEqual(openInOrcaCalls, [], "nothing is opened in Orca by itself");
  assert.deepEqual(openOnHostCalls, [], "nothing is handed to another app by itself");
  (refresh!.props.onPress as () => void)();
  assert.deepEqual(refetches, [1], "the press re-reads the file");
  assert.deepEqual(openOnHostCalls, []);
});

const textOf = (node: unknown): string => {
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) return node.map(textOf).join("");
  const element = node as Element;
  if (typeof element.props?.children === "string") return element.props.children;
  return textOf(element.props?.children);
};

// The run browser reads an earlier run's deliverable, so the preview dialog has
// to name that run: its D3 is not the live run's D3.
test("a preview asked for an earlier run names that run in its request", async () => {
  const calls: Array<{ name: string; input: Record<string, any> }> = [];
  let messages: unknown;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState: (initial: unknown) => [initial, () => {}],
      useRef: (current: unknown) => ({ current }),
      useEffect: (effect: () => void) => effect(),
      useMemo: (make: () => unknown) => make(),
      useContext: () => ({ locale: "en", messages }),
    },
    "react-native": { Platform: { OS: "web" }, useWindowDimensions: () => ({ width: 1200, height: 800 }) },
    "@tanstack/react-query": {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey, queryFn }: { queryKey: unknown[]; queryFn?: () => Promise<unknown> }) => {
        if (queryKey[1] !== "can-open") void queryFn?.();
        return { isPending: true, isPlaceholderData: false };
      },
    },
    "@getpaseo/plugin/client": {
      useRpc: (contract: { name: string }) => async (input: Record<string, any>) => {
        calls.push({ name: contract.name, input });
        return {};
      },
    },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: () => null, useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PreviewContent } = h.load("client/preview.tsx");
  PreviewContent({
    colors: { surface0: "#000000", surface1: "#000000" },
    attachment: { ref: "D1", title: "Report", path: "reports/a.md" },
    workspaceId: "w",
    workspaceDirectory: "/w",
    runId: 3,
    fullScreen: false,
    leftFullScreen: false,
    onFullScreen() {},
    onLong() {},
    onOpenOnHost() {},
    onOpenInOrca() {},
    onCopyPath() {},
    onOpenEntry() {},
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    calls.map((call) => [call.name, call.input.ref, call.input.runId]),
    [["progress.deliverable.preview", "D1", 3]],
    "the archived run travels with the reference",
  );
});


test("preview cache separates reused deliverables across runs and additions", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pending: Promise<unknown>[] = [];
  const keys: unknown[][] = [];
  let messages: unknown;
  const h = clientHarness(directory, {
    react: { ...React, useState: (v: unknown) => [v, () => {}], useRef: (v: unknown) => ({ current: v }), useEffect: () => {}, useMemo: (f: () => unknown) => f(), useContext: () => ({ locale: "en", messages }) },
    "react-native": { Platform: { OS: "web" }, useWindowDimensions: () => ({ width: 1200, height: 800 }) },
    "@tanstack/react-query": {
      useQueryClient: () => cache,
      useQuery: (options: any) => {
        keys.push(options.queryKey);
        if (options.queryKey[1] === "preview") pending.push(cache.fetchQuery(options));
        return { data: cache.getQueryData(options.queryKey), isPending: true, isPlaceholderData: false };
      },
    },
    "@getpaseo/plugin/client": { useRpc: () => async (input: any) => ({ kind: "text", text: `run ${input.runId}` }) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: () => null, useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PreviewContent } = h.load("client/preview.tsx");
  const render = (runId: number, addedAt: string) => PreviewContent({
    colors: { surface0: "#000", surface1: "#000" }, attachment: { ref: "D1", title: "Report", path: "report.md", addedAt },
    workspaceId: "w", workspaceDirectory: "/w", runId, fullScreen: false, leftFullScreen: false,
    onFullScreen() {}, onLong() {}, onOpenOnHost() {}, onOpenInOrca() {}, onCopyPath() {}, onOpenEntry() {},
  });
  render(1, "a");
  await Promise.all(pending);
  render(2, "a");
  await Promise.all(pending);
  assert.deepEqual(cache.getQueryData(["progress", "preview", "w", 1, "D1", "report.md", "a"]), { kind: "text", text: "run 1" });
  assert.deepEqual(cache.getQueryData(["progress", "preview", "w", 2, "D1", "report.md", "a"]), { kind: "text", text: "run 2" });
  render(2, "b");
  await Promise.all(pending);
  assert.ok(cache.getQueryData(["progress", "preview", "w", 2, "D1", "report.md", "b"]));
  for (const kind of ["preview-loading", "preview-long"]) {
    assert.ok(keys.some((key) => JSON.stringify(key) === JSON.stringify(["progress", kind, "w", 1, "D1", "report.md", "a"])));
    assert.ok(keys.some((key) => JSON.stringify(key) === JSON.stringify(["progress", kind, "w", 2, "D1", "report.md", "b"])));
  }
  cache.clear();
});


test("placeholder never carries a preview across runs", () => {
  let options: any;
  let messages: unknown;
  const h = clientHarness(directory, {
    react: { ...React, useState: (v: unknown) => [v, () => {}], useRef: (v: unknown) => ({ current: v }), useEffect: () => {}, useMemo: (f: () => unknown) => f(), useContext: () => ({ locale: "en", messages }) },
    "react-native": { Platform: { OS: "web" }, useWindowDimensions: () => ({ width: 1200, height: 800 }) },
    "@tanstack/react-query": { useQueryClient: () => ({}), useQuery: (o: any) => { if (o.queryKey[1] === "preview") options = o; return { isPending: true }; } },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, ScrollView: () => null },
  });
  messages = h.load("client/i18n.ts").messages;
  h.load("client/preview.tsx").PreviewContent({ colors: { surface0: "#000000", surface1: "#000000" }, attachment: { ref: "Q1/1", path: "a.md" }, workspaceId: "w", workspaceDirectory: "/w", runId: 2, fullScreen: false, leftFullScreen: false, onFullScreen() {}, onLong() {}, onOpenOnHost() {}, onOpenInOrca() {}, onCopyPath() {}, onOpenEntry() {} });
  const previous = { kind: "text", text: "old" };
  assert.equal(options.placeholderData(previous, { queryKey: ["progress", "preview", "w", 1, "Q1/1", "a.md", ""] }), undefined);
  assert.equal(options.placeholderData(previous, { queryKey: ["progress", "preview", "w", 2, "Q1/2", "b.md", ""] }), previous);
});
