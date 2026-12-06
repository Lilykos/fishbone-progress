// #74: the ticket row says where a ticket is worked and where it is written up,
// on one line under its meta line. The source link opens the source itself,
// never the ticket it sits on.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, Fragment, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme, useAgentQuery } from "@getpaseo/plugin/client";
import { PressableRow } from "./row.tsx";
import { elsewhere, githubSource, RowLink, sourceName, sourceOpens, TicketWhere, useOwnerPlace, worktreeName } from "./ticket-origin.tsx";
import { TicketStoryView } from "./ticket-dialog.tsx";
import { ticketLines } from "./ticket-lines.tsx";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";

const colors = orcaTheme.colors;

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: "T01",
  title: "T01: Signed URLs",
  points: 3,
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
// #279: live sessions keyed by the Orca agent id alone, for the tests that poll
// one agent's session in and out, and the local workspaces Orca lists by path.
const liveByAgentId: Record<string, unknown> = {};
const listedByPath: Record<string, unknown> = {};
// #279 review: while `hold` is set, the worker's by-path answer waits, as a slow
// host call does, so a render can be checked before the answer lands.
const pathAnswers: { hold: Promise<void> | null } = { hold: null };
const requests: [string, any][] = [];

async function mount(element: unknown, shared?: QueryClient) {
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: any) => {
        requests.push([name, input]);
        if (name === "adapter.workspace") return workspaces[input?.workspaceId] ?? null;
        if (name === "adapter.agent") return liveAgents[`${input?.agentId}@${input?.workspaceId}`] ?? liveByAgentId[input?.agentId] ?? null;
        if (name === "adapter.workspace-by-path") {
          await pathAnswers.hold;
          return listedByPath[input?.path] ?? null;
        }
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
  // A shared client keeps the cache between mounts, as a re-mounted row has it (#279 review).
  const client = shared ?? new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const render = (next: unknown) =>
    act(async () => void root.render(h(QueryClientProvider, { client }, h(Fragment, null, next as never))));
  await render(element);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return {
    container,
    client,
    text: () => container.textContent ?? "",
    // One poll: every query refetches, as the panel's interval does (#279).
    async poll() {
      await act(async () => {
        await client.refetchQueries();
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    },
    // A poll that starts its refetches and does not wait for the answers: the
    // renders that follow are the ones a slow host call leaves on screen.
    async pollWithoutWaiting() {
      act(() => {
        void client.refetchQueries();
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    },
    async rerender(next: unknown) {
      await render(next);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    },
    unmount: () => act(async () => root.unmount()),
  };
}

test("a GitHub issue or pull request reads as its number, and any other source by its name", () => {
  assert.equal(sourceName({ url: "https://github.com/Lilykos/fishbone-progress/issues/47" }), "#47");
  assert.equal(sourceName({ url: "https://github.com/Lilykos/fishbone-progress/pull/74/files" }), "#74");
  assert.equal(sourceName({ url: "https://www.github.com/o/r/issues/3#issuecomment-1" }), "#3");
  assert.equal(sourceName({ url: "https://linear.app/acme/issue/ENG-12" }), "linear.app/…/ENG-12", "not a GitHub issue: its host and last part");
  assert.equal(sourceName({ url: "https://github.com/o/r/discussions/9" }), "github.com/…/9", "not an issue or a pull request");
  assert.equal(sourceName({ path: "specs/01-login.md" }), "01-login.md", "a local write-up by its file name");
  assert.equal(sourceName({ path: "specs/01-login.md", label: "Login spec" }), "Login spec", "its own label first");
  assert.equal(sourceOpens({ path: "specs/01-login.md" }, "/repo/main"), true, "a relative path is in the workspace");
  assert.equal(sourceOpens({ path: "/repo/main/docs/a.md" }, "/repo/main/"), true);
  assert.equal(sourceOpens({ path: "/repo/mainline/a.md" }, "/repo/main"), false, "a sibling folder with the same prefix is not inside");
  assert.equal(sourceOpens({ path: "/Users/me/scratch/mock.html" }, "/repo/main"), false, "outside the workspace");
  assert.equal(sourceOpens({ url: "https://example.com" }, "/repo/main"), true, "a link always opens");
  assert.equal(sourceOpens({ path: "../elsewhere/a.md" }, "/repo/main"), false, "a relative path that climbs out is refused, as the worker refuses it");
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

// #279: a claim that recorded only its path (Orca's CLI named no workspace when
// it ran) links when Orca lists that path as a local workspace, through the
// worker's by-path answer, which is that listed row and nothing else.
test("a path-only claim whose path Orca lists links to that workspace (#279)", async (t) => {
  requests.length = 0;
  listedByPath["/repo/worktrees/ticket-search-filters"] = { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" };
  t.after(() => delete listedByPath["/repo/worktrees/ticket-search-filters"]);
  const Probe = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const Where = ({ value }: { value: Ticket }) => h(TicketWhere, { colors, ticket: value, place: useOwnerPlace(value) });
  const claim = { agentId: "pi-path", path: "/repo/worktrees/ticket-search-filters", agentKind: "pi", claimed: true };
  const probe = await mount(h(Probe, { value: ticket({ owner: claim }) }));
  assert.deepEqual(JSON.parse(probe.text()), { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" }, "the listed workspace, so the row can open it");
  await probe.unmount();
  const view = await mount(h(Where, { value: ticket({ owner: claim }) }));
  t.after(() => view.unmount());
  assert.match(view.text(), /renamed-worktree/);
  const open = [...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")) as HTMLElement | undefined;
  assert.ok(open, "the listed workspace is one a person can show");
  await act(async () => void open.click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace").at(-1), ["adapter.open-workspace", { workspaceId: "w-there" }]);
  assert.deepEqual(requests.filter(([name]) => name === "adapter.workspace"), [], "no request for a workspace id the claim never had");
});

test("a path-only claim whose path Orca does not list stays plain text, with no button (#279)", async () => {
  const Where = ({ value }: { value: Ticket }) => h(TicketWhere, { colors, ticket: value, place: useOwnerPlace(value) });
  const view = await mount(h(Where, { value: ticket({ owner: { agentId: "pi-unlisted", path: "/repo/worktrees/local-verify", claimed: true } }) }));
  assert.match(view.text(), /local-verify/, "the worktree name, from the recorded path");
  assert.equal([...view.container.querySelectorAll("[role=button]")].find((node) => /Open workspace/.test(node.textContent ?? "")), undefined, "nothing to open");
  await view.unmount();
});

test("a live session wins over a path Orca lists for the claim (#279)", async (t) => {
  listedByPath["/repo/worktrees/ticket-search-filters"] = { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" };
  liveByAgentId["pi-live"] = {
    title: "Pi live",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-session", name: "session-tree", path: "/repo/worktrees/session-tree" },
  };
  t.after(() => {
    delete listedByPath["/repo/worktrees/ticket-search-filters"];
    delete liveByAgentId["pi-live"];
  });
  const Probe = ({ value }: { value: Ticket }) => h("span", null, JSON.stringify(useOwnerPlace(value)));
  const view = await mount(h(Probe, { value: ticket({ owner: { agentId: "pi-live", path: "/repo/worktrees/ticket-search-filters", agentKind: "pi", claimed: true } }) }));
  assert.equal(JSON.parse(view.text()).id, "w-session", "where the agent actually is");
  await view.unmount();
});

// #279 stability: the row's link must not flicker with the agent scan. A poll that
// momentarily finds no live session keeps the link, because the path was already
// resolved and is cached with the row's other queries.
test("a row keeps its link across a poll that finds no live session, then finds it again (#279)", async (t) => {
  listedByPath["/repo/worktrees/ticket-search-filters"] = { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" };
  liveByAgentId["pi-flicker"] = {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-session", name: "session-tree", path: "/repo/worktrees/session-tree" },
  };
  t.after(() => {
    delete listedByPath["/repo/worktrees/ticket-search-filters"];
    delete liveByAgentId["pi-flicker"];
  });
  // The row's own line 2, as the panel builds it: the chat title when a live agent
  // is found, and otherwise the worktree the ticket is worked in.
  const Row = ({ value }: { value: Ticket }) => {
    const place = useOwnerPlace(value);
    const snapshot = useAgentQuery(value.owner ?? "").snapshot;
    return h("div", null, ticketLines({ colors, ticket: value, now: 0, presence: null, snapshot, place }).line2);
  };
  // The session is already known when the row mounts (the panel's cache has it),
  // so the row's first render shows the live agent. A row that asks for the path
  // only once there is no session would ask for it only later, after the session
  // goes, and its answer would still be on its way.
  const Warm = ({ value }: { value: Ticket }) => {
    useAgentQuery(value.owner ?? "");
    return null;
  };
  const claim = { agentId: "pi-flicker", path: "/repo/worktrees/ticket-search-filters", agentKind: "pi", claimed: true };
  const warm = await mount(h(Warm, { value: ticket({ owner: claim }) }));
  const cache = warm.client;
  await warm.unmount();
  const view = await mount(h(Row, { value: ticket({ owner: claim }) }), cache);
  t.after(() => view.unmount());
  const openLinks = () => [...view.container.querySelectorAll("[role=link]")].filter((node) => /Open workspace/.test(node.getAttribute("aria-label") ?? ""));
  assert.equal(openLinks().length, 1, "tick 1: the live session's chat links to its workspace");
  assert.match(view.text(), /Pi owner/);
  // The session goes this poll, and the worker's answer for the path is slow.
  // The link must stay on screen before that answer lands.
  let release!: () => void;
  pathAnswers.hold = new Promise<void>((resolve) => (release = resolve));
  delete liveByAgentId["pi-flicker"];
  await view.pollWithoutWaiting();
  assert.equal(openLinks().length, 1, "tick 2, before the slow answer: no live session, and the listed worktree still links");
  assert.match(view.text(), /renamed-worktree/, "the worktree's name is the link's text");
  assert.doesNotMatch(view.text(), /Pi owner/, "no chat title without a live session");
  release();
  pathAnswers.hold = null;
  await view.poll();
  assert.equal(openLinks().length, 1, "tick 2, settled: the listed worktree still links");
  await act(async () => void (openLinks()[0] as HTMLElement).click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace").at(-1), ["adapter.open-workspace", { workspaceId: "w-there" }]);
  liveByAgentId["pi-flicker"] = {
    title: "Pi owner",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-session", name: "session-tree", path: "/repo/worktrees/session-tree" },
  };
  await view.poll();
  assert.equal(openLinks().length, 1, "tick 3: the session is back, and the link is still there");
  assert.match(view.text(), /Pi owner/);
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

test("a row's link is its own press: the source or the chat opens, never the ticket it sits on (#74)", async () => {
  let rowPresses = 0;
  let linked = 0;
  const view = await mount(
    h(PressableRow, {
      colors,
      onPress: () => void rowPresses++,
      children: h(RowLink, {
        colors,
        text: "#47",
        icon: "CircleDot",
        iconSide: "before",
        accessibilityLabel: "Open issue #47 on GitHub",
        onPress: () => void linked++,
      }),
    }),
  );
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.ok(link, "the link is its own pressable");
  assert.equal(link.getAttribute("aria-label"), "Open issue #47 on GitHub");
  assert.equal(link.textContent, "#47");
  await act(async () => void link.click());
  assert.equal(linked, 1, "the link's own press fires");
  assert.equal(rowPresses, 0, "and the ticket's row press does not");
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

// #110, as the approved row draws it (owner request): a row's link is muted text
// with a small icon, a pointer, a hover underline and #59's accent focus ring.
test("a row's link is muted, with its icon, a pointer, a hover underline and a focus ring (#110)", async (t) => {
  const view = await mount(h(RowLink, { colors, text: "#49", icon: "CircleDot", iconSide: "before", accessibilityLabel: "Open issue #49 on GitHub", onPress() {} }));
  t.after(() => view.unmount());
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.ok(link, "the source is its own link");
  assert.equal(link.getAttribute("aria-label"), "Open issue #49 on GitHub");
  const number = [...link.querySelectorAll("*")].find((node) => node.textContent === "#49" && node.children.length === 0) as HTMLElement;
  assert.ok(number, "the issue number is the link's text");
  assert.equal(number.style.color, colors.foregroundMuted, "muted at rest, like the row's other text");
  assert.equal(number.style.fontSize, "12px", "and stays compact for line 2");
  assert.equal(decoration(number), "none", "no underline at rest");
  const glyph = link.querySelector("svg") as SVGElement | null;
  assert.ok(glyph, "the issue icon comes before the number");
  assert.equal(glyph.getAttribute("width"), "11", "the icon is small");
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

test("a pull request says so, and any other source reads as its plain name (#110)", async (t) => {
  const view = await mount(h(RowLink, { colors, text: "#74", icon: "CircleDot", iconSide: "before", accessibilityLabel: "Open pull request #74 on GitHub", onPress() {} }));
  t.after(() => view.unmount());
  assert.equal((view.container.querySelector("[role=link]") as HTMLElement).getAttribute("aria-label"), "Open pull request #74 on GitHub");
  await view.rerender(h(RowLink, { colors, text: "source", icon: "CircleDot", iconSide: "before", accessibilityLabel: "Open source", onPress() {} }));
  const link = view.container.querySelector("[role=link]") as HTMLElement;
  assert.equal(link.getAttribute("aria-label"), "Open source");
  assert.equal(link.textContent, "source", "a non-GitHub source keeps today's short text");
  assert.deepEqual(githubSource({ url: "https://github.com/o/r/issues/3#issuecomment-1" }), { kind: "issue", number: "3" });
  assert.equal(githubSource({ url: "https://github.com/o/r/discussions/9" }), null);
});

// The dialog's source is its Issue button (#74, #110), and pressing it still opens the source itself.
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
    progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
    tickets: [value],
    issues: [],
  };
}

test("the ticket dialog's source is the same link, and pressing it opens the source (#110)", async (t) => {
  const opened: [string, string][] = [];
  const value = ticket({ source: { url: "https://github.com/Lilykos/fishbone-progress/issues/49" } });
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
  // The dialog's source is its Issue button, outside the header (the header repeats the row's line 2 without it).
  const button = view.container.querySelector('[role=button][aria-label="Open issue #49 on GitHub"]') as HTMLElement | null;
  assert.ok(button, "the dialog's source is an Issue button named for the issue");
  assert.ok(button.textContent?.includes("Issue #49"), "it reads Issue #49");
  assert.ok(!view.container.querySelector('[data-testid="ticket-dialog-header"]')?.textContent?.includes("#49"), "the header does not repeat the issue");
  await act(async () => void button.click());
  assert.deepEqual(opened, [["T01.source", "49"]], "the press opens the source itself");
});
