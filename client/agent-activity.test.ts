import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import { contextCurrentValue } from "../test-support/react-context.ts";
import type { AgentSnapshot } from "../adapter/client-core.ts";
import type { Ticket } from "../shared/dashboard.ts";
import { LABEL_INK } from "./ticket-colors.ts";

// Agent activity and Progress reporting are different facts (#48): the row says
// what the ticket's own agent is doing and, separately, when Progress last heard
// about the ticket. Another agent in the workspace is not the ticket's owner.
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
  "TicketStatusIcon",
  "OwnerState",
  "WorkingIcon",
  "WorkingIndicator",
  "AgentMark",
  "NamedMark",
  "RowLink",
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

function harness(narrow = false) {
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
  // What the row asked Orca to do: only a press opens a workspace.
  const requests: unknown[][] = [];
  const pluginClient: Record<string, unknown> = {
    useAgentQuery: (owner: unknown) => (asked.push(owner), answer),
    orcaFrame: () => ({ plugin: { request: async (name: string, input: unknown) => (requests.push([name, input]), { opened: true }) } }),
    useAgentQueries: () => [],
    useAgent: () => null,
    useSettings: () => ({ status: "ready", values: { workingIndicator: indicator }, revision: "r1", saving: false, saveError: null }),
    // The claim's workspace, as Orca names it now (#74).
    useWorkspace: (_id: string, select: (workspace: { name: string; directory: string }) => unknown) =>
      select({ name: "ticket-search-filters", directory: "/repo/worktrees/ticket-search-filters" }),
    // No path is listed for these claims (#279).
    useWorkspaceByPath: () => null,
  };
  const h = clientHarness(directory, {
    react: {
      ...React,
      // No provider is mounted, so every context reads its own default (#55). The narrow
      // context is the only one whose default is false, so only it takes the `narrow` switch.
      useContext: (context: unknown) => { const value = contextCurrentValue(context); return value === false ? narrow : (value ?? null); },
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
    requests,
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
    points: 3,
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
  reporting?: { ticketId: string; title: string; since: string },
  extra: { onOpen?(): void; onOpenSource?(): void; ownRoot?: string; deliverables?: number } = {},
) {
  const { TicketRow } = h.h.load("client/ticket-row.tsx");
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
    // A plain still dot: a filled dot at the one still-dot opacity (0.6, #302), unlike the ring's border.
    plainDots: findAll(tree, (props) => props.style?.opacity === 0.6 && Boolean(props.style?.backgroundColor)).length,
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
  assert.ok(row.labels.some((label) => /Working in ticket-tabs/.test(String(label))), "the spoken label names the worktree Orca found it in");
  assert.doesNotMatch(row.text, /ticket-tabs|ticket-search-filters/, "the row no longer draws a worktree, and not the one the panel or its claim names");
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
  assert.match(row.text, /Build · Pi/, "line 2: the stage pill, a dot, then the owner's chat (owner request)");
  assert.match(row.text, /Running 3h.*Updated 3h ago/, "line 3: the running time, then the last update; no estimate on the row");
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
  assert.match(row.text, /Build/, "the ticket's own stage still shows");
  assert.match(row.text, /Running 3h/, "and its time");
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
  const gap = { ticketId: "T01", title: "T01: Signed URLs", since: "2026-11-26T09:00:00.000Z" };
  const row = render(h, ticket({ owner: { agentId: "agent-a", claimed: false } }), gap);
  assert.match(row.text, /Quiet 3h/, "the quiet is on the third line, as a label and value");
  assert.doesNotMatch(row.text, /stuck|blocked|overdue/i);
  assert.ok(row.labels.some((_label) => /Pi is working on /), "the agent can be working while Progress is quiet");
});

// #74: the row itself carries the owner's mark, the working indicator (#103), the
// chat it is worked in and its source link.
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
      source: { url: "https://github.com/Lilykos/fishbone-progress/issues/47" },
    }),
    undefined,
    { onOpenSource: () => void opened++ },
  );
  assert.ok(row.labels.some((label) => /Working in ticket-search-filters/.test(String(label))), "the worktree it is worked in, spoken");
  assert.doesNotMatch(row.text, /ticket-search-filters/, "not drawn on the row");
  assert.match(row.text, /#47/, "its GitHub issue");
  const source = row.links.find((link) => link.props.accessibilityLabel === "Open issue #47 on GitHub");
  assert.ok(source, "the issue is the row's own press");
  source.props.onPress({ stopPropagation() {} });
  assert.equal(opened, 1, "the row's source opens it");
});

