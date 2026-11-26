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

function find(node: unknown, matches: (props: Record<string, any>) => boolean): Element | undefined {
  return findAll(node, matches)[0];
}

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  const element = node as Element;
  return text(element.props?.children);
}

// Renders the client components the way Paseo's web app would, one function call per
// render, with React's hooks stubbed out so a test can render twice (a poll) or
// start over with fresh slots (a workspace switch and back).
function harness() {
  let messages: unknown;
  let slots: unknown[] = [];
  let cursor = 0;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: () => ({ locale: "en", messages }),
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [
          slots[slot],
          (value: unknown) => {
            // React applies an updater function to the state it already has.
            slots[slot] = typeof value === "function" ? (value as (current: unknown) => unknown)(slots[slot]) : value;
          },
        ];
      },
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      TextInput: "TextInput",
      ScrollView: "ScrollView",
      ActivityIndicator: "ActivityIndicator",
      // Only drawn by the panel's shimmer, which a list render never reaches.
      Animated: { Value: class {}, View: "AnimatedView", loop: () => ({ start() {}, stop() {} }), sequence: () => ({}), timing: () => ({}) },
    },
    // The list asks the worker for the claimed worktree's name and opens a
    // ticket's write-up from its row (#74); neither is reached here.
    "@getpaseo/plugin/client": { useRpc: () => async () => null, useWorkspace: () => null },
    // The list opens a ticket's write-up from its row (#74), which needs a toast.
    "@getpaseo/plugin/client/ui": { Icon: () => null, useToast: () => ({ show() {}, error() {}, success() {} }) },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  return {
    h,
    messages,
    render<T>(component: () => T): T {
      cursor = 0;
      return component();
    },
    // Another panel instance: new hook slots, as after leaving and returning to a workspace.
    remount() {
      slots = [];
      cursor = 0;
    },
  };
}

// The harness runs plugin code in its own realm; compare plain copies.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

const colors = { surface0: "#ffffff", surface1: "#f4f4f5", surface2: "#e4e4e7", border: "#d4d4d8", foreground: "#18181b", foregroundMuted: "#71717a", accent: "#2563eb" };

function ticket(id: string, title: string, status: Ticket["status"], waitsFor?: string): Ticket {
  return {
    id,
    title,
    estimateMin: 30,
    status,
    statusSince: "2026-11-26T10:00:00Z",
    ...(waitsFor ? { waitsFor, waitingFor: { id: waitsFor, title: `${waitsFor}: something` } } : {}),
    history: [],
  };
}

// What #56 shows: one working ticket, one held behind another, one not started,
// one blocked for a real reason, and the finished ones.
const tickets = () => [
  ticket("Ticket 01", "Ticket 01: Auth flow", "working"),
  ticket("Ticket 02", "Ticket 02: Export button", "working", "Ticket 01"),
  ticket("Ticket 03", "Ticket 03: Queue", "not_started"),
  ticket("Ticket 04", "Ticket 04: Held", "blocked", "Ticket 03"),
  ticket("Ticket 05", "Ticket 05: Stuck", "blocked"),
  ticket("Ticket 06", "Ticket 06: Done", "done"),
  ticket("Ticket 07", "Ticket 07: Skipped", "skipped"),
];

test("searching finds a ticket by its title or its id, however it is typed", () => {
  const { filterTickets } = harness().h.load("client/ticket-filter.ts");
  const ids = (query: string) => plain(filterTickets(tickets(), query, "all").map((ticket: Ticket) => ticket.id));
  const all = ["Ticket 01", "Ticket 02", "Ticket 03", "Ticket 04", "Ticket 05", "Ticket 06", "Ticket 07"];
  assert.deepEqual(ids(""), all, "no search keeps every ticket");
  assert.deepEqual(ids("   "), all, "a search of spaces is no search");
  assert.deepEqual(ids("AUTH"), ["Ticket 01"], "titles match whatever the case");
  assert.deepEqual(ids("export but"), ["Ticket 02"], "a search of several words is one phrase");
  assert.deepEqual(ids("Ticket 03"), ["Ticket 03"], "the id matches as written");
  assert.deepEqual(ids("ticket03"), ["Ticket 03"], "spacing in the id doesn't matter");
  assert.deepEqual(ids("03"), ["Ticket 03"], "the id's number alone matches");
  assert.deepEqual(ids("3"), ["Ticket 03"], "a typed number finds Ticket 03");
  assert.deepEqual(ids("zzz"), [], "nothing matches nothing");
});

