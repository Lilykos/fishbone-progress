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

// The element kinds a tree draws, for marks that are a component's own host
// element (the panel spinner is an ActivityIndicator, a still dot is Views).
function typeNames(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) typeNames(child, out);
    return out;
  }
  if (!node || typeof node !== "object") return out;
  const element = node as Element;
  if (typeof element.type === "string") out.push(element.type);
  typeNames(element.props?.children, out);
  return out;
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
const DRAWN = new Set([
  "Spinner",
  "StillDot",
  "StalledPulse",
  "StatusIcon",
  "OwnerState",
  "WorkingIcon",
  "WorkingIndicator",
  "AgentMark",
  "NamedMark",
  "TicketOrigin",
  "SourceLink",
  "TicketMeta",
  "When",
]);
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
  let slots: unknown[] = [];
  let cursor = 0;
  // The panel reads `useAgentQuery` at call time, so swapping its value swaps the
  // answer a render sees, as Orca's poll would. `pending` is the first poll.
  let answer: { pending: boolean; snapshot: AgentSnapshot | null; ambiguous?: boolean } = { pending: false, snapshot: null, ambiguous: false };
  // The owner's chosen working indicator (#103); the rows read it live.
  let indicator = "spinner";
  // What the panel asked the worker about, so a row that forgets where its owner
  // claimed to work is visible (#96).
  const asked: unknown[] = [];
  const pluginClient: Record<string, unknown> = {
    useAgentQuery: (owner: unknown) => (asked.push(owner), answer),
    useAgentQueries: () => [],
    useAgent: () => null,
    useSettings: () => ({ status: "ready", values: { workingIndicator: indicator }, revision: "r1", saving: false, saveError: null }),
    // The claim's workspace, as Orca names it now (#74).
    useWorkspace: (_id: string, select: (workspace: { name: string; directory: string }) => unknown) =>
      select({ name: "ticket-search-filters", directory: "/repo/worktrees/ticket-search-filters" }),
  };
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
    "@getpaseo/plugin/client": pluginClient,
    "@getpaseo/plugin/client/ui": { Icon: () => null },
  });
  return {
    h,
    core: h.load("adapter/client-core.ts"),
    asked,
    setAgent(next: AgentSnapshot | null) {
      answer = { pending: false, snapshot: next, ambiguous: false };
    },
    setPending() {
      answer = { pending: true, snapshot: null, ambiguous: false };
    },
    // The worker's answer for a claim whose workspace has several agents of its
    // kind (#96): not a row, and not "nothing there" either.
    setAmbiguous() {
      answer = { pending: false, snapshot: null, ambiguous: true };
    },
    // The owner picks a style in Settings; the next render reads it (#103).
    setIndicator(next: string) {
      indicator = next;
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

function render(
  h: ReturnType<typeof harness>,
  value: Ticket,
  reporting?: { ticketId: string; title: string; since: string; estimateMin: number },
  extra: { onOpen?(): void; onOpenSource?(): void; ownRoot?: string } = {},
) {
  const { TicketRow } = h.h.load("client/panel.tsx");
  h.remount();
  const tree = expand(
    TicketRow({ colors, ticket: value, liveness: "running", now, onOpen() {}, deliverables: 0, reporting, ownRoot: "/repo/main", ...extra }),
  );
  return {
    tree,
    text: text(tree),
    spinners: typeNames(tree).filter((name) => name === "ActivityIndicator").length,
    // #103: the owner's chosen working badge (default spinner).
    working: findAll(tree, (props) => typeof props.testID === "string" && String(props.testID).startsWith("working-indicator-")).map(
      (element) => String(element.props.testID),
    ),
    // A hollow ring: a border with no fill, unlike the working dot's fill.
    rings: findAll(tree, (props) => Number(props.style?.borderWidth) > 0 && props.style?.backgroundColor === "transparent").length,
    labels: findAll(tree, (props) => typeof props.accessibilityLabel === "string").map((element) => element.props.accessibilityLabel),
    links: findAll(tree, (props) => props.accessibilityRole === "link"),
    // The brand marks on the row's third line, by the name they carry (#74).
    marks: findAll(tree, (props) => typeof props.title === "string").map((element) => String(element.props.title)),
    // A plain still dot: a filled dot at half opacity, unlike the ring's border.
    plainDots: findAll(tree, (props) => props.style?.opacity === 0.5 && Boolean(props.style?.backgroundColor)).length,
  };
}

test("Orca's agent states become what the ticket can honestly say", () => {
  const { agentActivityOf } = harness().core;
  assert.equal(agentActivityOf({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" }), "working");
  assert.equal(agentActivityOf({ title: "Pi", agent: "pi", requiresAttention: true, attentionReason: "permission", status: "running" }), "permission");
  assert.equal(agentActivityOf({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "idle" }), "idle");
  assert.equal(agentActivityOf({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "error" }), "idle");
  assert.equal(agentActivityOf(null), "unavailable", "Orca has no live or recorded session for it");
});

test("a ticket's first poll is not a claim that its agent is gone", () => {
  const h = harness();
  h.setPending();
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  // An unanswered poll is no more evidence than an unplaceable session: a still
  // dot, never an animation (I1), and no agent line.
  assert.equal(row.spinners, 0);
  assert.deepEqual(row.working, []);
  assert.equal(row.plainDots, 1);
  assert.doesNotMatch(row.text, /Agent unavailable|Agent working|Agent idle/, "no agent line before there is an answer");
  // The same row once the poll answers still tells the truth.
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  assert.ok(render(h, ticket({ owner: { agentId: "agent-a", claimed: false } })).labels.some((label) => /Pi is working on /.test(String(label))));
});

// #89 and #96: the owner's session runs in another worktree, so Orca finds it
// there and says which. The row draws its live mark and working indicator and
// names that worktree, not the one the panel or the claim names. A Pi claim
// carries the workspace and kind because agents.list never publishes Orca's
// session id.
test("a Pi owner in another worktree gets its mark, indicator and workspace name (#96)", () => {
  const h = harness();
  h.setAgent({
    title: "Pi",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  });
  const row = render(h, ticket({ owner: { agentId: "51c9abe0-orca", workspaceId: "w-ticket", agentKind: "pi", claimed: true } }));
  assert.deepEqual(h.asked.at(-1), { agentId: "51c9abe0-orca", workspaceId: "w-ticket", agentKind: "pi", claimed: true }, "the row asks about its owner with where it claimed to work");
  assert.deepEqual(row.working, ["working-indicator-spinner"], "the default spinner for a live working owner");
  assert.deepEqual(row.marks, ["Pi"], "the owner's own brand mark");
  assert.match(row.text, /ticket-tabs/, "line 3 names the worktree Orca found it in");
  assert.doesNotMatch(row.text, /ticket-search-filters/, "not the workspace the panel or its claim names");
});

test("an owner Orca cannot place holds the run neutral, and only answered owners decide", () => {
  const h = harness();
  const { ownerRunState } = h.h.load("client/agent-mark.tsx");
  const { livenessOf } = h.h.load("shared/dashboard.ts");
  const live = (presence: string) => ownerRunState(presence) === "running";
  const neutral = (presence: string) => ownerRunState(presence) === "waiting";
  // Stale, with one unplaceable owner and one idle: no evidence either way yet (M1).
  assert.equal(livenessOf({ stale: true }, ["unknown", "idle"].some(live), ["unknown", "idle"].some(neutral)), "paused");
  // Every working ticket's owner answered and stopped: honestly possibly stalled.
  assert.equal(livenessOf({ stale: true }, ["idle", "unavailable"].some(live), ["idle", "unavailable"].some(neutral)), "stalled");
  // One live owner is enough to keep the run working.
  assert.equal(livenessOf({ stale: true }, ["unknown", "working"].some(live), ["unknown", "working"].some(neutral)), "running");
  // A working ticket with no recorded owner at all is no owner to hold it neutral.
  assert.equal(livenessOf({ stale: true }, [].some(live), [].some(neutral)), "stalled");
});

test("the run reads as working only while one of its own ticket agents runs", () => {
  const { anyOwnerRunning } = harness().core;
  const agent = (status: "running" | "idle"): AgentSnapshot => ({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status });
  assert.equal(anyOwnerRunning([agent("running")]), true);
  assert.equal(anyOwnerRunning([agent("idle"), agent("idle")]), false, "every owner stopped");
  assert.equal(anyOwnerRunning([null]), false, "a pending or missing agent is no evidence of work");
  assert.equal(anyOwnerRunning([]), false, "no recorded agent at all");
});

test("a working ticket's meta line carries its stage, working time and last update, and names its agent in words", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const row = render(
    h,
    ticket({ owner: { agentId: "agent-a", claimed: false }, stage: "Build", stageSince: "2026-11-26T10:00:00.000Z" }),
  );
  assert.deepEqual(row.working, ["working-indicator-spinner"], "the working indicator while its own agent works");
  assert.equal(row.spinners, 0, "the working indicator replaces the run-level spinner");
  // #85 fix round 1: a live owner cannot credit the silence since the last
  // update, so the active time stops at the limit and elapsed keeps the 3h.
  assert.match(row.text, /Build 2h · 30m of est 1h \(3h elapsed\) · updated 3h ago/, "one meta line, joined (extra 3), with the real active time beside its estimate");
  // The agent's state is in words on the row's label, with the exact times.
  assert.ok(
    row.labels.some((label) => /^T01 details, Pi is working on Task 01: Signed URLs, Build stage since .*2h so far/.test(String(label))),
    "the spoken label keeps what the one line compresses",
  );
});

// #96 N1: a claim whose workspace holds several agents of its kind is uncertain,
// not gone. The worker says so, and the row must not fall back to the "Agent
// unavailable" treatment just because this panel saw the owner working before.
test("an owner that becomes ambiguous reads unknown, never Agent unavailable (#96 N1)", () => {
  const h = harness();
  const owner = { agentId: "agent-n1", workspaceId: "w-ticket", agentKind: "pi", claimed: true };
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const matched = render(h, ticket({ owner }));
  assert.equal(matched.working.length, 1, "sanity: the owner is matched and working first");
  assert.deepEqual(matched.marks, ["Pi"]);
  // A second Pi agent appears in that worktree: the claim can no longer say which
  // is its own, so the worker answers "ambiguous".
  h.setAmbiguous();
  const ambiguous = render(h, ticket({ owner }));
  assert.equal(ambiguous.plainDots, 1, "one plain still dot");
  assert.deepEqual(ambiguous.working, [], "no working indicator");
  assert.deepEqual(ambiguous.marks, [], "no brand mark");
  assert.ok(ambiguous.labels.every((label) => !/Agent unavailable/.test(String(label))), "never called unavailable");
  assert.ok(ambiguous.labels.every((label) => !/is working on/.test(String(label))), "and no agent line");
  // A positively gone session still reads unavailable, as #74 says.
  h.setAgent(null);
  const gone = render(h, ticket({ owner }));
  assert.ok(gone.labels.some((label) => /Agent unavailable/.test(String(label))), "gone is still gone");
  // Owner request: a gone session draws the same plain dot, not Orca's bot glyph; the
  // words still say it is unavailable.
  assert.equal(gone.plainDots, 1, "a gone owner is one plain still dot");
  assert.deepEqual(gone.marks, [], "no brand mark and no bot");
});

test("presenceOf separates an ambiguous claim from a gone session (#96 N1)", () => {
  const { presenceOf } = harness().core;
  const seen = new Set(["s-seen"]);
  assert.equal(presenceOf("s-seen", { pending: false, snapshot: null, ambiguous: true }, seen), "unknown", "ambiguity is not absence");
  assert.equal(presenceOf("s-seen", { pending: false, snapshot: null }, seen), "unavailable", "a plain null for a session it saw is gone");
  assert.equal(presenceOf("s-new", { pending: false, snapshot: null, ambiguous: true }, seen), "unknown");
  assert.equal(seen.has("s-new"), false, "an ambiguous answer records nothing as seen");
});

test("an unrelated active agent does not imply the ticket's owner is working", () => {
  const h = harness();
  // The workspace snapshot says an agent is running (liveness "running"), but
  // the agent recorded on this ticket is idle: the first worker was reassigned.
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "idle" });
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  assert.equal(row.spinners, 0, "no spinner for an agent that is not working");
  assert.deepEqual(row.working, [], "no working indicator either");
  assert.ok(row.labels.some((label) => /^Pi is idle on /.test(String(label))), "the row says the owner is idle");
  assert.ok(row.labels.every((label) => !/is working on /.test(String(label))));
});

test("an idle agent is its plain mark on the row's left, with no ring and no badge", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "idle" });
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  assert.equal(row.spinners, 0);
  assert.deepEqual(row.marks, ["Pi"], "the owner's mark still shows");
  assert.deepEqual(row.working, [], "and no working badge");
  assert.equal(row.rings, 0, "idle draws no ring of its own");
  assert.ok(row.labels.some((label) => /^Pi is idle on /.test(String(label))));
});