test("a note is spoken while nothing else names the row, and drawn only as a blocked or skipped reason", () => {
  const h = harness();
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const label = (row: { labels: unknown[] }) => row.labels.map(String).join(" | ");
  // Named by a worktree or a write-up: the note is in the dialog, not drawn, not spoken.
  const named = render(h, ticket({ owner: { agentId: "agent-a", workspaceId: "w-2", claimed: true }, note: "Long note" }));
  assert.doesNotMatch(named.text, /Long note/);
  assert.doesNotMatch(label(named), /Long note/);
  // No workspace and no source: the note is the only thing left to say, so it is spoken.
  const bare = render(h, ticket({ owner: { agentId: "agent-a", claimed: true }, note: "Long note" }));
  assert.match(label(bare), /Long note/);
  assert.doesNotMatch(bare.text, /Long note/, "a working row draws no note");
  // A blocked row says its reason on line 2, where the note used to be.
  const blocked = render(h, ticket({ status: "blocked", note: "Long note" }));
  assert.match(blocked.text, /Blocked.*Long note/);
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

  // #276: the owner's brand no longer picks the style; the chosen one is drawn for every brand.
  h.setIndicator("sparkle");
  h.setAgent({ title: "Claude", agent: "claude", requiresAttention: false, attentionReason: null, status: "running" });
  const claude = render(h, ticket({ owner: { agentId: "agent-claude", claimed: false } }));
  assert.deepEqual(claude.working, ["working-indicator-sparkle"], "Claude draws the chosen sparkle");
  h.setAgent({ title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" });
  const pi = render(h, ticket({ owner: { agentId: "agent-pi", claimed: false } }));
  assert.deepEqual(pi.working, ["working-indicator-sparkle"], "Pi draws the chosen sparkle too");
});

// Owner extra: the state column is centered both ways against the whole row, so
// it sits at the row's middle whether the row is one, two or three lines tall;
// the title and the lines under it stay left-aligned.
test("the status column is centered against one-, two- and three-line rows", () => {
  const h = harness();
  // Every row now says its state (owner request), so the shortest row has two lines: the
  // title and its state. A working row with its time and a source has three.
  const rows = render(h, ticket({ owner: undefined, status: "not_started", workingSince: undefined, lastUpdateAt: undefined }));
  const columnOf = (tree: unknown) => {
    const [column] = findAll(tree, (props) => props.style?.width === 16 && typeof props.accessibilityLabel === "string");
    assert.ok(column, "the row has its fixed-width state column");
    return column;
  };
  const one = rows;
  const two = render(h, ticket({ owner: undefined, status: "working", stage: "Build", workingSince: undefined, lastUpdateAt: undefined }));
  const three = render(h, ticket({ owner: undefined, stage: "Build", source: { url: "https://github.com/Lilykos/fishbone-progress/issues/103" } }));
  const content = (tree: unknown) => findAll(tree, (props) => props.style?.flex === 1 && props.style?.minWidth === 0)[0];
  const lines = (tree: unknown) => ((content(tree)?.props.children ?? []) as unknown[]).filter(Boolean).length;
  assert.equal(lines(one.tree), 2, "a two-line row: the title and Added");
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
});

// The estimate column is gone (owner request): the row draws no estimate, and the
// spoken label keeps the size in points (#230).
test("the row draws no estimate column, and the label still states the size", () => {
  const h = harness();
  const row = render(h, ticket({ owner: undefined }));
  assert.equal(findAll(row.tree, (props) => props.style?.minWidth === 44).length, 0, "no estimate slot");
  assert.doesNotMatch(row.text, /of est|of a 1h|est /);
  assert.match(row.labels.map(String).join(" | "), /3 points/, "the spoken label keeps the size");
});

// The approved task row (owner request): line 2 reads the state, the owner's chat
// (which opens its workspace), a permission wait and the issue; line 3 reads the
// time. The estimate column is gone; the spoken label keeps every fact.
const at = (hhmm: string) => `2026-11-26T${hhmm}:00.000Z`;
const chat = (title: string | null, extra: Record<string, unknown> = {}) =>
  ({
    title,
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-chat", name: "mac-e1", path: "/repo/worktrees/mac-e1" },
    ...extra,
  }) as AgentSnapshot;
const owned = { agentId: "agent-a", workspaceId: "w-chat", claimed: true };
const issue = { url: "https://github.com/Lilykos/fishbone-progress/issues/829" };
const colorOf = (row: { tree: unknown }, startsWith: string) =>
  findAll(row.tree, (props) => typeof props.children === "string" && props.children.startsWith(startsWith)).map((element) => element.props.style?.color);

test("line 2 of a working row reads stage · chat · issue, and only the chat and the issue are presses", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  let rowOpened = 0;
  let sourceOpened = 0;
  const row = render(h, ticket({ stage: "Build", stageSince: at("11:00"), owner: owned, source: issue }), undefined, {
    onOpen: () => void rowOpened++,
    onOpenSource: () => void sourceOpened++,
  });
  assert.match(row.text, /Build · Mac E1 paging · #829/, "stage, chat title, issue, in that order, joined");
  const chatLink = row.links.find((link) => link.props.accessibilityLabel === "Open workspace");
  const issueLink = row.links.find((link) => link.props.accessibilityLabel === "Open issue #829 on GitHub");
  assert.ok(chatLink, "the chat title is a press of its own");
  assert.ok(issueLink, "and so is the issue");
  // The chat press opens the owner's workspace, the way the dialog's button does, and never the ticket.
  let stopped = 0;
  chatLink.props.onPress({ stopPropagation: () => void stopped++ });
  assert.equal(JSON.stringify(h.requests.at(-1)), JSON.stringify(["adapter.open-workspace", { workspaceId: "w-chat" }]));
  assert.equal(stopped, 1, "the press is stopped where it lands");
  assert.equal(rowOpened, 0, "the ticket does not open");
  // The issue press opens the source, and not the ticket either.
  issueLink.props.onPress({ stopPropagation() {} });
  assert.equal(sourceOpened, 1);
  assert.equal(rowOpened, 0);
});

// Owner report: a link that said "source" did nothing. A non-GitHub source names
// itself, and one outside the workspace (which the worker will not open) is not a link.
test("a source names itself, and one outside the workspace is plain text, not a link", () => {
  const h = harness();
  const inside = render(h, ticket({ status: "not_started", owner: undefined, source: { path: "docs/spec.md" } }), undefined, { ownRoot: "/repo/main" });
  assert.match(inside.text, /spec\.md/, "a file in the workspace is named by its file name");
  assert.doesNotMatch(inside.text, /\bsource\b/, "never the bare word source");
  assert.ok(inside.links.some((link) => /spec\.md/.test(String(link.props.accessibilityLabel))), "and it is a press that names what it opens");
  const labelled = render(h, ticket({ status: "not_started", owner: undefined, source: { url: "https://example.com/plan", label: "Release plan" } }));
  assert.match(labelled.text, /Release plan/, "a source with a label shows the label");
  const outside = render(h, ticket({ status: "not_started", owner: undefined, source: { path: "/Users/me/Library/scratch/mock.html" } }), undefined, { ownRoot: "/repo/main" });
  assert.match(outside.text, /mock\.html/, "a source outside the workspace is still named");
  assert.equal(outside.links.length, 0, "but it is not a press: the worker will not open a file outside the workspace");
  assert.ok(outside.labels.some((label) => /mock\.html/.test(String(label)) && !/Open mock/.test(String(label))), "and its spoken label names it without offering to open it");
});

test("a working task with no stage yet still says Working, and an added task says Added (owner: every row shows its state)", () => {
  const h = harness();
  const working = render(h, ticket({ status: "working", stage: undefined, stageSince: undefined, owner: owned }));
  assert.match(working.text, /Working/, "a claimed task with no stage shows a Working state");
  const staged = render(h, ticket({ status: "working", stage: "Build", owner: owned }));
  assert.doesNotMatch(staged.text, /Working/, "a task with a stage shows the stage, not Working");
  const added = render(h, ticket({ status: "not_started", owner: undefined, workingSince: undefined, lastUpdateAt: undefined }));
  assert.match(added.text, /Added/, "a task that was added and not started says Added");
  assert.doesNotMatch(added.text, /Running|Updated|Took/, "and has no time line");
  const waiting = render(h, ticket({ status: "not_started", waitingFor: { id: "T04", title: "Gear menu" }, owner: undefined }));
  assert.doesNotMatch(waiting.text, /Added/, "a waiting task says what it waits for instead");
  const done = render(h, ticket({ status: "done", owner: undefined }));
  assert.doesNotMatch(done.text, /Added|Working/, "a done task has neither");
});

test("the run's time is labelled like a row's facts: a small TOOK or WORKED label, bold value (#230: no estimate label)", () => {
  const h = harness();
  const { ProgressBar } = h.h.load("client/progress-bar-view.tsx");
  const bar = (progress: Record<string, unknown>, tickets: unknown[] = []) => {
    h.remount();
    return expand(ProgressBar({ colors, progress: { percent: 100, donePoints: 3, totalPoints: 3, forecastLeftMin: null, segments: [], ...progress } as never, tickets: tickets as never, now, liveness: "paused", reporting: [] }));
  };
  const done = bar({ tookMin: 25 });
  assert.match(text(done), /Took 25m/);
  assert.doesNotMatch(text(done), /Estimated/, "no minute estimate on the run any more (#230)");
  assert.doesNotMatch(text(done), /took 25m, estimated/, "no longer one muted sentence");
  const labels = findAll(done, (props) => props.style?.textTransform === "uppercase" && props.style?.fontSize === 9.5);
  assert.deepEqual(labels.map((label) => String(label.props.children).trim()), ["Done", "Took"], "the rows' small uppercase label style, the Done label on the left too");
  const values = findAll(done, (props) => props.style?.fontWeight === "600" && ["25m"].includes(String(props.children)));
  assert.equal(values.length, 1, "the value is semibold, as in a row");

  // A run still going: the time actually worked so far, from the tickets and the clock,
  // not the estimates of the finished ones (Verbatim read 9h 45m after about two hours).
  const t = (id: string, status: string, workedFrom: string, statusSince = "2026-11-26T12:00:00.000Z") =>
    ticket({ id, points: 8, status: status as never, workingSince: at(workedFrom), statusSince, history: [{ at: at(workedFrom), status: "working" as never }, ...(status === "done" ? [{ at: statusSince, status: "done" as never }] : [])] });
  const tickets = [t("T01", "done", "09:00", "2026-11-26T10:00:00.000Z"), t("T02", "working", "11:00")];
  const running = bar({ tookMin: undefined, donePoints: 8, totalPoints: 16, forecastLeftMin: null }, tickets);
  assert.match(text(running), /Worked 2h/, "1h done plus 1h running at 12:00");
  assert.doesNotMatch(text(running), /Estimated/);
  assert.doesNotMatch(text(running), /4h of 8h|4h 0m/, "not the done tickets' estimates");
});

// #231: the header's right side reads WORKED, and LEFT only once a forecast exists
// (three finished tickets); a finished run reads TOOK alone.
test("the header shows LEFT beside WORKED only when the forecast exists, and TOOK alone once done", () => {
  const h = harness();
  const { ProgressBar } = h.h.load("client/progress-bar-view.tsx");
  const bar = (progress: Record<string, unknown>, tickets: unknown[] = []) => {
    h.remount();
    return expand(ProgressBar({ colors, progress: { percent: 40, donePoints: 4, totalPoints: 10, segments: [], ...progress } as never, tickets: tickets as never, now, liveness: "running", reporting: [] }));
  };
  const t = (id: string, status: string, workedFrom: string, statusSince = "2026-11-26T12:00:00.000Z") =>
    ticket({ id, points: 2, status: status as never, workingSince: at(workedFrom), statusSince, history: [{ at: at(workedFrom), status: "working" as never }, ...(status === "done" ? [{ at: statusSince, status: "done" as never }] : [])] });
  const tickets = [t("T01", "done", "09:00", "2026-11-26T10:00:00.000Z"), t("T02", "working", "11:00")];

  const withForecast = bar({ forecastLeftMin: 130 }, tickets);
  assert.match(text(withForecast), /Worked 2h/, "the time worked stays");
  assert.match(text(withForecast), /Left ~2h 10m/, "LEFT, with a tilde: it is a forecast");
  const labels = findAll(withForecast, (props) => props.style?.textTransform === "uppercase" && props.style?.fontSize === 9.5);
  assert.deepEqual(labels.map((label) => String(label.props.children).trim()), ["Done", "Worked", "Left"], "the small uppercase label style, as the facts have it (the Done label leads, as before)");
  const group = findAll(withForecast, (props) => props.accessibilityLabel === "worked 2h, about 2h 10m left");
  assert.equal(group.length, 1, "the group reads as one sentence to a screen reader");

  const noForecast = bar({ forecastLeftMin: null }, tickets);
  assert.match(text(noForecast), /Worked 2h/);
  assert.doesNotMatch(text(noForecast), /Left/, "no LEFT before three tickets are done");

  const done = bar({ tookMin: 25, forecastLeftMin: 130, percent: 100, donePoints: 10, totalPoints: 10 }, tickets);
  assert.match(text(done), /Took 25m/);
  assert.doesNotMatch(text(done), /Left|Worked/, "a finished run reads TOOK alone");
});

test("the run header's left side reads DONE ~N%: the small uppercase label, the bold value, and a tilde until everything is done", () => {
  const left = (percent: number, narrow = false) => {
    const h = harness(narrow);
    const { ProgressBar } = h.h.load("client/progress-bar-view.tsx");
    const { FACT_LABEL_SIZE } = h.h.load("client/type-sizes.ts");
    const tree = expand(ProgressBar({ colors, progress: { percent, donePoints: 0, totalPoints: 7, forecastLeftMin: null, segments: [] } as never, tickets: [] as never, now, liveness: "paused", reporting: [] }));
    const [side] = findAll(tree, (props) => props.accessibilityLabel === `${percent}% of the points done`);
    assert.ok(side, "the left side is one sentence to a screen reader");
    const labels = findAll(side, (props) => props.style?.textTransform === "uppercase");
    const values = findAll(side, (props) => props.style?.fontWeight === "600");
    return { side, labels, values, FACT_LABEL_SIZE };
  };
  for (const narrow of [false, true]) {
    const at57 = left(57, narrow);
    assert.deepEqual(at57.labels.map((label) => String(label.props.children).trim()), ["Done"], "the label is the word Done");
    assert.equal(at57.labels[0]!.props.style.fontSize, at57.FACT_LABEL_SIZE, "in the small label size, as the facts' labels are");
    assert.deepEqual(at57.values.map((value) => String(value.props.children)), ["~57%"], "the bold value carries the tilde: it is a share of the points, not finished");
    assert.match(text(at57.side), /Done ~57%/, `narrow ${narrow}: the header reads DONE ~57%`);
    assert.equal(at57.side.props.accessibilityLabel, "57% of the points done", "one sentence for the group");
    assert.equal(left(100, narrow).values.map((value) => String(value.props.children))[0], "100%", "at 100 there is no tilde");
    assert.equal(left(0, narrow).values.map((value) => String(value.props.children))[0], "~0%", "a run that has started is still an estimate");
  }
});

test("the folded Done row says how long its tickets took, not the sum of their estimates (Verbatim read 9h 45m)", () => {
  const h = harness();
  const { FinishedRow } = h.h.load("client/ticket-row.tsx");
  const doneTicket = (id: string, from: string, to: string) =>
    ticket({
      id,
      points: 8,
      status: "done",
      statusSince: at(to),
      workingSince: at(from),
      history: [{ at: at(from), status: "working" as never }, { at: at(to), status: "done" as never }],
    });
  h.remount();
  const row = expand(FinishedRow({ colors, tickets: [doneTicket("T01", "09:00", "09:30"), doneTicket("T02", "09:30", "09:50")], onPress() {} }));
  assert.match(text(row), /2 done/);
  assert.match(text(row), /Took 50m/, "the time the two took");
  assert.doesNotMatch(text(row), /8h/, "not their 4h + 4h estimates");
});

test("on a narrow panel the folded Done row keeps its Took figure beside the count (#218)", () => {
  const doneTicket = (id: string, from: string, to: string) =>
    ticket({
      id,
      points: 8,
      status: "done",
      statusSince: at(to),
      workingSince: at(from),
      history: [{ at: at(from), status: "working" as never }, { at: at(to), status: "done" as never }],
    });
  const tickets = [doneTicket("T01", "09:00", "09:30"), doneTicket("T02", "09:30", "09:50"), ticket({ id: "T03", status: "skipped" as never })];
  const narrow = harness(true);
  narrow.remount();
  const row = expand(FinishedRowOf(narrow, tickets));
  assert.match(text(row), /2 done/, "the count stays");
  assert.match(text(row), /Took 50m/, "the figure is drawn on a narrow panel too");
  assert.match(text(row), /1 skipped/);
  const wide = harness(false);
  wide.remount();
  const wideRow = expand(FinishedRowOf(wide, tickets));
  assert.match(text(wideRow), /Took 50m/, "the wide layout is unchanged");
  assert.equal(text(row), text(wideRow), "the same words at either width");
});

function FinishedRowOf(h: ReturnType<typeof harness>, tickets: Ticket[]) {
  const { FinishedRow } = h.h.load("client/ticket-row.tsx");
  return FinishedRow({ colors, tickets, onPress() {} });
}

test("a waiting task says what it waits for, and has no third line", () => {
  const h = harness();
  const row = render(h, ticket({ status: "not_started", waitingFor: { id: "T04", title: "Gear menu" }, owner: undefined, statusSince: at("09:00") }));
  assert.match(row.text, /Waits for Task 04/);
  assert.doesNotMatch(row.text, /Running|Updated|Took/, "a waiting task has no time line");
});

test("a blocked task says why in the blocked colour, and keeps its time", () => {
  const h = harness();
  h.setAgent(chat("Release prep"));
  const row = render(
    h,
    ticket({ status: "blocked", note: "needs the Apple ID password", workingSince: at("10:00"), lastUpdateAt: at("11:20"), owner: owned }),
  );
  assert.match(row.text, /Blocked.*needs the Apple ID password · Release prep/);
  // Fishbone (guide §3.2): small text takes the danger ink, not the raw fill (raw red is under 4.5:1 on white).
  assert.deepEqual(colorOf(row, "needs the Apple ID password"), [`var(--fishbone-progress-ink, color-mix(in srgb, ${colors.statusDanger} 50%, ${colors.foreground}))`], "the reason takes the blocked colour's ink");
  assert.match(row.text, /Running 2h.*Updated 40m ago/);
  const plain = render(h, ticket({ status: "blocked", workingSince: at("10:00"), lastUpdateAt: at("11:20") }));
  assert.match(plain.text, /Blocked/, "plain Blocked when there is no reason");
  assert.doesNotMatch(plain.text, /Blocked:/);
});

test("a skipped task says why it was skipped, muted, with no time line", () => {
  const row = render(harness(), ticket({ status: "skipped", note: "dropped in #143", lastUpdateAt: at("11:00") }));
  assert.match(row.text, /Skipped: dropped in #143/);
  assert.doesNotMatch(row.text, /Running|Updated/);
  assert.match(render(harness(), ticket({ status: "skipped" })).text, /Skipped/);
});

test("a permission wait reads in the warning colour on line 2", () => {
  const h = harness();
  h.setAgent(chat("Cache cleanup", { requiresAttention: true, attentionReason: "permission" }));
  const row = render(h, ticket({ stage: "Build", owner: owned }));
  assert.match(row.text, /Build · Cache cleanup · waiting for your permission/);
  // Small text: the warning ink (the hue mixed halfway to the foreground), so it keeps 4.5:1.
  assert.deepEqual(colorOf(row, "waiting for your permission"), [`var(--fishbone-progress-ink, color-mix(in srgb, ${colors.statusWarning} 50%, ${colors.foreground}))`]);
});

// #279: a lost owner has no chat to press, but the worktree its claim names is
// still a listed workspace, so that worktree is the one press (a poll that misses
// the agent for one tick keeps its link the same way).
test("an owner Orca has lost reads agent unavailable in words, with no chat; its listed worktree is the one press", () => {
  const h = harness();
  h.setAgent(chat("Theatre polish"));
  render(h, ticket({ stage: "Build", owner: owned }));
  h.setAgent(null);
  const row = render(h, ticket({ stage: "Build", owner: owned, source: issue }));
  assert.match(row.text, /Build · agent unavailable · ticket-search-filters · #829/);
  assert.doesNotMatch(row.text, /Theatre polish/, "no chat title without a live agent");
  const opens = row.links.filter((link) => link.props.accessibilityLabel === "Open workspace");
  assert.equal(opens.length, 1, "the worktree opens its workspace");
  assert.equal(opens[0]!.props.onPress !== undefined, true);
});

test("no owner means no chat and no agent words, only the task's own line 2", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  const row = render(h, ticket({ stage: "Verify", owner: undefined }));
  assert.match(row.text, /Verify/);
  assert.doesNotMatch(row.text, /Mac E1 paging|unavailable/);
});

test("a working task's third line is its elapsed time and when it was last heard from", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  const row = render(h, ticket({ stage: "Build", workingSince: at("11:42"), lastUpdateAt: at("11:58"), owner: owned }));
  assert.match(row.text, /Build · Mac E1 paging/);
  assert.match(row.text, /Running 18m.*Updated 2m ago/);
});

test("a quiet working task says so in the warning colour, in place of its update", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  const reporting = { ticketId: "T01", title: "T01: Signed URLs", since: at("10:20") };
  const row = render(h, ticket({ stage: "Verify", workingSince: at("09:00"), lastUpdateAt: at("10:20"), owner: owned }), reporting);
  assert.match(row.text, /Running 3h/);
  assert.match(row.text, /Quiet 1h\s40m/, "the gap is named, with the no-break space unbroken durations use");
  assert.doesNotMatch(row.text, /Updated/);
  assert.deepEqual(colorOf(row, "Quiet"), [LABEL_INK.waiting], "on a light panel, QUIET takes the deeper amber (#255)");
});

const pillsOf = (row: { tree: unknown }) => findAll(row.tree, (props) => props.style?.borderRadius === 999);
const factLabels = (row: { tree: unknown }) => findAll(row.tree, (props) => props.style?.textTransform === "uppercase");
const factValues = (row: { tree: unknown }) => findAll(row.tree, (props) => props.style?.fontWeight === "600");

// The stage and the blocked state are pills (owner's design): the accent or danger
// colour at a low tint, with the reason in plain text after a blocked pill.
test("a working stage is an accent pill on line 2", () => {
  const h = harness();
  h.setAgent(chat("Release prep"));
  const row = render(h, ticket({ stage: "Build", workingSince: at("10:00"), lastUpdateAt: at("11:20"), owner: owned }));
  const pills = pillsOf(row);
  assert.deepEqual(pills.map((pill) => text(pill)), ["Build"], "the stage is the one pill");
  // #245: the word is the accent's ink (the accent pulled halfway to the foreground, so it keeps
  // 4.5:1 on its own tint in any theme), on a 14% tint (was the bare accent on 16%).
  const word = findAll(pills[0], (props) => props.children === "Build")[0]!;
  assert.equal(word.props.style.color, `var(--fishbone-progress-ink, color-mix(in srgb, ${colors.accent} 50%, ${colors.foreground}))`, "its text is the accent's ink");
  assert.match(String(pills[0]!.props.style.backgroundImage), /color-mix\(in srgb, #2563eb 14%/, "the accent tinted over the surface, as a gradient layer");
  assert.equal(pills[0]!.props.style.flexShrink, 1, "a stage pill may shrink to its own ellipsis inside its 60% cap (#189 review)");
});

test("a blocked task's pill is in the danger colour, and its reason follows in the same ink", () => {
  const h = harness();
  h.setAgent(chat("Release prep"));
  const row = render(h, ticket({ status: "blocked", note: "needs the Apple ID password", workingSince: at("10:00"), lastUpdateAt: at("11:20"), owner: owned }));
  const pills = pillsOf(row);
  assert.deepEqual(pills.map((pill) => text(pill)), ["Blocked"]);
  // #245: the pill's word is the danger colour's ink (was the bare danger colour), the reason stays plain red.
  const word = findAll(pills[0], (props) => props.children === "Blocked")[0]!;
  assert.equal(word.props.style.color, `var(--fishbone-progress-ink, color-mix(in srgb, ${colors.statusDanger} 50%, ${colors.foreground}))`, "the pill is the blocked colour's ink");
  assert.equal(pills[0]!.props.style.flexShrink, 0, "the pill never shrinks; only the reason gives way");
  const reason = findAll(row.tree, (props) => props.children === "needs the Apple ID password");
  assert.equal(reason.length, 1, "the reason is its own text");
  assert.equal(reason[0]!.props.style.color, `var(--fishbone-progress-ink, color-mix(in srgb, ${colors.statusDanger} 50%, ${colors.foreground}))`, "in the danger ink, like the pill");
  assert.equal(reason[0]!.props.style.borderRadius, undefined, "and it is not a pill");
});

test("a waiting or skipped task keeps its state as plain text, with no pill", () => {
  const waiting = render(harness(), ticket({ status: "not_started", waitingFor: { id: "T04", title: "Gear menu" }, owner: undefined }));
  assert.deepEqual(pillsOf(waiting), [], "no pill for a wait");
  assert.match(waiting.text, /Waits for Task 04/);
  const skipped = render(harness(), ticket({ status: "skipped", note: "dropped in #143" }));
  assert.deepEqual(pillsOf(skipped), [], "no pill for a skip");
  assert.match(skipped.text, /Skipped: dropped in #143/);
});

// Fishbone (guide §4, 220px): at Orca's narrowest sidebar the chat title has no room left, and
// its bare arrow pushed the issue number off the edge, so the row leaves the chat out (the dialog
// keeps it); line 3's label and value pairs wrap whole instead of being cut mid-word. The harness's
// narrow switch also drives the tight width (both contexts default to false).
test("on the narrowest panel a row leaves its chat out of line 2, and line 3's pairs wrap whole", () => {
  const wide = harness();
  wide.setAgent(chat("Cache cleanup"));
  assert.match(render(wide, ticket({ stage: "Build", owner: owned })).text, /Cache cleanup/, "a wider panel names the chat");
  const tight = harness(true);
  tight.setAgent(chat("Cache cleanup"));
  const row = render(tight, ticket({ stage: "Build", owner: owned }));
  assert.doesNotMatch(row.text, /Cache cleanup/, "the narrowest panel leaves it out");
  assert.match(row.text, /Build/, "and keeps the stage");
  assert.ok(findAll(row.tree, (props) => props.style?.flexWrap === "wrap").length > 0, "line 3 wraps its pairs");
});

test("line 3 pairs a small muted label with a semibold value, and a quiet pair turns amber", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  const working = render(h, ticket({ stage: "Build", workingSince: at("11:42"), lastUpdateAt: at("11:58"), owner: owned }));
  const labels = factLabels(working);
  assert.deepEqual(labels.map((label) => text(label)), ["Running ", "Updated "], "the labels, uppercased by the style, with a space before the value");
  assert.equal(labels[0]!.props.style.fontSize, 9.5, "small, one step below the 10.5 they were, so the numbers stand out");
  assert.equal(labels[0]!.props.style.color, colors.foregroundMuted, "muted");
  assert.deepEqual(factValues(working).map((value) => text(value)), ["18m", "2m ago"], "the values, semibold");
  const quiet = render(h, ticket({ stage: "Verify", workingSince: at("09:00"), lastUpdateAt: at("10:20"), owner: owned }), { ticketId: "T01", title: "T01: Signed URLs", since: at("10:20") });
  assert.deepEqual(factLabels(quiet).map((label) => text(label)), ["Running ", "Quiet "], "a quiet task says quiet where updated was");
  assert.deepEqual(factLabels(quiet).map((label) => label.props.style.color), [colors.foregroundMuted, LABEL_INK.waiting], "only the quiet pair is amber");
  assert.deepEqual(factValues(quiet).map((value) => value.props.style.color), [colors.foreground, LABEL_INK.waiting], "the quiet value is amber too");
});

test("a done task's line 3 is TOOK and DONE, the same pairs", () => {
  const done = render(harness(), ticket({ status: "done", workingSince: at("11:00"), statusSince: at("11:14"), owner: undefined }));
  assert.deepEqual(factLabels(done).map((label) => text(label)), ["Took ", "Done "]);
  const values = factValues(done).map((value) => text(value));
  assert.equal(values[0], "14m", "what it took");
  assert.match(values[1]!, /^\d{1,2}:\d{2}/, "the clock it was marked done");
});

test("a done task says what it took and when it was marked done", () => {
  const row = render(
    harness(),
    ticket({ status: "done", workingSince: at("11:00"), statusSince: at("11:14"), owner: undefined }),
  );
  assert.match(row.text, /Took 14m.*Done \S/);
  assert.doesNotMatch(row.text, /of est|est /, "no estimate on the row");
});

test("the estimate is gone from the row but still spoken, with the chat and the note", () => {
  const h = harness();
  h.setAgent(chat("Mac E1 paging"));
  const row = render(h, ticket({ stage: "Build", stageSince: at("11:00"), workingSince: at("11:42"), lastUpdateAt: at("11:58"), owner: owned }));
  assert.doesNotMatch(row.text, /of est|1h/, "the row draws no estimate");
  const label = row.labels.find((value) => /^T01 details/.test(String(value)));
  assert.match(String(label), /Active 18m, size 3 points/, "the spoken label still states the size and the real time");
  assert.match(String(label), /chat Mac E1 paging/, "and the chat title");
  const bare = render(harness(), ticket({ owner: { agentId: "agent-a", claimed: true }, note: "Long note" }));
  assert.match(String(bare.labels.find((value) => /^T01 details/.test(String(value)))), /Long note/, "and the note, while nothing else names the row");
});

test("the package icon draws only for a task with deliverables", () => {
  const h = harness();
  const none = render(h, ticket({ stage: "Build" }), undefined, { deliverables: 0 });
  assert.equal(none.labels.filter((value) => /deliverable/.test(String(value))).length, 0);
  const some = render(h, ticket({ stage: "Build" }), undefined, { deliverables: 2 });
  assert.deepEqual(some.labels.filter((value) => /deliverable/.test(String(value))), ["Has 2 deliverables"]);
});