test("Working, Waiting, Blocked and All split tickets the way the rows already read them", () => {
  const { filterTickets, ticketCategory, filterCounts } = harness().h.load("client/ticket-filter.ts");
  const ids = (filter: string) => plain(filterTickets(tickets(), "", filter).map((ticket: Ticket) => ticket.id));
  assert.deepEqual(ids("all"), ["Ticket 01", "Ticket 02", "Ticket 03", "Ticket 04", "Ticket 05", "Ticket 06", "Ticket 07"]);
  assert.deepEqual(ids("working"), ["Ticket 01", "Ticket 02"], "a working ticket stays working while it names what it waits for");
  assert.deepEqual(ids("waiting"), ["Ticket 03", "Ticket 04"], "not started, or held behind another ticket");
  assert.deepEqual(ids("blocked"), ["Ticket 05"], "blocked with a reason of its own, not a queue");
  assert.equal(ticketCategory(ticket("Ticket 08", "x", "done")), "finished");
  assert.equal(ticketCategory(ticket("Ticket 09", "x", "skipped")), "finished");
  assert.deepEqual(plain(filterCounts(tickets())), { all: 7, working: 2, waiting: 2, blocked: 1 });
  assert.deepEqual(plain(filterCounts(tickets(), "stuck")), { all: 1, working: 0, waiting: 0, blocked: 1 }, "counts follow the search, so a filter can't hide a dead end");
});

test("the finished fold keeps working on a filtered list", () => {
  const h = harness().h;
  const { ticketRows } = h.load("client/ticket-filter.ts");
  const rows = ticketRows(tickets(), "Ticket 0", "all");
  assert.deepEqual(plain(rows.folded.map((ticket: Ticket) => ticket.id)), ["Ticket 06", "Ticket 07"], "two finished tickets still fold into one row");
  assert.deepEqual(plain(rows.rest.map((ticket: Ticket) => ticket.id)), ["Ticket 01", "Ticket 02", "Ticket 03", "Ticket 04", "Ticket 05"]);
  // A filter with no finished tickets in it folds nothing, so no fold row is drawn.
  assert.deepEqual(plain(ticketRows(tickets(), "", "working").folded), []);
  assert.deepEqual(plain(ticketRows(tickets(), "", "working").rest.map((ticket: Ticket) => ticket.id)), ["Ticket 01", "Ticket 02"]);
  // Every visible ticket finished: the fold never hides the whole list.
  const onlyFinished = ticketRows(tickets(), "Ticket 0", "all").shown.filter((ticket: Ticket) => ticket.id === "Ticket 06" || ticket.id === "Ticket 07");
  assert.equal(h.load("shared/dashboard.ts").finishedToFold(onlyFinished).length, 0);
});

test("the search, the filter and the open ticket survive a poll and a return to the workspace", () => {
  const panel = harness();
  const { useTicketView } = panel.h.load("client/ticket-filter.ts");
  const first = panel.render(() => useTicketView("w1"));
  assert.deepEqual(plain({ query: first.query, filter: first.filter, open: first.open, filtering: first.filtering }), { query: "", filter: "all", open: null, filtering: false });

  first.setQuery("auth");
  first.setOpen("Ticket 01");
  // A poll: the same tree renders again with a fresh dashboard object.
  const polled = panel.render(() => useTicketView("w1"));
  assert.equal(polled.query, "auth", "a poll doesn't reset the search");
  assert.equal(polled.open, "Ticket 01", "a poll doesn't close the ticket being read");
  assert.equal(polled.filtering, true);

  polled.setFilter("working");
  polled.setQuery("");
  // Leaving the workspace and coming back: a new panel instance, from memory.
  panel.remount();
  const returned = panel.render(() => useTicketView("w1"));
  assert.equal(returned.filter, "working", "the workspace keeps its filter");
  assert.equal(returned.query, "", "and the search it was left with");
  assert.equal(returned.open, "Ticket 01", "and the ticket it had open");

  // Another workspace starts clean.
  panel.remount();
  const other = panel.render(() => useTicketView("w2"));
  assert.deepEqual(plain({ query: other.query, filter: other.filter, open: other.open }), { query: "", filter: "all", open: null });

  panel.remount();
  panel.render(() => useTicketView("w1")).clear();
  panel.remount();
  const cleared = panel.render(() => useTicketView("w1"));
  assert.deepEqual(plain({ query: cleared.query, filter: cleared.filter, open: cleared.open }), { query: "", filter: "all", open: "Ticket 01" }, "Clear resets the search and filter, not the open ticket");
});