test("waiting for permission reads as a user wait, not as a blocked ticket", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: true, attentionReason: "permission", status: "running" });
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  assert.equal(row.spinners, 0);
  assert.deepEqual(row.working, [], "no working indicator while it waits on the user");
  assert.ok(
    row.labels.some((label) => /^Pi is waiting for your permission on /.test(String(label))),
    "the wait is in words, with the ticket it is on",
  );
  assert.doesNotMatch(row.text, /Blocked/);
});

// #74: Orca answers null for a session it never knew (a structured chat has no
// agent terminal) as much as for one that ended, so an unanswered session says
// nothing rather than "unavailable".
test("a session Orca cannot place says nothing about the agent", () => {
  const h = harness();
  h.setAgent(null);
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  assert.equal(row.spinners, 0, "no run-level spinner standing in for the agent");
  assert.deepEqual(row.working, []);
  assert.equal(row.plainDots, 1, "a plain still dot, with no animation (I1)");
  assert.deepEqual(row.marks, [], "no brand mark for a session Orca lost");
  assert.doesNotMatch(row.text, /Agent unavailable|Agent working|Agent idle/);
  assert.doesNotMatch(row.labels.join(" "), /Agent unavailable/, "no bot glyph and no unavailable label");
  assert.doesNotMatch(row.labels.join(" "), /is working on /, "and nothing made up about the agent");
});

