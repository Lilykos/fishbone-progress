// #85: the panel shows a ticket's real time beside its estimate, says which
// minutes are active and which are merely elapsed, and states the rule the
// numbers follow — on the row's meta line, in the dialog, and in the run header.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";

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

// The row composites its meta line, so draw that one component to read it.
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
  let slots: unknown[] = [];
  let cursor = 0;
  let answer: { pending: boolean; snapshot: unknown } = { pending: false, snapshot: null };
  const h = clientHarness(directory, {
    react: {
      ...React,
      // No provider is mounted, so every context reads its own default (#55).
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
      useAgentQuery: () => answer,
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
    estimateMin: 120,
    status: "working",
    statusSince: at(0),
    workingSince: at(0),
    stage: "Build",
    stageSince: at(30),
    lastUpdateAt: at(30),
    awake: [[at(0), at(30)]],
    history: [{ at: at(0), status: "working" }, { at: at(30), stage: "Build" }],
    ...overrides,
  };
}

// 30 minutes of work, then the 30-minute silent limit: the row says the active
// time and the estimate together, and keeps #74's calm order (stage, time,
// last update) on one line.
test("a working row shows actual time against the estimate, labelled", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/panel.tsx");
  const row = TicketRow({ colors, ticket: ticket(), liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /Build 30m · 1h of est 2h · updated 30m ago/);
  assert.ok(
    findAll(row, (props) => typeof props.accessibilityLabel === "string").some((element) => /Active 1h of a 2h estimate/.test(element.props.accessibilityLabel)),
    "the spoken label names the active time and the estimate",
  );
});

// Sol's review of the integrated branch: the estimate used to be the last thing a
// clamped meta line showed, so a long stage name hid it at 320px (past the visible
// lines) and 430px (past the row's edge) while #55's estimate slot stayed empty.
// The estimate and the update after it are now drawn in their own text, which
// cannot shrink; the browser check measures where that text lands.
test("the meta line draws the estimate in a part that cannot be shortened", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/panel.tsx");
  const row = TicketRow({ colors, ticket: ticket(), liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  const drawn = expand(row);
  const head = findAll(drawn, (props) => props.testID === "ticket-meta-head");
  const pinned = findAll(drawn, (props) => props.testID === "ticket-meta-pinned");
  assert.equal(head.length, 1, "the part a long stage may shorten is its own text");
  assert.equal(pinned.length, 1, "and the estimate's part is another");
  assert.match(text(head[0]), /^Build 30m$/, "the stage is the part that may be shortened");
  assert.match(text(pinned[0]), /^ · 1h of est 2h · updated 30m ago$/, "the estimate and the last update are in the part that may not");
  assert.equal((head[0].props.style as { flexShrink?: number }).flexShrink, 1, "the stage shrinks");
  assert.equal((pinned[0].props.style as { flexShrink?: number }).flexShrink, 0, "the estimate does not");

  // A row whose meta line has nothing before its estimate draws one text.
  h.remount();
  const done = ticket({ status: "done", statusSince: at(60), stage: undefined, stageSince: undefined, history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }] });
  const doneRow = expand(TicketRow({ colors, ticket: done, liveness: "paused", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" }));
  assert.equal(findAll(doneRow, (props) => props.testID === "ticket-meta-head").length, 0, "a done row has no stage to shorten");
  assert.match(text(doneRow), /took 1h, estimated 2h/);
});

// Review fix round 1, finding 2: presence now says nothing about the hour since
// the last update, so a running owner may explain the open tail and no more.
test("a live owner cannot credit the silence since the last update", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  h.remount();
  const { TicketRow } = h.h.load("client/panel.tsx");
  const row = TicketRow({ colors, ticket: ticket({ owner: { agentId: "agent-a", claimed: false }, lastUpdateAt: at(0), awake: [[at(0), at(0)]], history: [{ at: at(0), status: "working" }], stage: undefined, stageSince: undefined }), liveness: "running", now: clock(60), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /30m of est 2h \(1h elapsed\)/, "the running owner adds at most the capped tail, and elapsed keeps the hour");
});

test("a done row says how long it took against the estimate, and how much was elapsed", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/panel.tsx");
  const done = ticket({
    status: "done",
    statusSince: at(60),
    stage: undefined,
    stageSince: undefined,
    lastUpdateAt: at(60),
    awake: [[at(0), at(20)], [at(60), at(60)]],
    history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }],
  });
  const row = TicketRow({ colors, ticket: done, liveness: "paused", now: clock(200), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /took 50m, estimated 2h \(1h elapsed\)/);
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
    progress: { percent: 0, doneMin: 0, totalMin: 0, segments: [] },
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

test("the dialog shows estimate beside actual, active beside elapsed, and states the rule", () => {
  const h = harness();
  const view = text(story(h, ticket(), 60));
  assert.match(view, /1h of est 2h/, "the estimate and the real active time together");
  assert.match(view, /active 1h · elapsed 1h/, "both numbers, labelled, so active is never mistaken for elapsed");
  assert.match(view, /heard from it within 30 minutes/, "the rule the active number follows is in the dialog");
  assert.match(view, /a longer silence stops the clock/, "and what it leaves out");
  assert.match(view, /elapsed is every working minute/i);
});

test("the dialog's done summary says what it took against the estimate", () => {
  const h = harness();
  const done = ticket({
    status: "done",
    statusSince: at(60),
    stage: undefined,
    stageSince: undefined,
    lastUpdateAt: at(60),
    awake: [[at(0), at(20)], [at(60), at(60)]],
    history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }],
  });
  const view = text(story(h, done, 200));
  assert.match(view, /took 50m, estimated 2h/);
  assert.match(view, /active 50m · elapsed 1h/);
});

// The percent-done line must not look like a measurement it isn't: both the wide
// and narrow wordings name estimates as their basis, and the run summary once
// everything is done still says what it took against them.
test("the percent-done line states that it is based on estimates", () => {
  const h = harness();
  const { messages, formatClientWorkDone } = h.h.load("client/i18n.ts");
  const en = messages;
  assert.equal(en.workDoneLong, "of estimated work done");
  assert.equal(en.workDoneShort, "done, by estimate");
  assert.equal(formatClientWorkDone(120, 120, 95), "took 1h 35m, estimated 2h");
  assert.equal(formatClientWorkDone(30, 120), "30m of 2h");
});

test("a done ticket with no usable estimate shows its time without inventing one", () => {
  const h = harness();
  h.remount();
  const { TicketRow } = h.h.load("client/panel.tsx");
  const done = ticket({ estimateMin: 0, status: "done", statusSince: at(60), stage: undefined, stageSince: undefined, lastUpdateAt: at(60), awake: [[at(0), at(20)], [at(60), at(60)]], history: [{ at: at(0), status: "working" }, { at: at(60), status: "done" }] });
  const row = TicketRow({ colors, ticket: done, liveness: "paused", now: clock(200), onOpen() {}, deliverables: 0, ownRoot: "/repo/main" });
  assert.match(text(expand(row)), /took 50m/);
  assert.doesNotMatch(text(expand(row)), /est 0m|estimated 0m/);
});
