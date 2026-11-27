// #84: the run header's done count reads as a pill, and the activity card starts
// as a closed drawer that opens from a chevron on its right.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };

function findAll(node: unknown, matches: (props: Record<string, any>) => boolean): Element[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((entry) => findAll(entry, matches));
  const element = node as Element;
  const here = element.props && matches(element.props) ? [element] : [];
  return [...here, ...findAll(element.props?.children, matches)];
}

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  return text((node as Element).props?.children);
}

const colors = {
  surface0: "#ffffff",
  surface1: "#f6f6f6",
  surface2: "#ececec",
  border: "#dddddd",
  foreground: "#111111",
  foregroundMuted: "#666666",
  accent: "#3366ff",
  accentForeground: "#ffffff",
  statusDanger: "#cc0000",
  statusSuccess: "#118844",
  statusWarning: "#bb7700",
};

function harness(narrow = false) {
  let messages: any;
  const state = { cursor: 0, slots: [] as any[] };
  const h = clientHarness(directory, {
    react: {
      ...React,
      // The narrow context starts false (#55); the null-default contexts stay null.
      useContext: (context: any) => (context?._currentValue === null ? null : narrow),
      useState: (initial: any) => {
        const slot = state.cursor++;
        if (!(slot in state.slots)) state.slots[slot] = typeof initial === "function" ? initial() : initial;
        return [state.slots[slot], (next: any) => void (state.slots[slot] = typeof next === "function" ? next(state.slots[slot]) : next)];
      },
    },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView", TextInput: "TextInput", Animated: { View: "Animated.View" } },
    "@getpaseo/plugin/client": {
      openExternalUrl: async () => {},
      useRpc: () => async () => null,
      useWorkspace: () => null,
      useAgentQueries: () => [],
      useAgentQuery: () => ({ pending: false, data: null }),
      useSettings: () => [null, () => {}],
      useFileUrl: () => null,
      orcaFrame: () => null,
      orcaTheme: { colors: {} },
      getPaseoClient: () => null,
    },
    "@getpaseo/plugin/client/ui": {
      Icon: "Icon",
      Markdown: "Markdown",
      Modal: "Modal",
      Announcer: "Announcer",
      Loading: "Loading",
      DocumentFrame: "DocumentFrame",
      ScrollView: "ScrollView",
      TextInput: "TextInput",
      Switch: "Switch",
      RadioCards: "RadioCards",
      SettingsAction: "SettingsAction",
      SettingsCard: "SettingsCard",
      SettingsRow: "SettingsRow",
      copyText: async () => {},
      useToast: () => ({ show() {}, error() {}, success() {} }),
    },
  });
  messages = h.load("client/i18n.ts").messages;
  return {
    h,
    messages,
    render<T>(component: () => T): T {
      state.cursor = 0;
      return component();
    },
    remount() {
      state.cursor = 0;
      state.slots = [];
    },
  };
}

function history(workspaceId: string, counts: [number, number, number], run: string | null = "run-a") {
  return {
    colors,
    workspaceId,
    run,
    tabs: [
      { id: "activity", label: "Activity", icon: "Activity", count: counts[0], empty: "No activity", content: "activity body" },
      { id: "answered", label: "Answered", icon: "CircleCheck", count: counts[1], empty: "No answers", content: "answered body" },
      { id: "deliverables", label: "Deliverables", icon: "Package", count: counts[2], empty: "No deliverables", content: "deliverables body" },
    ],
  };
}

test("the done count is a pill with the full sentence for screen readers, and the questions and stuck parts stay beside it", () => {
  const h = harness();
  const { RunHeadline } = h.h.load("client/panel.tsx");
  const parts = [
    { text: "16 of 23 tickets done", tone: "normal" as const },
    { text: "2 questions waiting for you", tone: "normal" as const },
    { text: "1 stuck", tone: "danger" as const },
  ];
  const tree: Element = h.render(() => RunHeadline({ colors, parts, separator: ", " }));
  const pill = findAll(tree, (props) => props.accessibilityLabel === "16 of 23 tickets done")[0];
  assert.ok(pill, "the done count is a labelled pill");
  assert.equal(text(pill.props.children), "16 of 23 tickets done", "the pill shows the same numbers as today");
  assert.equal(pill.props.style?.borderRadius, 999, "the pill reads as a badge");
  assert.equal(pill.props.style?.backgroundColor, colors.accent);
  const rest = findAll(tree, (props) => props.style?.color === colors.foregroundMuted)[0];
  assert.ok(rest, "the rest of the headline stays beside the pill");
  assert.equal(text(rest), ", 2 questions waiting for you, 1 stuck", "the questions and stuck parts stay beside the pill");
  const danger = findAll(tree, (props) => props.style?.color === colors.statusDanger)[0];
  assert.ok(danger, "the stuck part keeps its danger tone");
  assert.equal(tree.props.style?.flexWrap, "wrap", "the pill and the rest wrap at narrow widths");
});