// I1: an unplaceable owner is never animated, even while the run reads as active.
test("an unplaceable owner draws a plain dot, never the run-level spinner", () => {
  const h = harness();
  h.setAgent(null);
  const row = render(h, ticket({ owner: { agentId: "unplaced", claimed: true }, stage: "Build", stageSince: "2026-11-26T10:00:00.000Z" }));
  assert.deepEqual(row.working, [], "no working indicator");
  assert.equal(row.spinners, 0, "and no spinner borrowed from the run");
  assert.equal(row.plainDots, 1);
  assert.match(row.text, /Build 2h/, "the ticket's own facts still show");
});

test("a session this panel saw live and which has since gone reads as unavailable", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  assert.deepEqual(render(h, ticket({ owner: { agentId: "agent-a", claimed: false } })).working, ["working-indicator-spinner"]);
  // Orca stops listing it: the panel remembers it was here, so it is gone, not unknown.
  h.setAgent(null);
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }));
  assert.equal(row.spinners, 0);
  assert.deepEqual(row.working, []);
  assert.ok(row.labels.includes("Agent unavailable"));
});

test("a ticket with no recorded agent falls back to the workspace and invents nothing", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const row = render(h, ticket());
  assert.equal(row.spinners, 1, "no agent to go by: the workspace's activity still shows");
  assert.doesNotMatch(row.text, /Agent working|Agent idle|Agent unavailable/);
});

