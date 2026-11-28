// #74: the ticket row says where a ticket is worked and where it is written up,
// on one line under its meta line. The source link opens the source itself,
// never the ticket it sits on.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, Fragment, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { PressableRow } from "./row.tsx";
import { elsewhere, githubSource, sourceShort, TicketOrigin, TicketWhere, useOwnerPlace, worktreeName } from "./ticket-origin.tsx";
import { TicketStoryView } from "./ticket-dialog.tsx";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";

const colors = orcaTheme.colors;

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: "T01",
  title: "T01: Signed URLs",
  estimateMin: 60,
  status: "working",
  statusSince: "2026-11-26T09:00:00.000Z",
  workingSince: "2026-11-26T09:00:00.000Z",
  lastUpdateAt: "2026-11-26T09:00:00.000Z",
  history: [],
  owner: { agentId: "pi-1", path: "/repo/worktrees/ticket-search-filters", claimed: true },
  ...overrides,
});

// The worker as the panel asks it: one workspace here, one on another worktree,
// and one Orca no longer lists.
const workspaces: Record<string, { name: string; directory: string } | null> = {
  "w-here": { name: "main-checkout", directory: "/repo/main" },
  "w-there": { name: "renamed-worktree", directory: "/repo/worktrees/ticket-search-filters" },
  "w-ticket": { name: "recorded-ticket", directory: "/repo/worktrees/recorded-ticket" },
  "w-gone": null,
};
// What the worker answers for a ticket's owner (#96): Orca's `agents.list`
// publishes the agent's native id, not the Orca id a claim records, so the row is
// found by the claim's workspace and kind. Keyed by both; null while Orca has no
// live agent of that kind in that workspace.
const liveAgents: Record<string, unknown> = {
  "pi-claim@w-ticket": {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-pi-ticket", name: "pi-ticket", path: "/repo/worktrees/pi-ticket" },
  },
};
const requests: [string, any][] = [];

async function mount(element: unknown) {
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: any) => {
        requests.push([name, input]);
        if (name === "adapter.workspace") return workspaces[input?.workspaceId] ?? null;
        if (name === "adapter.agent") return liveAgents[`${input?.agentId}@${input?.workspaceId}`] ?? null;
        if (name === "adapter.open-workspace") return { opened: Boolean(workspaces[input?.workspaceId]) };
        return null;
      },
    },
    host: { call: async () => undefined },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const render = (next: unknown) =>
    act(async () => void root.render(h(QueryClientProvider, { client }, h(Fragment, null, next as never))));
  await render(element);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return {
    container,
    text: () => container.textContent ?? "",
    async rerender(next: unknown) {
      await render(next);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    },
    unmount: () => act(async () => root.unmount()),
  };
}

test("a GitHub issue or pull request reads as its number, and any other link keeps the glyph's name", () => {
  assert.equal(sourceShort({ url: "https://github.com/Lilykos/orca-progress/issues/47" }), "#47");
  assert.equal(sourceShort({ url: "https://github.com/Lilykos/orca-progress/pull/74/files" }), "#74");
  assert.equal(sourceShort({ url: "https://www.github.com/o/r/issues/3#issuecomment-1" }), "#3");
  assert.equal(sourceShort({ url: "https://linear.app/acme/issue/ENG-12" }), null, "not a GitHub issue");
  assert.equal(sourceShort({ url: "https://github.com/o/r/discussions/9" }), null, "not an issue or a pull request");
  assert.equal(sourceShort({ path: "specs/01-login.md" }), null, "a local write-up has no number");
  assert.equal(sourceShort(undefined), null);
  assert.equal(worktreeName("/repo/worktrees/ticket-search-filters/"), "ticket-search-filters");
  assert.equal(worktreeName("C:\\repo\\local-verify"), "local-verify");
  assert.deepEqual(elsewhere({ name: "there", path: "/repo/worktrees/there/" }, "/repo/main"), { name: "there", path: "/repo/worktrees/there/" });
  assert.equal(elsewhere({ name: "home", path: "/repo/main/" }, "/repo/main"), null, "the panel's own worktree is not elsewhere");
});

