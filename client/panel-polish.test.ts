// #84: the run header's done count reads as a pill, with the full sentence for screen readers.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { ProgressMessages } from "./i18n.ts";
import { contextCurrentValue } from "../test-support/react-context.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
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
  let messages: ProgressMessages;
  const state = { cursor: 0, slots: [] as unknown[] };
  const h = clientHarness(directory, {
    react: {
      ...React,
      // The narrow context starts false (#55); the null-default contexts stay null.
      useContext: (context: unknown) => (contextCurrentValue(context) === null ? null : narrow),
      useState: (initial: unknown) => {
        const slot = state.cursor++;
        if (!(slot in state.slots)) state.slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [state.slots[slot], (next: unknown) => void (state.slots[slot] = typeof next === "function" ? (next as (previous: unknown) => unknown)(state.slots[slot]) : next)];
      },
    },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView", TextInput: "TextInput", Animated: { View: "Animated.View" } },
    "@getpaseo/plugin/client": {
      openExternalUrl: async () => {},
      useRpc: () => async () => null,
      useWorkspace: () => null, useWorkspaceByPath: () => null,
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
  // Small text takes the danger ink (the hue mixed halfway to the foreground), not the raw fill.
  const danger = findAll(tree, (props) => props.style?.color === `var(--fishbone-progress-ink, color-mix(in srgb, ${colors.statusDanger} 50%, ${colors.foreground}))`)[0];
  assert.ok(danger, "the stuck part keeps its danger tone, as ink");
  assert.equal(tree.props.style?.flexWrap, "wrap", "the pill and the rest wrap at narrow widths");
});