test("a quiet ticket is phrased as uncertainty, next to the agent's own activity", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const gap = { ticketId: "T01", title: "T01: Signed URLs", since: "2026-11-26T09:00:00.000Z", estimateMin: 60 };
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }), gap);
  assert.match(row.text, /no update for 3h/, "the quiet is on the meta line, in lower case");
  assert.doesNotMatch(row.text, /stuck|blocked|overdue/i);
  assert.ok(row.labels.some((label) => /Pi is working on /), "the agent can be working while Progress is quiet");
});

// #74: the row itself carries the owner's mark, the working indicator (#103), the
// worktree it is worked in and its write-up link.
test("a live working owner shows its mark and working indicator in the row's status slot", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: true } }));
  assert.equal(row.working.length, 1);
  assert.deepEqual(row.marks, ["Pi"], "the Pi brand mark is on the row's left, with the badge");
  assert.ok(
    row.labels.some((label) => /^Pi is working on Task 01: Signed URLs$/.test(String(label))),
    "the state is in words, with the ticket, so the animation is never the only signal",
  );
  // Another kind says its own name.
  h.setAgent({ title: "Claude", agent: "claude", requiresAttention: false, attentionReason: null, status: "running" });
  const claude = render(h, ticket({ owner: { agentId: "agent-a", claimed: true } }));
  assert.deepEqual(claude.marks, ["Claude"]);
  assert.ok(claude.labels.some((label) => /^Claude is working on /.test(String(label))));
  // A session Orca can't place draws no mark and no dots.
  h.setAgent(null);
  const unknown = render(h, ticket({ owner: { agentId: "never-seen", claimed: true } }));
  assert.deepEqual(unknown.working, []);
  assert.deepEqual(unknown.marks, []);
  assert.ok(unknown.labels.every((label) => !/is working on /.test(String(label))), "nothing invented about a session Orca lost");
});