test("a new run starts over instead of reopening an id that now names another ticket", () => {
  const panel = harness();
  const { useTicketView } = panel.h.load("client/ticket-filter.ts");
  const run = "2026-11-26T10:00:00Z";
  const first = panel.render(() => useTicketView("w1", run));
  first.setQuery("auth");
  first.setFilter("waiting");
  first.setOpen("Ticket 01");

  // A poll, then leaving the workspace and coming back, both inside the same run.
  assert.equal(panel.render(() => useTicketView("w1", run)).open, "Ticket 01", "a poll doesn't close the ticket being read");
  panel.remount();
  const returned = panel.render(() => useTicketView("w1", run));
  assert.deepEqual(plain({ query: returned.query, filter: returned.filter, open: returned.open }), { query: "auth", filter: "waiting", open: "Ticket 01" }, "the same run keeps the search, the filter and the open ticket");

  // A new run, which hands the same id to a different ticket: the old dialog must not
  // open on it, and the new run must not start filtered.
  panel.remount();
  const next = panel.render(() => useTicketView("w1", "2026-11-27T09:00:00Z"));
  assert.deepEqual(
    plain({ query: next.query, filter: next.filter, open: next.open, filtering: next.filtering }),
    { query: "", filter: "all", open: null, filtering: false },
    "a new run opens on the whole run, with no dialog",
  );
  // The run that started over is what the next poll reads, not the old entry.
  assert.equal(panel.render(() => useTicketView("w1", "2026-11-27T09:00:00Z")).open, null);
});

test("a workspace view back at the default is not kept", () => {
  const panel = harness();
  const { useTicketView, ticketView } = panel.h.load("client/ticket-filter.ts");
  const run = "2026-11-26T10:00:00Z";
  const view = panel.render(() => useTicketView("w3", run));
  view.setQuery("auth");
  assert.strictEqual(ticketView("w3", run), ticketView("w3", run), "a view that differs from the default is held");
  view.setQuery("");
  assert.notStrictEqual(ticketView("w3", run), ticketView("w3", run), "an empty search with All and no dialog keeps nothing");
  // An open ticket is not the default, so it keeps the view (and the search with it).
  view.setOpen("Ticket 01");
  view.setQuery("auth");
  view.setOpen(null);
  assert.strictEqual(ticketView("w3", run), ticketView("w3", run), "a search is not the default either");
});

test("the ticket filter bar searches, offers counted status filters, and clears only what is active", () => {
  const panel = harness();
  const { TicketFilters } = panel.h.load("client/ticket-filters.tsx");
  const calls: string[] = [];
  const view = (query: string, filter: string) => ({
    query,
    filter,
    open: null,
    filtering: Boolean(query.trim()) || filter !== "all",
    setQuery: (next: string) => calls.push(`query:${next}`),
    setFilter: (next: string) => calls.push(`filter:${next}`),
    setOpen: () => {},
    clear: () => calls.push("clear"),
  });
  const counts = { all: 7, working: 2, waiting: 2, blocked: 1 };
  const tree = panel.render(() => TicketFilters({ colors, label: "Ticket", counts, view: view("", "all") }));
  const search = find(tree, (props) => props.accessibilityLabel === "Search tickets by title or ID");
  assert.equal(search?.type, "TextInput", "the search is a real text field");
  assert.equal(search?.props.value, "");
  assert.equal(search?.props.placeholder, "Search tickets by title or ID");
  const group = find(tree, (props) => props.role === "group");
  assert.equal(group?.props.accessibilityLabel, "Filter tickets", "the filters are one labelled group");
  const chips = findAll(tree, (props) => typeof props["aria-pressed"] === "boolean");
  assert.deepEqual(plain(chips.map(text)), ["All7", "Working2", "Waiting2", "Blocked1"], "each filter shows how much it would show");
  assert.deepEqual(plain(chips.map((chip) => chip.props.accessibilityRole)), ["button", "button", "button", "button"], "a filter is a toggle button, not a tab");
  assert.deepEqual(
    plain(chips.map((chip) => chip.props["aria-pressed"])),
    [true, false, false, false],
    "All is the starting filter, and pressing is what says so",
  );
  assert.deepEqual(findAll(tree, (props) => "aria-selected" in props || props.role === "tablist" || props.role === "tab" || props.accessibilityRole === "tab" || props.accessibilityRole === "tablist"), [], "no tab semantics are left");
  assert.equal(find(tree, (props) => props.accessibilityLabel === "Clear search and filters"), undefined, "nothing to clear yet");

  const filtered = panel.render(() => TicketFilters({ colors, label: "Ticket", counts, view: view("auth", "waiting") }));
  const clear = find(filtered, (props) => props.accessibilityLabel === "Clear search and filters");
  assert.ok(clear, "a search or a filter always offers Clear");
  clear!.props.onPress();
  find(filtered, (props) => props.accessibilityLabel === "Search tickets by title or ID")!.props.onChangeText("stuck");
  findAll(filtered, (props) => typeof props["aria-pressed"] === "boolean")[3].props.onPress();
  assert.deepEqual(calls, ["clear", "query:stuck", "filter:blocked"], "Clear, typing and choosing a filter all reach the view");
});