// #96: the claim has to tell the worker where its owner works, because the Orca
// session id it recorded is not the id `agents.list` reports for that agent.
test("a live agent in another worktree is found through the claim's workspace and kind (#96)", async () => {
  requests.length = 0;
  const Probe = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const view = await mount(
    h(
      Probe,
      { value: ticket({ owner: { agentId: "pi-claim", workspaceId: "w-ticket", agentKind: "pi", path: "/repo/worktrees/recorded-ticket", claimed: true } }) },
    ),
  );
  const asked = requests.filter(([name]) => name === "adapter.agent").map(([, input]) => input);
  assert.deepEqual(
    asked.at(-1),
    { agentId: "pi-claim", workspaceId: "w-ticket", agentKind: "pi" },
    "the panel tells the worker the workspace and kind its claim recorded",
  );
  assert.match(view.text(), /"name":"pi-ticket"/, "the worktree Orca found the owner's live agent in");
  assert.doesNotMatch(view.text(), /recorded-ticket/, "not the workspace the claim alone names");
  await view.unmount();
});

// #96 F2: the id a #96 claim records is Orca's CLI form (`<setup>::<path>`), which
// the plugin's workspace API does not answer for. The client must not turn it into
// a workspace request, and the Open button must only ever receive the plugin id
// the worker resolved.
test("a CLI-form claim id never becomes a workspace request (#96 F2)", async () => {
  requests.length = 0;
  const Probe = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const Where = ({ value }: { value: Ticket }) => h(TicketWhere, { colors, ticket: value, place: useOwnerPlace(value) });
  const claim = { agentId: "pi-cli", workspaceId: "p-setup::/repo/worktrees/recorded-ticket", path: "/repo/worktrees/recorded-ticket", agentKind: "pi", claimed: true };
  const view = await mount(h(Probe, { value: ticket({ owner: claim }) }));
  assert.deepEqual(JSON.parse(view.text()), { name: "recorded-ticket", path: "/repo/worktrees/recorded-ticket" }, "the recorded worktree, from its path");
  assert.deepEqual(requests.filter(([name]) => name === "adapter.workspace"), [], "a claimed ticket asks Orca for no workspace of its own");
  // No agent placed, so no way to show it: the dialog names the path and offers no button.
  await view.rerender(h(Where, { value: ticket({ owner: claim }) }));
  assert.match(view.text(), /recorded-ticket/);
  assert.equal([...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")), undefined, "no button for an id the worker did not resolve");
  await view.unmount();
});

test("the Open workspace button receives the plugin id the worker resolved (#96 F2)", async (t) => {
  requests.length = 0;
  liveAgents["pi-cli@@p-setup::/repo/worktrees/recorded-ticket"] = {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "identity:wt2:local:ticket", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  };
  const claim = { agentId: "pi-cli@", workspaceId: "p-setup::/repo/worktrees/recorded-ticket", path: "/repo/worktrees/recorded-ticket", agentKind: "pi", claimed: true };
  const Where = ({ value }: { value: Ticket }) => h(TicketWhere, { colors, ticket: value, place: useOwnerPlace(value) });
  const view = await mount(h(Where, { value: ticket({ owner: claim }) }));
  t.after(() => view.unmount());
  assert.match(view.text(), /ticket-tabs/, "the worktree the worker placed");
  const open = [...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")) as HTMLElement | undefined;
  assert.ok(open, "the resolved workspace is one a person can show");
  await act(async () => void open.click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace").at(-1), ["adapter.open-workspace", { workspaceId: "identity:wt2:local:ticket" }]);
  assert.deepEqual(requests.filter(([name]) => name === "adapter.workspace"), [], "still no workspace request for the claim's own id");
  delete liveAgents["pi-cli@@p-setup::/repo/worktrees/recorded-ticket"];
});

test("the owner's worktree comes from Orca's current name, or from the claim when Orca has forgotten it", async () => {
  requests.length = 0;
  const Probe = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const view = await mount(h(Probe, { value: ticket({ owner: { agentId: "pi-1", workspaceId: "w-there", claimed: true } }) }));
  assert.match(view.text(), /"name":"renamed-worktree"/, "a renamed worktree shows its new name");
  assert.match(view.text(), /"path":"\/repo\/worktrees\/ticket-search-filters"/);
  // A workspace Orca no longer lists still names the recorded worktree.
  await view.rerender(h(Probe, { value: ticket({ owner: { agentId: "pi-1", workspaceId: "w-gone", path: "/repo/worktrees/old-one", claimed: true } }) }));
  assert.match(view.text(), /"name":"old-one"/);
  // A claim recorded outside Orca has only its path.
  await view.rerender(h(Probe, { value: ticket({ owner: { agentId: "pi-1", path: "/repo/worktrees/local-verify", claimed: true } }) }));
  assert.match(view.text(), /"name":"local-verify"/);
  // No claim, no owner: nothing to resolve, and nothing asked of Orca.
  requests.length = 0;
  await view.rerender(h(Probe, { value: ticket({ owner: undefined }) }));
  assert.equal(view.text(), "null");
  assert.deepEqual(requests.filter(([name]) => name === "adapter.workspace"), [], "an unclaimed row asks Orca for no workspace");
  await view.unmount();
});

// #89: the worker finds the owner's session in the worktree it runs in, which is
// often not the one the claim recorded (a claim from the coordinator's checkout
// names its own path, or none). That live workspace is the honest one.
test("the worktree Orca found the owner in wins over the claim's recorded path and workspace", async (t) => {
  requests.length = 0;
  // Keyed by the claim's workspace and kind, as the worker matches a Pi owner (#96).
  liveAgents["pi-1@w-there"] = {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-live", name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs" },
  };
  liveAgents["pi-1@undefined"] = liveAgents["pi-1@w-there"];
  const Place = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const Where = ({ value }: { value: Ticket }) => h(TicketWhere, { colors, ticket: value, place: useOwnerPlace(value) });
  // The claim recorded the coordinator's checkout and no workspace id.
  const view = await mount(h(Place, { value: ticket({ owner: { agentId: "pi-1", path: "/repo/main", claimed: true } }) }));
  t.after(() => view.unmount());
  assert.deepEqual(JSON.parse(view.text()), { name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs", id: "w-live" });
  // A claim naming another workspace is still overridden by the live session's.
  const claimHere = ticket({ owner: { agentId: "pi-1", workspaceId: "w-there", path: "/repo/main", claimed: true } });
  await view.rerender(h(Place, { value: claimHere }));
  assert.deepEqual(JSON.parse(view.text()), { name: "ticket-tabs", path: "/repo/worktrees/ticket-tabs", id: "w-live" });
  // The dialog's Where line names that worktree, and its Open workspace shows it.
  await view.rerender(h(Where, { value: claimHere }));
  assert.match(view.text(), /ticket-tabs/);
  assert.doesNotMatch(view.text(), /renamed-worktree/, "not the workspace the claim named");
  const open = [...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")) as HTMLElement;
  assert.ok(open, "the live workspace is one a person can show");
  await act(async () => void open.click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace"), [
    ["adapter.open-workspace", { workspaceId: "w-live" }],
  ]);
  delete liveAgents["pi-1@w-there"];
  delete liveAgents["pi-1@undefined"];
});

// #163: a Claude Code subagent inherits its parent's session, so Orca finds the
// coordinator's live agent for it. Its claim recorded the subagent's own checkout,
// nested in that workspace under .claude/worktrees/, and the row names that, not the
// coordinator's workspace; opening still shows the workspace Orca knows.
test("a subagent's own checkout inside the live session's workspace is what the row names", async (t) => {
  liveAgents["claude-1@undefined"] = {
    title: "Coordinator",
    agent: "claude",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-here", name: "main-checkout", path: "/repo/main" },
  };
  t.after(() => delete liveAgents["claude-1@undefined"]);
  const Place = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const nested = "/repo/main/.claude/worktrees/agent-a1";
  const view = await mount(h(Place, { value: ticket({ owner: { agentId: "claude-1", path: nested, claimed: true } }) }));
  t.after(() => view.unmount());
  assert.deepEqual(JSON.parse(view.text()), { id: "w-here", name: "agent-a1", path: nested });
  assert.ok(elsewhere(JSON.parse(view.text()), "/repo/main"), "the row names it although the session is the panel's own workspace");
  // A recorded path that is merely the session's own, or outside it, still yields to the session (#89).
  await view.rerender(h(Place, { value: ticket({ owner: { agentId: "claude-1", path: "/repo/other/.claude/worktrees/x", claimed: true } }) }));
  assert.deepEqual(JSON.parse(view.text()), { id: "w-here", name: "main-checkout", path: "/repo/main" });
});

// A session Orca has no live agent for leaves the claim as the best answer, as
// before (#74, #89).
test("without a live workspace the claim's recorded workspace is still the answer", async (t) => {
  delete liveAgents["pi-1@w-there"];
  delete liveAgents["pi-1@undefined"];
  const view = await mount(
    h(TicketWhere, {
      colors,
      ticket: ticket({ owner: { agentId: "pi-1", workspaceId: "w-there", path: "/repo/main", claimed: true } }),
      place: { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" },
    }),
  );
  t.after(() => view.unmount());
  assert.match(view.text(), /renamed-worktree/);
  const open = [...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")) as HTMLElement;
  await act(async () => void open.click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace").at(-1), ["adapter.open-workspace", { workspaceId: "w-there" }]);
});

test("line 3 names the owner's mark, its worktree and the write-up, joined and each only when real", async () => {
  const place = { name: "ticket-search-filters", path: "/repo/worktrees/ticket-search-filters" };
  const view = await mount(
    h(TicketOrigin, {
      colors,
      ticket: ticket({ source: { url: "https://github.com/Lilykos/orca-progress/issues/49" } }),
      place,
      agentKind: "pi",
      ownRoot: "/repo/main",
      onOpenSource() {},
    }),
  );
  assert.equal(view.container.querySelector("[title=\"Pi\"]") !== null, true, "the Pi brand mark names itself");
  assert.equal(view.text(), " · ticket-search-filters · #49", "mark, worktree and write-up, in that order");
  // The same ticket is not "elsewhere" once the panel reads that worktree.
  await view.rerender(
    h(TicketOrigin, { colors, ticket: ticket(), place, agentKind: "claude", ownRoot: "/repo/worktrees/ticket-search-filters/" }),
  );
  assert.equal(view.container.querySelector("[title=\"Claude\"]") !== null, true, "only the owner's mark, since the worktree is the panel's own");
  assert.equal(view.text(), "");
  // A non-working row with a write-up keeps just the link.
  await view.rerender(
    h(TicketOrigin, {
      colors,
      ticket: ticket({ status: "not_started", owner: undefined, source: { url: "https://linear.app/acme/issue/ENG-12" } }),
      place: null,
      ownRoot: "/repo/main",
    }),
  );
  assert.equal(view.text(), "", "a link glyph carries no text, only its name");
  assert.equal((view.container.querySelector("[role=link]") as HTMLElement).getAttribute("aria-label"), "Open source");
  // Nothing to say: no mark, no place, no write-up.
  await view.rerender(h(TicketOrigin, { colors, ticket: ticket({ owner: undefined }), place: null, ownRoot: "/repo/main" }));
  assert.equal(view.container.childElementCount, 0);
  await view.unmount();
});

test("pressing the source on the row opens the source, not the ticket it sits on", async () => {
  let rowPresses = 0;
  let opened = 0;
  const view = await mount(
    h(PressableRow, {
      colors,
      onPress: () => void rowPresses++,
      children: h(TicketOrigin, {
        colors,
        ticket: ticket({ source: { url: "https://github.com/Lilykos/orca-progress/issues/47" } }),
        place: { name: "ticket-search-filters", path: "/repo/worktrees/ticket-search-filters" },
        ownRoot: "/repo/main",
        onOpenSource: () => void opened++,
      }),
    }),
  );
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.ok(link, "the source is its own pressable link");
  assert.equal(link.getAttribute("aria-label"), "Open issue #47 on GitHub");
  await act(async () => void link.click());
  assert.equal(opened, 1, "the source opens");
  assert.equal(rowPresses, 0, "the ticket's own row press did not also fire");
  await view.unmount();
});

test("the dialog gives the full path, and shows the workspace only when a person presses it", async () => {
  requests.length = 0;
  const place = { name: "ticket-search-filters", path: "/repo/worktrees/ticket-search-filters" };
  const view = await mount(h(TicketWhere, { colors, ticket: ticket({ owner: { agentId: "pi-1", workspaceId: "w-there", claimed: true } }), place }));
  assert.match(view.text(), /ticket-search-filters/);
  assert.match(view.text(), new RegExp(place.path.replace(/[/\\]/g, ".")), "the full path is in the dialog");
  assert.equal(requests.filter(([name]) => name === "adapter.open-workspace").length, 0, "rendering opens nothing");
  const open = [...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")) as HTMLElement;
  assert.ok(open, "the way there is an explicit action");
  await act(async () => void open.click());
  assert.deepEqual(
    requests.filter(([name]) => name === "adapter.open-workspace"),
    [["adapter.open-workspace", { workspaceId: "w-there" }]],
    "only the press asks Orca to show that workspace",
  );
  // A worktree outside Orca has a path but no workspace to open.
  await view.rerender(h(TicketWhere, { colors, ticket: ticket(), place }));
  assert.match(view.text(), /ticket-search-filters/);
  assert.equal([...view.container.querySelectorAll("[role=button]")].some((node) => /Open workspace/.test(node.textContent ?? "")), false);
  // No place: the dialog says nothing, so the note there is the whole story.
  await view.rerender(h(TicketWhere, { colors, ticket: ticket({ owner: undefined }), place: null }));
  assert.equal(view.container.childElementCount, 0);
  await view.unmount();
});

// #110: the source is a link you can tell is one. The number takes the theme
// accent, a small muted external-link glyph follows it, hover underlines it and
// keyboard focus draws #59's ring. The name says what it opens.
function decoration(node: HTMLElement): string {
  return node.style.getPropertyValue("text-decoration-line") || node.style.textDecorationLine || node.style.textDecoration || "";
}
function ring(node: HTMLElement): string {
  return `${node.style.outline} ${node.style.outlineWidth} ${node.style.outlineStyle} ${node.style.outlineColor}`;
}

test("the row's source looks like a link, with the accent, glyph, pointer, hover and focus ring (#110)", async (t) => {
  const view = await mount(
    h(TicketOrigin, {
      colors,
      ticket: ticket({ source: { url: "https://github.com/Lilykos/orca-progress/issues/49" } }),
      place: null,
      ownRoot: "/repo/main",
      onOpenSource() {},
    }),
  );
  t.after(() => view.unmount());
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.ok(link, "the source is its own link");
  assert.equal(link.getAttribute("aria-label"), "Open issue #49 on GitHub");
  const number = [...link.querySelectorAll("*")].find((node) => node.textContent === "#49" && node.children.length === 0) as HTMLElement;
  assert.ok(number, "the issue number is the link's text");
  assert.equal(number.style.color, colors.accent, "the number takes the theme accent, a concrete style value");
  assert.equal(number.style.fontSize, "12px", "and stays compact for line 3");
  assert.equal(decoration(number), "none", "no underline at rest");
  const glyph = link.querySelector("svg") as SVGElement | null;
  assert.ok(glyph, "an external-link glyph follows the number");
  assert.equal(glyph.getAttribute("width"), "10", "the glyph is small");
  assert.equal(glyph.getAttribute("stroke"), colors.foregroundMuted, "and stays muted");
  assert.equal(link.style.cursor, "pointer", "the pointer says it can be pressed");
  await act(async () => void link.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false })));
  assert.equal(decoration(number), "underline", "hover underlines the number");
  await act(async () => void link.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false })));
  assert.equal(decoration(number), "none", "the underline leaves with the pointer");
  assert.doesNotMatch(ring(link), /2px/, "no ring before focus");
  await act(async () => void link.focus());
  assert.match(ring(link), /2px/, "keyboard focus draws a visible ring");
  assert.match(ring(link), /solid/, "a solid outline, not a browser default");
  assert.ok(ring(link).includes(colors.accent), "the ring is the theme accent");
  await act(async () => void link.blur());
  assert.doesNotMatch(ring(link), /2px/, "the ring leaves with focus");
});

test("a pull request says so, and any other source keeps the glyph alone with a plain name (#110)", async (t) => {
  const view = await mount(
    h(TicketOrigin, {
      colors,
      ticket: ticket({ source: { url: "https://github.com/Lilykos/orca-progress/pull/74/files" } }),
      place: null,
      ownRoot: "/repo/main",
      onOpenSource() {},
    }),
  );
  t.after(() => view.unmount());
  assert.equal((view.container.querySelector("[role=link]") as HTMLElement).getAttribute("aria-label"), "Open pull request #74 on GitHub");
  // A non-GitHub link has no short number to draw: the glyph carries the name.
  await view.rerender(
    h(TicketOrigin, {
      colors,
      ticket: ticket({ source: { url: "https://linear.app/acme/issue/ENG-12" } }),
      place: null,
      ownRoot: "/repo/main",
      onOpenSource() {},
    }),
  );
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.equal(link.getAttribute("aria-label"), "Open source");
  assert.equal(link.textContent, "", "the glyph carries no text");
  const glyph = link.querySelector("svg") as SVGElement;
  assert.equal(glyph.getAttribute("stroke"), colors.accent, "with no text, the glyph itself takes the accent so it reads as a link");
  assert.deepEqual(githubSource({ url: "https://github.com/o/r/issues/3#issuecomment-1" }), { kind: "issue", number: "3" });
  assert.equal(githubSource({ url: "https://github.com/o/r/discussions/9" }), null);
});

// The dialog's source is drawn by its write-up tab's footer (#74). It gets the
// same link treatment, and pressing it still opens the source itself.
function dashboardFor(value: Ticket): Dashboard {
  return {
    run: { title: "Run", itemLabel: "Ticket", startedAt: "2026-11-26T09:00:00.000Z" },
    updatedAt: "2026-11-26T10:00:00.000Z",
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

test("the ticket dialog's source is the same link, and pressing it opens the source (#110)", async (t) => {
  const opened: [string, string][] = [];
  const value = ticket({ source: { url: "https://github.com/Lilykos/orca-progress/issues/49" } });
  const view = await mount(
    h(TicketStoryView, {
      colors,
      dashboard: dashboardFor(value),
      ticket: value,
      now: Date.parse("2026-11-26T10:00:00.000Z"),
      liveness: "running",
      compact: false,
      context: { workspaceId: "w-1", workspaceDirectory: "/repo/main" },
      onOpenAttachment: (attachment: { ref: string; title: string }) => void opened.push([attachment.ref, attachment.title]),
      onOpenQuestion() {},
    }),
  );
  t.after(() => view.unmount());
  const link = view.container.querySelector("[role=link][aria-label=\"Open issue #49 on GitHub\"]") as HTMLElement | null;
  assert.ok(link, "the dialog's source is a link with the same name");
  const number = [...link.querySelectorAll("*")].find((node) => node.textContent === "#49" && node.children.length === 0) as HTMLElement;
  assert.equal(number.style.color, colors.accent);
  assert.equal((link.querySelector("svg") as SVGElement).getAttribute("stroke"), colors.foregroundMuted);
  await act(async () => void link.click());
  assert.deepEqual(opened, [["T01.source", "49"]], "the press opens the source itself");
});