test("a ticket worked elsewhere names its worktree and its source, and the source opens itself", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  let opened = 0;
  const row = render(
    h,
    ticket({
      owner: { agentId: "agent-a", workspaceId: "w-2", claimed: true },
      source: { url: "https://github.com/Lilykos/orca-progress/issues/47" },
    }),
    undefined,
    { onOpenSource: () => void opened++ },
  );
  assert.match(row.text, /ticket-search-filters/, "the worktree it is worked in");
  assert.match(row.text, /#47/, "its GitHub issue");
  assert.equal(row.links.length, 1);
  assert.equal(row.links[0].props.accessibilityLabel, "Open issue #47 on GitHub");
  row.links[0].props.onPress({ stopPropagation() {} });
  assert.equal(opened, 1, "the row's source opens the write-up");
});

test("a note stays on the row only while line 3 has no worktree or write-up to name", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  // Line 3 names the worktree: the note moves to the dialog.
  const named = render(h, ticket({ owner: { agentId: "agent-a", workspaceId: "w-2", claimed: true }, note: "Long note" }));
  assert.match(named.text, /ticket-search-filters/);
  assert.doesNotMatch(named.text, /Long note/);
  // No workspace and no source: the note is the only thing left to say.
  const bare = render(h, ticket({ owner: { agentId: "agent-a", claimed: true }, note: "Long note" }));
  assert.match(bare.text, /Long note/);
  // A source counts: the note still moves.
  const sourced = render(h, ticket({ owner: { agentId: "agent-a", claimed: true }, note: "Long note", source: { url: "https://github.com/o/r/issues/9" } }));
  assert.match(sourced.text, /#9/);
  assert.doesNotMatch(sourced.text, /Long note/);
});

// #103: the working style only ever changes the mark a live working owner draws.
// Permission, idle and unknown keep #74/#96's clock, ring and plain dot whatever
// the owner picked, and the words never depend on the animation.
test("the owner's chosen working style draws only while its owner works", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  h.setIndicator("braille");
  const working = render(h, ticket({ owner: { agentId: "agent-braille", claimed: false } }));
  assert.deepEqual(working.working, ["working-indicator-braille"], "the chosen style is what a working row draws");
  assert.ok(working.labels.some((label) => /^Pi is working on /.test(String(label))), "the state is still in words");
  assert.equal(working.spinners, 0, "never the run-level spinner for a live owner");

  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "idle" });
  const idle = render(h, ticket({ owner: { agentId: "agent-braille", claimed: false } }));
  assert.deepEqual(idle.working, [], "an idle owner draws no working style");
  assert.equal(idle.rings, 0, "idle is the plain mark, no ring");

  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: true, attentionReason: "permission", status: "running" });
  const permission = render(h, ticket({ owner: { agentId: "agent-braille", claimed: false } }));
  assert.deepEqual(permission.working, [], "a permission wait draws no working style");
  assert.ok(permission.labels.some((label) => /waiting for your permission/.test(String(label))));

  h.setAgent(null);
  const unknown = render(h, ticket({ owner: { agentId: "agent-braille-never-seen", claimed: false } }));
  assert.deepEqual(unknown.working, [], "a session Orca can't place still draws no animation");
  assert.equal(unknown.plainDots, 1);

  // Agent's own follows the brand of the owner Orca reports.
  h.setIndicator("agent");
  h.setAgent({ title: "Claude", agent: "claude", requiresAttention: false, attentionReason: null, status: "running" });
  const claude = render(h, ticket({ owner: { agentId: "agent-claude", claimed: false } }));
  assert.deepEqual(claude.working, ["working-indicator-sparkle"], "Claude's own is the sparkle");
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const pi = render(h, ticket({ owner: { agentId: "agent-pi", claimed: false } }));
  assert.deepEqual(pi.working, ["working-indicator-braille"], "Pi's own is braille");
  h.setAgent({ title: "OpenCode", agent: "opencode", requiresAttention: false, attentionReason: null, status: "running" });
  const other = render(h, ticket({ owner: { agentId: "agent-opencode", claimed: false } }));
  assert.deepEqual(other.working, ["working-indicator-spinner"], "any other brand keeps the spinner");
});