test("the activity card starts closed, opens and closes from the chevron on its right, and keeps its open state across polls", () => {
  const h = harness();
  const { HistoryCard } = h.h.load("client/panel.tsx");
  const card = (counts: [number, number, number]) => h.render(() => HistoryCard(history("w1", counts)));
  const first = card([2, 1, 0]);
  let drawer = findAll(first, (props) => props.open !== undefined)[0];
  assert.equal(drawer.props.open, false, "the card starts closed");
  let chevron = findAll(first, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  assert.ok(chevron, "the chevron is a button");
  assert.equal(chevron.props["aria-expanded"], false, "the closed chevron reports collapsed");
  assert.equal(chevron.props.accessibilityLabel, "Show Activity", "the chevron names what it opens");
  const header = findAll(first, (props) => props.style?.position === "relative")[0];
  assert.ok(header, "the tab strip and chevron share a header row");
  const trailing = findAll(header, (props) => props.style?.position === "absolute")[0];
  assert.equal(trailing.props.style?.right, 0, "the chevron sits on the far right");

  chevron.props.onPress();
  const open = card([2, 1, 0]);
  drawer = findAll(open, (props) => props.open !== undefined)[0];
  assert.equal(drawer.props.open, true, "pressing the chevron opens the drawer");
  chevron = findAll(open, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  assert.equal(chevron.props["aria-expanded"], true, "the open chevron reports expanded");
  assert.equal(chevron.props.accessibilityLabel, "Hide Activity", "the chevron now names what it closes");

  const poll = card([3, 1, 0]);
  drawer = findAll(poll, (props) => props.open !== undefined)[0];
  assert.equal(drawer.props.open, true, "a poll keeps the drawer open");

  chevron = findAll(poll, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  chevron.props.onPress();
  const closed = card([3, 1, 0]);
  drawer = findAll(closed, (props) => props.open !== undefined)[0];
  assert.equal(drawer.props.open, false, "pressing the chevron again closes it");
});

test("a closed header counts the items added since it was last open", () => {
  const h = harness();
  const { HistoryCard } = h.h.load("client/panel.tsx");
  const card = (counts: [number, number, number]) => h.render(() => HistoryCard(history("w2", counts)));
  let tree = card([2, 1, 0]);
  assert.equal(findAll(tree, (props) => props.accessibilityLabel === "1 New").length, 0, "nothing new on the first load");

  const chevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  chevron.props.onPress();
  tree = card([2, 1, 0]);
  const openChevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  openChevron.props.onPress();
  tree = card([3, 1, 0]);
  const badge = findAll(tree, (props) => props.accessibilityLabel === "1 New")[0];
  assert.ok(badge, "a closed header counts one new item");
  assert.equal(text(badge.props.children), "1", "the badge shows the count");
  assert.equal(badge.props.style?.borderRadius, 8, "the badge reads as a small pill");

  const closedChevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  closedChevron.props.onPress();
  tree = card([3, 1, 0]);
  assert.equal(findAll(tree, (props) => props.accessibilityLabel === "1 New").length, 0, "opening clears the count");
});

test("a new run starts the activity card closed", () => {
  const h = harness();
  const { HistoryCard } = h.h.load("client/panel.tsx");
  const card = (run: string) => h.render(() => HistoryCard(history("w3", [2, 1, 0], run)));
  let tree = card("run-a");
  const chevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  chevron.props.onPress();
  tree = card("run-a");
  assert.equal(findAll(tree, (props) => props.open !== undefined)[0].props.open, true, "the first run stays open");
  tree = card("run-b");
  assert.equal(findAll(tree, (props) => props.open !== undefined)[0].props.open, false, "a new run starts closed");
});

test("the activity card tightens its header at narrow widths", () => {
  const h = harness(true);
  const { HistoryCard } = h.h.load("client/panel.tsx");
  const tree: Element = h.render(() => HistoryCard(history("w4", [2, 1, 0])));
  const strip = findAll(tree, (props) => props.narrow !== undefined)[0];
  assert.equal(strip.props.narrow, true, "the tab strip knows it is narrow");
  assert.equal(strip.props.style?.paddingHorizontal, 8, "the header uses the narrow spacing");
});

test("the chevron names the selected tab and has a 28px target", () => {
  const h = harness();
  const { HistoryCard } = h.h.load("client/panel.tsx");
  let tree: Element = h.render(() => HistoryCard(history("w5", [2, 1, 0])));
  let chevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  assert.equal(chevron.props.accessibilityLabel, "Show Activity", "the closed chevron names the selected tab");
  const style = chevron.props.style({ pressed: false });
  assert.equal(style.minWidth, 28, "the chevron target is at least 28px wide");
  assert.equal(style.minHeight, 28, "the chevron target is at least 28px tall");

  // Choosing the Answered tab while closed opens the drawer and the label follows.
  const strip = findAll(tree, (props) => props.narrow !== undefined)[0];
  strip.props.onSelect("answered");
  tree = h.render(() => HistoryCard(history("w5", [2, 1, 0])));
  chevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  assert.equal(chevron.props.accessibilityLabel, "Hide Answered", "the open chevron names the tab it closes");
});

test("a different workspace with the same run does not inherit the open drawer", () => {
  const h = harness();
  const { HistoryCard } = h.h.load("client/panel.tsx");
  let tree: Element = h.render(() => HistoryCard(history("w6", [2, 1, 0], "run-a")));
  const chevron = findAll(tree, (props) => props.accessibilityRole === "button" && "aria-expanded" in props)[0];
  chevron.props.onPress();
  tree = h.render(() => HistoryCard(history("w6", [2, 1, 0], "run-a")));
  assert.equal(findAll(tree, (props) => props.open !== undefined)[0].props.open, true, "the first workspace stays open");
  tree = h.render(() => HistoryCard(history("w7", [2, 1, 0], "run-a")));
  assert.equal(findAll(tree, (props) => props.open !== undefined)[0].props.open, false, "a different workspace starts closed");
});
