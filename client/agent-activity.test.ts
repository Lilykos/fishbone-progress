import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { AgentSnapshot } from "../adapter/client-core.ts";
import type { Ticket } from "../shared/dashboard.ts";

// Agent activity and Progress reporting are different facts (#48): the row says
// what the ticket's own agent is doing and, separately, when Progress last heard
// about the ticket. Another agent in the workspace is not the ticket's owner.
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

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  return text((node as Element).props?.children);
}

// The row is composed of components, so draw the ones that carry its state marks
// and times (hooks are stubbed above). The rest are left as elements: their
// children are already plain.
const DRAWN = new Set(["Spinner", "StillDot", "HollowDot", "StalledPulse", "AgentActivityIcon", "StatusIcon", "When"]);
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  const element = node as Element & { type: unknown };
  if (typeof element.type === "function" && DRAWN.has((element.type as { name: string }).name)) {
    return expand((element.type as (props: unknown) => unknown)(element.props));
  }
  return { ...element, props: { ...element.props, children: expand(element.props?.children) } };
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
  let messages: unknown;
  let slots: unknown[] = [];
  let cursor = 0;
  // The panel reads `useAgentQuery` at call time, so swapping its value swaps the
  // answer a render sees, as Orca's poll would. `pending` is the first poll.
  let answer: { pending: boolean; snapshot: AgentSnapshot | null } = { pending: false, snapshot: null };
  const pluginClient: Record<string, unknown> = {
    useAgentQuery: () => answer,
    useAgentQueries: () => [],
    useAgent: () => null,
  };
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: () => ({ locale: "en", messages }),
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
      Animated: { Value: class {}, View: "AnimatedView", loop: () => ({ start() {}, stop() {} }), sequence: () => ({}), timing: () => ({}) },
    },
    "@getpaseo/plugin/client": pluginClient,
    "@getpaseo/plugin/client/ui": { Icon: () => null },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  return {
    h,
    core: h.load("adapter/client-core.ts"),
    setAgent(next: AgentSnapshot | null) {
      answer = { pending: false, snapshot: next };
    },
    setPending() {
      answer = { pending: true, snapshot: null };
    },
    remount() {
      slots = [];
      cursor = 0;
    },
  };
}

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "T01",
    title: "T01: Signed URLs",
    estimateMin: 60,
    status: "working",
    statusSince: "2026-11-26T09:00:00.000Z",
    workingSince: "2026-11-26T09:00:00.000Z",
    lastUpdateAt: "2026-11-26T09:00:00.000Z",
    history: [],
    ...overrides,
  };
}

const now = Date.parse("2026-11-26T12:00:00.000Z");

function render(h: ReturnType<typeof harness>, value: Ticket, reporting?: { ticketId: string; title: string; since: string; estimateMin: number }) {
  const { TicketRow } = h.h.load("client/panel.tsx");
  h.remount();
  const tree = expand(TicketRow({ colors, ticket: value, liveness: "running", now, onOpen() {}, deliverables: 0, reporting }));
  return {
    text: text(tree),
    spinners: findAll(tree, (props) => props.accessibilityLabel === "Working").length,
    // A hollow ring: a border with no fill, unlike the working dot's fill.
    rings: findAll(tree, (props) => Number(props.style?.borderWidth) > 0 && props.style?.backgroundColor === "transparent").length,
    labels: findAll(tree, (props) => typeof props.accessibilityLabel === "string").map((element) => element.props.accessibilityLabel),
  };
}

test("Orca's agent states become what the ticket can honestly say", () => {
  const { agentActivityOf } = harness().core;
  assert.equal(agentActivityOf({ title: "Pi", requiresAttention: false, attentionReason: null, status: "running" }), "working");
  assert.equal(agentActivityOf({ title: "Pi", requiresAttention: true, attentionReason: "permission", status: "running" }), "permission");
  assert.equal(agentActivityOf({ title: "Pi", requiresAttention: false, attentionReason: null, status: "idle" }), "idle");
  assert.equal(agentActivityOf({ title: "Pi", requiresAttention: false, attentionReason: null, status: "error" }), "idle");
  assert.equal(agentActivityOf(null), "unavailable", "Orca has no live or recorded session for it");
});