// Owner extra: the state column is centered both ways against the whole row, so
// it sits at the row's middle whether the row is one, two or three lines tall;
// the title, meta and owner lines stay left-aligned and the estimate stays right.
test("the status column is centered against one-, two- and three-line rows", () => {
  const h = harness();
  // Not started: a working ticket always carries #85's meta line, so the one-line row is one that hasn't started.
  const rows = render(h, ticket({ owner: undefined, status: "not_started", workingSince: undefined, lastUpdateAt: undefined }));
  const columnOf = (tree: unknown) => {
    const [column] = findAll(tree, (props) => props.style?.width === 16 && typeof props.accessibilityLabel === "string");
    assert.ok(column, "the row has its fixed-width state column");
    return column;
  };
  // Line counts differ: only the title; title plus the meta line; plus the write-up line.
  const one = rows;
  const two = render(h, ticket({ owner: undefined, stage: "Build", stageSince: "2026-11-26T10:00:00.000Z" }));
  const three = render(h, ticket({ owner: undefined, stage: "Build", stageSince: "2026-11-26T10:00:00.000Z", source: { url: "https://github.com/Lilykos/orca-progress/issues/103" } }));
  const content = (tree: unknown) => findAll(tree, (props) => props.style?.flex === 1 && props.style?.minWidth === 0)[0];
  const lines = (tree: unknown) => ((content(tree)?.props.children ?? []) as unknown[]).filter(Boolean).length;
  assert.equal(lines(one.tree), 1, "a one-line row");
  assert.equal(lines(two.tree), 2, "a two-line row");
  assert.equal(lines(three.tree), 3, "a three-line row");

  for (const row of [one, two, three]) {
    assert.equal((row.tree as Element).props.style.alignItems, "flex-start", "the text columns keep their top alignment");
    const column = columnOf(row.tree);
    assert.equal(column.props.style.alignSelf, "stretch", "the column fills the row's height");
    assert.equal(column.props.style.justifyContent, "center", "and centers the mark vertically");
    assert.equal(column.props.style.alignItems, "center", "and horizontally in its fixed width");
    assert.equal(column.props.style.paddingTop, undefined, "no top padding to sit beside the title");
    assert.equal(column.props.style.width, 16, "the fixed slot the other rows line up with");
  }
  for (const row of [one, two, three]) {
    const estimate = findAll(row.tree, (props) => props.style?.minWidth === 44)[0];
    assert.equal(estimate?.props.style.textAlign, "right", "the estimate stays right-aligned");
  }
});

// #55: a working or done row's meta line already carries the estimate ("30m of
// est 1h", "took 1h, estimated 1h"), so the right-hand slot draws it only when
// no meta line does. The slot keeps its width, so the column still lines up.
test("the estimate slot is drawn only when the row's one meta line has no estimate to carry (#55)", () => {
  const h = harness();
  const slot = (tree: unknown) => findAll(tree, (props) => props.style?.minWidth === 44)[0];
  const working = render(h, ticket({ owner: undefined }));
  assert.match(working.text, /30m of est 1h/, "the working row's meta line carries the estimate");
  assert.equal(text(slot(working.tree)?.props.children), "", "and the slot does not repeat it");
  const done = render(h, ticket({ status: "done", workingSince: undefined, lastUpdateAt: undefined }));
  assert.match(done.text, /took 0m, estimated 1h/, "the done row says what it took against the estimate");
  assert.equal(text(slot(done.tree)?.props.children), "", "and the slot does not repeat it either");
  const waiting = render(h, ticket({ status: "not_started", workingSince: undefined, lastUpdateAt: undefined }));
  assert.equal(text(slot(waiting.tree)?.props.children), "1h", "a row with no meta line still shows its estimate");
  assert.equal(slot(waiting.tree)?.props.style.minWidth, 44, "the slot keeps its width, so the list still lines up");
});
