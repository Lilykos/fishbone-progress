import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { NeedsYouReport } from "../shared/rpc.ts";

// #49: the Needs you view draws the worker's one look over every local
// workspace. It never scans on its own, never switches workspace on its own,
// and never shows a failed read as if the workspace were settled.
const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };

function findAll(node: unknown, match: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!node || typeof node !== "object") return [];
  const element = node as Element;
  const here = match(element) ? [element] : [];
  return [...here, ...findAll(element.props?.children, match)];
}

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  return text((node as Element).props?.children);
}

// Draw function components as their elements, so the section's own blocks and
// titles are plain text. Hooks are stubbed below; the view takes its report as
// a prop, so nothing polls here.
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  const element = node as Element;
  if (typeof element.type === "function") return expand((element.type as (props: unknown) => unknown)(element.props));
  return { ...element, props: { ...element.props, children: expand(element.props?.children) } };
}

const colors = {
  surface0: "#ffffff",
  surface1: "#f4f4f5",
  surface2: "#e4e4e7",
  border: "#e4e4e7",
  foreground: "#18181b",
  foregroundMuted: "#71717a",
  accent: "#2563eb",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
  statusSuccess: "#15803d",
};

function harness() {
  let messages: unknown;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: () => ({ locale: "en", messages }),
      useState: (initial: unknown) => [typeof initial === "function" ? (initial as () => unknown)() : initial, () => {}],
      useEffect: () => {},
      useCallback: (callback: unknown) => callback,
      useRef: () => ({ current: undefined }),
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      Animated: { View: "Animated.View", Value: class {}, timing: () => ({ start: () => {} }) },
      StyleSheet: { create: (styles: unknown) => styles, flatten: (style: unknown) => style },
    },
    "@getpaseo/plugin/client": { useRpc: () => async () => null, openExternalUrl: async () => {} },
    "@getpaseo/plugin/client/ui": { Icon: () => null },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  return { h, view: h.load("client/needs-you.tsx") };
}

const now = Date.parse("2026-11-26T12:00:00.000Z");

function report(over: Partial<NeedsYouReport> = {}): NeedsYouReport {
  return {
    at: "2026-11-26T11:59:00.000Z",
    count: 0,
    remote: 0,
    workspaces: [],
    ...over,
  };
}

function render(value: NeedsYouReport | null, options: { workspaceId?: string; failed?: boolean; onOpen?: (id: string) => void } = {}) {
  const { view } = harness();
  const opened: string[] = [];
  const tree = expand(
    view.NeedsYouView({
      colors,
      report: value,
      workspaceId: options.workspaceId ?? "api",
      now,
      failed: options.failed ?? false,
      onOpen: options.onOpen ?? ((id: string) => void opened.push(id)),
    }),
  );
  return {
    text: text(tree),
    opened,
    pressables: findAll(tree, (element) => typeof element.props?.onPress === "function"),
  };
}

const API = {
  workspaceId: "api",
  name: "api",
  branch: "main",
  state: "ok" as const,
  work: "continuing" as const,
  items: [{ kind: "question" as const, id: "Q1", title: "Ship the rename?", since: "2026-11-26T11:55:00.000Z" }],
};

const WEB = {
  workspaceId: "web",
  name: "web",
  branch: "feat/web",
  state: "ok" as const,
  work: "stopped" as const,
  items: [{ kind: "permission" as const, id: "permission", title: null, since: "2026-11-26T11:00:00.000Z" }],
};

test("the view shows what waits in the other workspaces, with branch, age and whether work continues", () => {
  const drawn = render(report({ count: 2, workspaces: [API, WEB] }));
  assert.match(drawn.text, /Needs you/);
  assert.match(drawn.text, /Other local workspaces on this computer/, "the section says it covers the other workspaces, without a tab");
  assert.match(drawn.text, /web/);
  assert.match(drawn.text, /feat\/web/);
  assert.match(drawn.text, /work stopped/);
  assert.match(drawn.text, /Waiting for your permission/);
  assert.match(drawn.text, /1h ago/, "the age of the wait is shown");
  assert.doesNotMatch(drawn.text, /Ship the rename\?/, "the focused workspace's own items are not repeated");
  assert.doesNotMatch(drawn.text, /api\b/, "the focused workspace is not listed");
});

test("the view draws nothing when nothing waits elsewhere", () => {
  const drawn = render(report({ count: 1, workspaces: [API] }));
  assert.equal(drawn.text, "");
  assert.equal(drawn.pressables.length, 0);
});

test("a read that failed shows as unknown, not as a settled workspace", () => {
  const drawn = render(
    report({
      count: 0,
      workspaces: [{ workspaceId: "broken", name: "broken", branch: "main", state: "error", items: [] }],
    }),
  );
  assert.match(drawn.text, /broken/);
  assert.match(drawn.text, /Couldn't read this workspace's progress/);
  assert.doesNotMatch(drawn.text, /work stopped|work continuing/, "a failed read says nothing about the work");
});

test("a cut workspace list says some workspaces weren't checked", () => {
  const drawn = render(report({ count: 0, workspaces: [], truncated: true }));
  assert.match(drawn.text, /Needs you/, "the section is drawn even when nothing else is");
  assert.match(drawn.text, /Other local workspaces on this computer/);
  assert.match(drawn.text, /Some workspaces weren't checked/);
});

test("remote workspaces are counted as not supported yet", () => {
  const drawn = render(report({ count: 0, remote: 2, workspaces: [] }));
  assert.match(drawn.text, /2 remote workspaces are not supported yet/);
});

test("before the first look the view says it is checking, not that nothing waits", () => {
  const drawn = render(null);
  assert.match(drawn.text, /Checking your other local workspaces/);
  assert.doesNotMatch(drawn.text, /Needs you/);
});

test("a failed check says so instead of looking freshly confirmed", () => {
  const drawn = render(report({ count: 1, workspaces: [WEB] }), { failed: true });
  assert.match(drawn.text, /Couldn't check what needs you in other workspaces/);
  assert.match(drawn.text, /web/, "the last known item stays, with its age");
});

test("clicking an item opens its workspace; nothing opens on its own", () => {
  const drawn = render(report({ count: 1, workspaces: [WEB] }));
  assert.deepEqual(drawn.opened, [], "opening a workspace is the person's click");
  const row = drawn.pressables.find((element) => element.props.accessibilityLabel === "Open web");
  assert.ok(row, "the row is reachable by its label");
  row.props.onPress();
  assert.deepEqual(drawn.opened, ["web"]);
});

test("a workspace that leaves the queue stops showing", () => {
  const drawn = render(report({ count: 0, workspaces: [] }));
  assert.doesNotMatch(drawn.text, /web/);
});