test("a ticket's first poll is not a claim that its agent is gone", () => {
  const h = harness();
  h.setPending();
  const row = render(h, ticket({ agentId: "agent-a" }));
  assert.equal(row.spinners, 1, "the neutral spinner until Orca answers");
  assert.doesNotMatch(row.text, /Agent unavailable|Agent working|Agent idle/, "no agent line before there is an answer");
  // The same row once the poll answers still tells the truth.
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "running" });
  assert.match(render(h, ticket({ agentId: "agent-a" })).text, /Agent working/);
});

test("the run reads as working only while one of its own ticket agents runs", () => {
  const { anyOwnerRunning } = harness().core;
  const agent = (status: "running" | "idle"): AgentSnapshot => ({ title: "Pi", requiresAttention: false, attentionReason: null, status });
  assert.equal(anyOwnerRunning([agent("running")]), true);
  assert.equal(anyOwnerRunning([agent("idle"), agent("idle")]), false, "every owner stopped");
  assert.equal(anyOwnerRunning([null]), false, "a pending or missing agent is no evidence of work");
  assert.equal(anyOwnerRunning([]), false, "no recorded agent at all");
});

test("a ticket whose own agent works shows the agent and the last Progress update apart", () => {
  const h = harness();
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "running" });
  const row = render(h, ticket({ agentId: "agent-a" }));
  assert.equal(row.spinners, 1, "a spinner while its own agent works");
  assert.match(row.text, /Agent working/);
  assert.match(row.text, /Last Progress update /);
});

test("an unrelated active agent does not imply the ticket's owner is working", () => {
  const h = harness();
  // The workspace snapshot says an agent is running (liveness "running"), but
  // the agent recorded on this ticket is idle: the first worker was reassigned.
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "idle" });
  const row = render(h, ticket({ agentId: "agent-a" }));
  assert.equal(row.spinners, 0, "no spinner for an agent that is not working");
  assert.match(row.text, /Agent idle/);
  assert.doesNotMatch(row.text, /Agent working/);
});

test("an idle agent gets a hollow ring, visibly not the working mark", () => {
  const h = harness();
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "idle" });
  const row = render(h, ticket({ agentId: "agent-a" }));
  assert.equal(row.spinners, 0);
  assert.equal(row.rings, 1, "the idle glyph is a ring, not the filled working dot");
  assert.match(row.text, /Agent idle/);
});

test("waiting for permission reads as a user wait, not as a blocked ticket", () => {
  const h = harness();
  h.setAgent({ title: "Pi", requiresAttention: true, attentionReason: "permission", status: "running" });
  const row = render(h, ticket({ agentId: "agent-a" }));
  assert.equal(row.spinners, 0);
  assert.match(row.text, /Waiting for your permission/);
  assert.ok(row.labels.includes("Waiting for your permission"));
  assert.doesNotMatch(row.text, /Blocked/);
});

test("a recorded agent Orca no longer knows says so instead of guessing", () => {
  const h = harness();
  h.setAgent(null);
  const row = render(h, ticket({ agentId: "gone-agent" }));
  assert.equal(row.spinners, 0);
  assert.match(row.text, /Agent unavailable/);
  assert.doesNotMatch(row.text, /Agent working/);
});

test("a ticket with no recorded agent falls back to the workspace and invents nothing", () => {
  const h = harness();
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "running" });
  const row = render(h, ticket());
  assert.equal(row.spinners, 1, "no agent to go by: the workspace's activity still shows");
  assert.doesNotMatch(row.text, /Agent working|Agent idle|Agent unavailable/);
});

test("a quiet ticket is phrased as uncertainty, next to the agent's own activity", () => {
  const h = harness();
  h.setAgent({ title: "Pi", requiresAttention: false, attentionReason: null, status: "running" });
  const gap = { ticketId: "T01", title: "T01: Signed URLs", since: "2026-11-26T09:00:00.000Z", estimateMin: 60 };
  const row = render(h, ticket({ agentId: "agent-a" }), gap);
  assert.match(row.text, /No Progress update for 3h/);
  assert.doesNotMatch(row.text, /stuck|blocked|overdue/i);
  assert.match(row.text, /Agent working/, "the agent can be working while Progress is quiet");
});
