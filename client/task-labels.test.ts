// #172: the panel names each row "Task NN: <title>" from the id, says "Waits for
// Task NN" by number, and the search finds a task by that name.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { Ticket } from "../shared/dashboard.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };

function findAll(node: unknown, matches: (props: Record<string, any>) => boolean): Element[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, matches));
  const element = node as Element;
  if (!element.props) return [];
  const here = matches(element.props) ? [element] : [];
  return [...here, ...findAll(element.props.children, matches)];
}

function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  const element = node as Element;
  if (typeof element.type === "function" && (element.type as { name?: string }).name === "TicketMeta") {
    return expand((element.type as (props: unknown) => unknown)(element.props));
  }
  return { ...element, props: { ...element.props, children: expand(element.props?.children) } };
}

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  return text((node as Element).props?.children);
}

const colors = {
  surface0: "#ffffff",
  surface1: "#f4f4f5",
  surface2: "#e4e4e7",
  border: "#d4d4d8",
  foreground: "#18181b",
  foregroundMuted: "#71717a",
  accent: "#2563eb",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};

function harness() {
  const slots: unknown[] = [];
  let cursor = 0;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: (context: any) => context?._currentValue ?? null,
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [slots[slot], (value: unknown) => void (slots[slot] = value)];
      },
      useRef(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: initial };
        return slots[slot];
      },
      useEffect() {},
      useLayoutEffect() {},
      useInsertionEffect() {},
      useCallback(callback: unknown) {
        return callback;
      },
      useMemo(factory: () => unknown) {
        return factory();
      },
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      ActivityIndicator: "ActivityIndicator",
      Animated: { Value: class {}, View: "AnimatedView", loop: () => ({ start() {}, stop() {} }), sequence: () => ({}), timing: () => ({}), delay: () => ({}) },
      AccessibilityInfo: { isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
    },
    "@getpaseo/plugin/client": {
      useAgentQuery: () => ({ pending: false, snapshot: null }),
      useAgentQueries: () => [],
      useAgent: () => null,
      useWorkspace: () => null,
      useSettings: () => [null, () => {}],
      useFileUrl: () => null,
      orcaFrame: () => null,
      orcaTheme: { colors: {} },
      getPaseoClient: () => null,
      useRpc: () => async () => null,
      openExternalUrl: async () => {},
    },
    "@getpaseo/plugin/client/ui": { Icon: () => null },
  });
  return h;
}

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const clock = (minute: number) => T0 + minute * 60_000;

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "T01",
    title: "Login screen",
    estimateMin: 120,
    status: "not_started",
    statusSince: at(0),
    lastUpdateAt: at(0),
    awake: [],
    history: [],
    ...overrides,
  } as Ticket;
}

function rowOf(t: Ticket) {
  const { TicketRow } = harness().load("client/panel.tsx");
  return expand(TicketRow({ colors, ticket: t, liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" }));
}

test("a row names its task from the id, whatever number the title typed", () => {
  const row = rowOf(ticket({ title: "Login screen" }));
  assert.match(text(row), /Task 01: Login screen/);
  const old = rowOf(ticket({ title: "Ticket 01: Login screen" }));
  assert.match(text(old), /Task 01: Login screen/);
  assert.doesNotMatch(text(old), /Ticket 01/, "the old self-number is not shown");
});

test("a waiting row says Waits for Task NN by number, not the other title", () => {
  const row = rowOf(ticket({ id: "T02", title: "Export", waitingFor: { id: "T03", title: "Ticket 03: Long waited title" } }));
  assert.match(text(row), /Waits for Task 03/);
  assert.doesNotMatch(text(row), /Long waited title/);
  const spoken = findAll(row, (props) => typeof props.accessibilityLabel === "string").map((element) => element.props.accessibilityLabel).join(" | ");
  assert.match(spoken, /Waits for Task 03/, "the spoken label says it too");
});

test("search finds a task by its panel name as well as its id", async () => {
  const { filterTickets } = harness().load("client/ticket-filter.ts");
  const tickets = [ticket({ id: "T03", title: "Login screen" }), ticket({ id: "T04", title: "Export" })];
  assert.deepEqual(
    filterTickets(tickets, "task 03", "all").map((t: Ticket) => t.id),
    ["T03"],
  );
});
