// #85: the panel shows a ticket's real time beside its estimate, says which
// minutes are active and which are merely elapsed, and states the rule the
// numbers follow — on the row's meta line, in the dialog, and in the run header.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import { contextCurrentValue } from "../test-support/react-context.ts";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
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
  let slots: unknown[] = [];
  let cursor = 0;
  let answer: { pending: boolean; snapshot: unknown } = { pending: false, snapshot: null };
  const h = clientHarness(directory, {
    react: {
      ...React,
      // No provider is mounted, so every context reads its own default (#55).
      useContext: (context: unknown) => contextCurrentValue(context) ?? null,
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
      useAgentQuery: () => answer,
      useAgentQueries: () => [],
      useAgent: () => null,
      useWorkspace: () => null, useWorkspaceByPath: () => null,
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
  return {
    h,
    setAgent(snapshot: unknown) {
      answer = { pending: false, snapshot };
    },
    remount() {
      slots = [];
      cursor = 0;
    },
  };
}

const T0 = Date.parse("2026-11-26T09:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const clock = (minute: number) => T0 + minute * 60_000;

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "T01",
    title: "T01: Signed URLs",
    points: 5,
    status: "working",
    statusSince: at(0),
    workingSince: at(0),
    stage: "Build",
    stageSince: at(30),
    lastUpdateAt: at(30),
    history: [{ at: at(0), status: "working" }, { at: at(30), stage: "Build" }],
    ...overrides,
  };
}

// 30 minutes of work, then the 30-minute silent limit: the row says the active
// time and the estimate together, and keeps #74's calm order (stage, time,
// last update) on one line.
test("a working row shows actual time beside its size in points, labelled (#230)", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/ticket-row.tsx");
  const row = TicketRow({ colors, ticket: ticket(), liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /Build/, "line 2 names the stage");
  assert.match(text(expand(row)), /Running 1h.*Updated 30m ago/, "line 3: the time since it started, and the last update");
  assert.doesNotMatch(text(expand(row)), /of est|estimate/, "no estimate on the row");
  assert.ok(
    findAll(row, (props) => typeof props.accessibilityLabel === "string").some((element) => /Active 1h, size 5 points/.test(element.props.accessibilityLabel)),
    "the spoken label names the active time and the size",
  );
});

// A worker that goes quiet while it works still counts: the hour since its last update
// is an hour of work (owner request; Verbatim's Task 01 read 35m for an hour).
test("a quiet worker's running ticket counts the whole hour", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  h.remount();
  const { TicketRow } = h.h.load("client/ticket-row.tsx");
  const row = TicketRow({ colors, ticket: ticket({ owner: { agentId: "agent-a", claimed: false }, lastUpdateAt: at(0), history: [{ at: at(0), status: "working" }], stage: undefined, stageSince: undefined }), liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  const spoken = findAll(row, (props) => typeof props.accessibilityLabel === "string").map((element) => String(element.props.accessibilityLabel));
  assert.ok(spoken.some((label) => /Active 1h, size 5 points/.test(label)), "the whole hour it has been working");
  assert.ok(!spoken.some((label) => /elapsed/.test(label)), "with no elapsed aside: nothing differs");
});

test("a done row says how long it took, the whole time it was working", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/ticket-row.tsx");
  const done = ticket({
    status: "done",
    statusSince: at(60),
    stage: undefined,
    stageSince: undefined,
    lastUpdateAt: at(60),
    history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }],
  });
  const row = TicketRow({ colors, ticket: done, liveness: "paused", now: clock(200), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /Took 1h.*Done /, "line 3 says what it took and when it was marked done");
  assert.ok(findAll(row, (props) => typeof props.accessibilityLabel === "string").some((element) => /took 1h, size 5 points/.test(element.props.accessibilityLabel)), "the spoken label says took, and the size in points (#231)");
  assert.ok(!findAll(row, (props) => typeof props.accessibilityLabel === "string").some((element) => /elapsed/.test(element.props.accessibilityLabel)), "the label has no elapsed aside: took is the whole time");
});

function dashboardFor(value: Ticket): Dashboard {
  return {
    run: { title: "Run", itemLabel: "Ticket", startedAt: at(0) },
    updatedAt: at(60),
    stale: false,
    headline: [],
    reporting: [],
    stuck: [],
    questions: { open: [], answered: [] },
    deliverables: [],
    activity: [],
    ticker: null,
    progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
    tickets: [value],
    issues: [],
  };
}

function story(h: ReturnType<typeof harness>, value: Ticket, nowMinute: number) {
  const { TicketStoryView } = h.h.load("client/ticket-dialog.tsx");
  h.remount();
  return TicketStoryView({
    colors,
    dashboard: dashboardFor(value),
    ticket: value,
    now: clock(nowMinute),
    liveness: "running",
    compact: false,
    context: { workspaceId: "w1", workspaceDirectory: "/repo/main" },
    onOpenAttachment() {},
    onOpenQuestion() {},
  });
}

// The dialog's body no longer carries the time-against-estimate figure, the time
// bar or the rule sentence (owner's redesign): its header repeats the row's own
// time line, and the estimate is in Details. The row still says both numbers.
test("the dialog's header carries the row's elapsed time, and the body states no estimate figure", () => {
  const h = harness();
  const view = text(story(h, ticket(), 60));
  assert.match(view, /Running 1h/, "the running time stays visible in the header's time line");
  assert.doesNotMatch(view, /1h of est 2h/, "no time-against-estimate figure in the body");
  assert.doesNotMatch(view, /heard from it within 30 minutes/, "and no rule sentence");
});

test("the dialog's header says what a done task took, as the row does", () => {
  const h = harness();
  const done = ticket({
    status: "done",
    statusSince: at(60),
    stage: undefined,
    stageSince: undefined,
    lastUpdateAt: at(60),
    history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }],
  });
  const view = text(story(h, done, 200));
  assert.match(view, /Took 1h.*Done /, "the header's time line, the row's own");
  assert.doesNotMatch(view, /estimated 2h/, "the estimate is not repeated in the body");
});

// The percent-done line must not look like a measurement it isn't: both the wide
// and narrow wordings name estimates as their basis, and the run summary once
// everything is done still says what it took against them.
test("the percent-done line states that it is a share of the points (#230)", () => {
  const h = harness();
  const { messages, formatClientWorkDone } = h.h.load("client/i18n.ts");
  const en = messages;
  assert.equal(en.workDoneSpoken(57), "57% of the points done");
  assert.equal(formatClientWorkDone({ workedMin: 120, leftMin: null, tookMin: 95 }), "took 1h 35m");
  assert.equal(formatClientWorkDone({ workedMin: 30, leftMin: null }), "worked 30m");
});

test("a done ticket with no usable estimate shows its time without inventing one", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/ticket-row.tsx");
  const done = ticket({ points: 2, status: "done", statusSince: at(60), stage: undefined, stageSince: undefined, lastUpdateAt: at(60), history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }] });
  const row = TicketRow({ colors, ticket: done, liveness: "paused", now: clock(200), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /Took 1h/);
  assert.doesNotMatch(text(expand(row)), /est 0m|estimated 0m/);
});