test("an empty filter says what was asked for and offers an obvious Clear", () => {
  const panel = harness();
  const { FilterEmpty } = panel.h.load("client/ticket-filters.tsx");
  const cleared: string[] = [];
  const render = (query: string, filter: string) =>
    panel.render(() => FilterEmpty({ colors, label: "Ticket", query, filter, onClear: () => cleared.push("clear") }));
  assert.equal(text(render("auth", "waiting")), "No tickets match “auth” in Waiting.Clear");
  assert.equal(text(render("auth", "all")), "No tickets match “auth”.Clear");
  assert.equal(text(render("", "waiting")), "No tickets waiting right now.Clear");
  const tree = render("", "blocked");
  find(tree, (props) => props.accessibilityLabel === "Clear search and filters")!.props.onPress();
  assert.deepEqual(cleared, ["clear"]);
});

test("the panel's ticket list draws only what the search and the filter match, and still folds the finished ones", () => {
  const panel = harness();
  const { TicketList } = panel.h.load("client/panel.tsx");
  const dashboard = {
    run: { title: "Run", itemLabel: "Ticket", startedAt: "2026-11-26T10:00:00Z" },
    tickets: [
      ticket("Ticket 01", "Ticket 01: Auth flow", "working"),
      ticket("Ticket 02", "Ticket 02: Export button", "working"),
      ticket("Ticket 03", "Ticket 03: Queue", "not_started"),
      ticket("Ticket 04", "Ticket 04: Done", "done"),
      ticket("Ticket 05", "Ticket 05: Skipped", "skipped"),
    ],
    deliverables: [],
    questions: { open: [], answered: [] },
    reporting: [],
    stuck: [],
    activity: [],
  };
  const calls: string[] = [];
  const view = (patch: Record<string, unknown> = {}) => ({
    query: "",
    filter: "all",
    open: null,
    filtering: false,
    setQuery: (query: string) => calls.push(`query:${query}`),
    setFilter: (filter: string) => calls.push(`filter:${filter}`),
    setOpen: (id: string | null) => calls.push(`open:${id}`),
    clear: () => calls.push("clear"),
    ...patch,
  });
  const render = (state: Record<string, unknown>) =>
    panel.render(() => TicketList({ colors, dashboard, liveness: "running", now: 0, workspaceId: "w", view: view(state) }));
  const rows = (tree: unknown) => plain(findAll(tree, (props) => Boolean(props.ticket) && typeof props.onOpen === "function").map((row) => row.props.ticket.id));

  const tree = render({});
  assert.deepEqual(rows(tree), ["Ticket 01", "Ticket 02", "Ticket 03"], "the finished tickets fold into one row, as before");
  const fold = find(tree, (props) => typeof props.shown === "boolean" && Array.isArray(props.tickets));
  assert.deepEqual(plain(fold?.props.tickets.map((held: Ticket) => held.id)), ["Ticket 04", "Ticket 05"], "the fold row holds the finished tickets the filter left");

  const waiting = render({ filter: "waiting", filtering: true });
  assert.deepEqual(rows(waiting), ["Ticket 03"], "Waiting shows only the ticket that hasn't started");
  assert.equal(find(waiting, (props) => typeof props.shown === "boolean"), undefined, "no finished ticket, no fold row");

  assert.deepEqual(rows(render({ query: "export", filtering: true })), ["Ticket 02"], "the search reaches the rows");
  assert.deepEqual(rows(render({ query: "ticket 02", filtering: true })), ["Ticket 02"], "and finds a ticket by its id");

  const empty = render({ query: "zzz", filtering: true });
  assert.deepEqual(rows(empty), [], "nothing matches, so nothing is drawn");
  const emptyState = find(empty, (props) => props.query === "zzz" && typeof props.onClear === "function");
  assert.ok(emptyState, "and the list says so, with the way back");

  emptyState!.props.onClear();
  // The row press is the selection: it names the ticket, so a poll keeps the dialog on it.
  find(tree, (props) => props.ticket?.id === "Ticket 02")!.props.onOpen();
  assert.deepEqual(calls, ["clear", "open:Ticket 02"]);
});
