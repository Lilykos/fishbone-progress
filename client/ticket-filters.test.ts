import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { Ticket } from "../shared/dashboard.ts";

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
function harness({ narrow = true }: { narrow?: boolean } = {}) {
  let messages: unknown;
  let slots: unknown[] = [];
  let cursor = 0;
  const h = clientHarness(directory, {
    react: {
      ...React,
      // The panel reads the narrow flag here, which decides whether the filter tabs
      // fit or scroll; every other context keeps its null default.
      useContext: (context: unknown) => {
        const { NarrowProvider } = h.load("client/narrow.tsx");
        return context === NarrowProvider ? narrow : null;
      },
      useEffect() {},
      useLayoutEffect() {},
      useRef(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: typeof initial === "function" ? (initial as () => unknown)() : initial };
        return slots[slot];
      },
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
      // Only drawn by the panel's progress bar, which a list render never reaches.
      Animated: { Value: class {}, View: "AnimatedView", loop: () => ({ start() {}, stop() {} }), sequence: () => ({}), timing: () => ({}) },
      // The shared tabs ask for the reduced-motion setting; a list render doesn't animate.
      AccessibilityInfo: { isReduceMotionEnabled: async () => true, addEventListener: () => ({ remove() {} }) },
    },
    // The list asks the worker for the claimed worktree's name and opens a
    // ticket's write-up from its row (#74); neither is reached here.
    "@getpaseo/plugin/client": { useRpc: () => async () => null, useWorkspace: () => null, useWorkspaceByPath: () => null },
    // The list opens a ticket's write-up from its row (#74), which needs a toast.
    "@getpaseo/plugin/client/ui": { Icon: () => null, useToast: () => ({ show() {}, error() {}, success() {} }) },
  });
  messages = h.load("client/i18n.ts").messages;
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

const colors = {
  surface0: "#ffffff",
  surface1: "#f4f4f5",
  surface2: "#e4e4e7",
  border: "#d4d4d8",
  foreground: "#18181b",
  foregroundMuted: "#71717a",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};

// The same panel in Orca's dark theme, for the state colors' contrast.
const darkColors = { ...colors, surface0: "#101014", surface1: "#17171c", surface2: "#222228", border: "#33333b", foreground: "#ededf0", foregroundMuted: "#a1a1aa" };

// The real panel's theme: Orca hands the plugin CSS variables (adapter/client.tsx),
// which no style prop can read as a color (#93).
const themed = {
  surface0: "var(--orca-background)",
  surface1: "var(--orca-card, var(--orca-background))",
  surface2: "var(--orca-muted, var(--orca-card))",
  border: "var(--orca-border)",
  foreground: "var(--orca-foreground)",
  foregroundMuted: "var(--orca-muted-foreground)",
  accent: "var(--orca-primary)",
  accentForeground: "var(--orca-primary-foreground)",
  statusSuccess: "var(--fb-success, #30a46c)",
  statusWarning: "var(--fb-warning, #e2a336)",
  statusDanger: "var(--fb-danger, var(--orca-destructive, #e5484d))",
};

// A page whose theme variables resolve the way a browser resolves Orca's: what
// getComputedStyle answers, which the test realm has no document to ask.
function page(vars: Record<string, string> = {}, painted: Record<string, string> = {}, scheme = "", bodyVars: Record<string, string> = vars) {
  return {
    documentElement: "html",
    body: "body",
    getComputedStyle: (element: string) => ({
      getPropertyValue: (name: string) => (element === "body" ? bodyVars : vars)[name] ?? "",
      backgroundColor: painted[element],
      colorScheme: scheme,
    }),
  };
}

function ticket(id: string, title: string, status: Ticket["status"], waitsFor?: string): Ticket {
  return {
    id,
    title,
    points: 2,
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

test("Working, Waiting, Blocked, Done and All split tickets the way the rows already read them", () => {
  const { filterTickets, ticketCategory, filterCounts } = harness().h.load("client/ticket-filter.ts");
  const ids = (filter: string) => plain(filterTickets(tickets(), "", filter).map((ticket: Ticket) => ticket.id));
  assert.deepEqual(ids("all"), ["Ticket 01", "Ticket 02", "Ticket 03", "Ticket 04", "Ticket 05", "Ticket 06", "Ticket 07"]);
  assert.deepEqual(ids("working"), ["Ticket 01", "Ticket 02"], "a working ticket stays working while it names what it waits for");
  assert.deepEqual(ids("waiting"), ["Ticket 03", "Ticket 04"], "not started, or held behind another ticket");
  assert.deepEqual(ids("blocked"), ["Ticket 05"], "blocked with a reason of its own, not a queue");
  assert.deepEqual(ids("done"), ["Ticket 06", "Ticket 07"], "Done is every finished ticket, done or skipped, in full");
  assert.equal(ticketCategory(ticket("Ticket 08", "x", "done")), "finished");
  assert.equal(ticketCategory(ticket("Ticket 09", "x", "skipped")), "finished");
  assert.deepEqual(plain(filterCounts(tickets())), { all: 7, working: 2, waiting: 2, blocked: 1, done: 2 });
  assert.deepEqual(
    plain(filterCounts(tickets(), "stuck")),
    { all: 1, working: 0, waiting: 0, blocked: 1, done: 0 },
    "counts follow the search, so a filter can't hide a dead end",
  );
  assert.deepEqual(plain(filterCounts(tickets(), "skipped")), { all: 1, working: 0, waiting: 0, blocked: 0, done: 1 }, "the Done count follows the search too");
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
  // Done is the fold's destination: it lists the finished tickets in full.
  assert.deepEqual(plain(ticketRows(tickets(), "", "done").folded), []);
  assert.deepEqual(plain(ticketRows(tickets(), "", "done").rest.map((ticket: Ticket) => ticket.id)), ["Ticket 06", "Ticket 07"]);
  assert.deepEqual(plain(ticketRows(tickets(), "skipped", "done").rest.map((ticket: Ticket) => ticket.id)), ["Ticket 07"], "the search narrows Done too");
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

function filterView(calls: string[], query = "", filter = "all") {
  return {
    query,
    filter,
    open: null,
    filtering: Boolean(query.trim()) || filter !== "all",
    setQuery: (next: string) => calls.push(`query:${next}`),
    setFilter: (next: string) => calls.push(`filter:${next}`),
    setOpen: () => {},
    clear: () => calls.push("clear"),
  };
}

const counts = { all: 7, working: 2, waiting: 2, blocked: 1, done: 2 };


test("the ticket filters are counted tabs with the APG keyboard behavior, and Done is one of them", () => {
  const panel = harness();
  const { TicketFilters } = panel.h.load("client/ticket-filters.tsx");
  const { TabStrip } = panel.h.load("client/tabs.tsx");
  const calls: string[] = [];
  const tree = panel.render(() => TicketFilters({ colors, label: "Ticket", counts, view: filterView(calls), idBase: "ticket-filters-w" }));
  assert.strictEqual(tree.type, TabStrip, "the filters use the shared tab component, not toggle buttons");
  assert.equal(findAll(tree, (props) => typeof props["aria-pressed"] === "boolean").length, 0, "a filter is no longer an aria-pressed button");
  assert.equal(find(tree, (props) => props.accessibilityLabel === "Search tickets by title or ID"), undefined, "the search moved up beside the title");

  const entries = tree.props.tabs;
  assert.deepEqual(plain(entries.map((entry: { label: string; count: number }) => `${entry.label}${entry.count}`)), ["All7", "Working2", "Waiting2", "Blocked1", "Done2"], "each filter shows how much it would show");
  assert.deepEqual(plain(entries.map((entry: { accessibilityLabel: string }) => entry.accessibilityLabel)), ["All 7 tickets", "Working 2 tickets", "Waiting 2 tickets", "Blocked 1 ticket", "Done 2 tickets"], "each tab keeps a full spoken name with its count");
  assert.equal(tree.props.selected, "all");
  assert.equal(tree.props.idBase, "ticket-filters-w", "the list and its tabs share one workspace-unique id base");
  assert.ok(tree.props.narrow, "the test harness is a narrow panel");
  assert.equal(tree.props.overflow, "scroll", "a narrow panel scrolls the filters sideways like the history tabs");

  // The selected underline is the state's color; the rest of the row stays neutral.
  assert.deepEqual(
    plain(entries.map((entry: { accent: string }) => entry.accent)),
    [colors.accent, panel.h.load("client/ticket-colors.ts").infoColor(colors), colors.statusWarning, colors.statusDanger, colors.statusSuccess],
    "All is the theme accent, Working its info blue, Waiting, Blocked and Done the status colors",
  );

  // Choosing a tab reaches the view, and the shared strip owns arrow/Home/End (#59).
  tree.props.onSelect("done");
  assert.deepEqual(calls, ["filter:done"]);
});

// Owner request: icons always, and a filter with nothing in it drops its "0" so the row
// has room for them. Its spoken name still says how many.
test("a filter with nothing in it shows no count, and still says 0 when spoken", () => {
  const calls: string[] = [];
  const panel = harness();
  const { TicketFilters } = panel.h.load("client/ticket-filters.tsx");
  const tree = panel.render(() => TicketFilters({ colors, label: "Ticket", counts: { all: 2, working: 0, waiting: 0, blocked: 0, done: 2 }, view: filterView(calls), idBase: "ticket-filters-w" }));
  const entries = tree.props.tabs;
  assert.deepEqual(plain(entries.map((entry: { count?: number }) => entry.count ?? null)), [2, null, null, null, 2], "no 0 pills");
  assert.deepEqual(plain(entries.map((entry: { accessibilityLabel: string }) => entry.accessibilityLabel)), ["All 2 tickets", "Working 0 tickets", "Waiting 0 tickets", "Blocked 0 tickets", "Done 2 tickets"]);
});

// #93: each filter tab carries the mark its rows already draw, and the chosen
// tab's icon takes its state color while the rest stay muted.
test("every filter tab carries its row's mark, colored on the chosen tab and muted elsewhere", () => {
  const panel = harness({ narrow: false });
  const { TicketFilters } = panel.h.load("client/ticket-filters.tsx");
  const { TabStrip } = panel.h.load("client/tabs.tsx");
  const calls: string[] = [];
  const tree = panel.render(() => TicketFilters({ colors, label: "Ticket", counts, view: filterView(calls, "", "working"), idBase: "ticket-filters-w" }));
  assert.equal(tree.props.overflow, "wrap", "owner request: a wide panel keeps the icons, wrapping to a second line rather than dropping them");
  assert.equal(tree.props.keepIcons, true, "the filters always keep their icons");
  assert.deepEqual(plain(tree.props.tabs.map((entry: { icon: string }) => entry.icon)), ["ListChecks", "Activity", "Clock", "Ban", "Check"], "All lists, Working pulses, Waiting is a clock, Blocked a ban, Done a check");
  const strip = panel.render(() => TabStrip(tree.props));
  // The strip hands each tab its icon; the tab is a component, so draw it.
  const tabs = findAll(strip, (props) => typeof props.entry?.id === "string");
  const drawn = tabs.flatMap((tab) => {
    const element = (tab.type as (props: Record<string, unknown>) => unknown)(tab.props);
    return findAll(element, (props) => typeof props.name === "string" && typeof props.size === "number");
  });
  assert.deepEqual(plain(drawn.map((icon) => icon.props.name)), ["ListChecks", "Activity", "Clock", "Ban", "Check"], "and each one is drawn");
  assert.deepEqual(
    plain(drawn.map((icon) => icon.props.color)),
    [colors.foregroundMuted, "#3b82f6", colors.foregroundMuted, colors.foregroundMuted, colors.foregroundMuted],
    "Working's chosen icon is its info blue; the unselected icons stay muted",
  );

  // A narrow panel scrolls the row, so the icons drop as they do today.
  const scroller = harness();
  const narrowTree = scroller.render(() => scroller.h.load("client/ticket-filters.tsx").TicketFilters({ colors, label: "Ticket", counts, view: filterView(calls, "", "working"), idBase: "ticket-filters-w" }));
  assert.equal(narrowTree.props.overflow, "scroll");
  const scrolling = scroller.render(() => scroller.h.load("client/tabs.tsx").TabStrip(narrowTree.props));
  const scrolledTabs = findAll(scrolling, (props) => typeof props.entry?.id === "string");
  assert.equal(scrolledTabs.length, 5, "the row still has every filter");
  assert.ok(scrolledTabs.every((tab) => tab.props.entry.icon !== null), "owner request: scrolling filter tabs keep their icons too");
});

test("the ticket search is a compact field beside the title, and Clear returns both the search and the filter", () => {
  const panel = harness();
  const { TicketSearch } = panel.h.load("client/ticket-filters.tsx");
  const calls: string[] = [];
  const empty = panel.render(() => TicketSearch({ colors, label: "Ticket", view: filterView(calls) }));
  const search = find(empty, (props) => props.accessibilityLabel === "Search tickets by title or ID");
  assert.equal(search?.type, "TextInput", "the search is a real text field");
  assert.equal(search?.props.value, "");
  assert.equal(search?.props.placeholder, "Search…", "the placeholder is one word");
  assert.equal(search?.props.placeholderTextColor, colors.foregroundMuted, "faded, so the text being typed reads first");
  assert.ok((empty as { props: { style: { width: number } } }).props.style.width <= 160, "the field stays compact beside the title");
  // Fishbone (guide §4, 220px): the wrapper holds the width and gives way, and the field fills it,
  // so a narrow card never has the field running past its edge.
  assert.equal((empty as { props: { style: { flexShrink: number } } }).props.style.flexShrink, 1, "the field gives way on a narrow panel");
  assert.equal(search!.props.style.width, "100%", "the field fills its wrapper");
  assert.ok(search!.props.style.fontSize <= 12, "and subtle");
  assert.equal(search!.props.style.borderRadius, 4, "a rectangular field, not a pill");
  assert.equal(search!.props.style.borderWidth, 1);
  assert.equal(search!.props.style.borderColor, colors.border, "a thin border at rest");
  assert.ok(search!.props.style.lineHeight <= 18, "as tall as the title row it sits on");
  const glyph = find(empty, (props) => props.name === "Search");
  assert.equal(glyph?.props.color, colors.foregroundMuted, "the search glyph sits inside the field, muted");
  assert.equal(find(empty, (props) => props.accessibilityLabel === "Clear search and filters"), undefined, "nothing to clear yet");

  // The chosen field shows a focus ring and a small × inside it while there is text.
  search!.props.onFocus();
  const focused = panel.render(() => TicketSearch({ colors, label: "Ticket", view: filterView(calls) }));
  assert.equal(find(focused, (props) => props.accessibilityLabel === "Search tickets by title or ID")!.props.style.borderColor, colors.accent, "focus strengthens the border to the accent");
  const filtered = panel.render(() => TicketSearch({ colors, label: "Ticket", view: filterView(calls, "auth", "waiting") }));
  find(filtered, (props) => props.accessibilityLabel === "Search tickets by title or ID")!.props.onChangeText("stuck");
  const clear = find(filtered, (props) => props.accessibilityLabel === "Clear search and filters");
  assert.ok(clear, "a × inside the field when there is text");
  assert.equal(text(clear), "", "a glyph, not the word Clear");
  assert.equal(find(clear, (props) => props.name === "X")?.props.color, colors.foregroundMuted);
  clear!.props.onPress();
  assert.deepEqual(calls, ["query:stuck", "clear"], "typing reaches the view and the × returns both the search and the filter");
});

test("the filter underline uses one shared state color mapping that meets contrast in both themes", () => {
  const panel = harness();
  const { ticketFilterColor } = panel.h.load("client/ticket-colors.ts");
  assert.equal(ticketFilterColor(colors, "all"), colors.accent, "All keeps the theme accent");
  assert.equal(ticketFilterColor(colors, "waiting"), colors.statusWarning);
  assert.equal(ticketFilterColor(colors, "blocked"), colors.statusDanger);
  assert.equal(ticketFilterColor(colors, "done"), colors.statusSuccess);
  const lightInfo = ticketFilterColor(colors, "working");
  const darkInfo = ticketFilterColor(darkColors, "working");
  assert.notEqual(lightInfo, colors.accent, "Working is its own token, not the accent");
  assert.notEqual(lightInfo, darkInfo, "the info blue is tuned for each theme");
  for (const [name, color, surface] of [
    ["light", lightInfo, colors.surface0],
    ["dark", darkInfo, darkColors.surface0],
  ] as const) {
    const contrast = contrastRatio(color, surface);
    // The underline is a non-text mark: WCAG 1.4.11 asks 3:1. The dark blue also
    // clears body-text contrast, which the next test checks against Orca's dark theme.
    assert.ok(contrast >= 3, `Working's ${name} info blue has ${contrast.toFixed(2)}:1 against the panel background`);
  }
});

// #93: in the real panel the theme is CSS variables, so the old check read no
// background and `light-dark(...)` reached the style prop, which rejected it and
// drew black. The blue is now chosen from the background the browser resolves.
test("a CSS-variable theme still gets a real Working blue, chosen from the panel's own background", () => {
  const panel = harness();
  const { infoColor, ticketFilterColor } = panel.h.load("client/ticket-colors.ts");
  const dark = page({ "--orca-background": "#0b0b0d" });
  const light = page({ "--orca-background": "#ffffff" });
  assert.equal(infoColor(themed, dark), "#60a5fa", "a dark panel gets the light blue");
  assert.equal(infoColor(themed, light), "#3b82f6", "a light panel gets the deeper blue");
  assert.equal(infoColor(themed, null), "#3b82f6", "with no document to ask, the light blue, never a CSS function");
  assert.equal(infoColor(themed, page({}, { html: "rgb(12, 12, 14)" })), "#60a5fa", "a painted dark background counts when the variable is unset");
  assert.equal(infoColor(themed, page({}, { html: "rgba(0, 0, 0, 0)", body: "#fafafa" })), "#3b82f6", "a transparent background is no answer, so the body's shows through");
  assert.equal(infoColor(themed, page({}, {}, "", { "--orca-background": "#0b0b0d" })), "#60a5fa", "a variable set on the body counts too");
  assert.equal(infoColor(themed, page({}, {}, "dark")), "#60a5fa", "and Orca's color-scheme when nothing paints");
  assert.ok(contrastRatio("#60a5fa", "#0b0b0d") >= 4.5, "the dark blue is readable on Orca's dark background");
  // Every filter state is a string a style prop accepts: no `light-dark()` anywhere.
  for (const background of [dark, light, null]) {
    for (const filter of ["all", "working", "waiting", "blocked", "done"]) {
      const color = ticketFilterColor(themed, filter, background);
      assert.ok(typeof color === "string" && !color.includes("light-dark"), `${filter} on a themed panel: ${color}`);
    }
  }
  assert.equal(ticketFilterColor(themed, "working", dark), "#60a5fa");
  assert.equal(ticketFilterColor(themed, "working", light), "#3b82f6");
});

// WCAG relative luminance and contrast, for the underline's non-text contrast.
function contrastRatio(a: string, b: string): number {
  const luminance = (color: string) => {
    const [r = 0, g = 0, bl = 0] = [1, 3, 5].map((at) => {
      const channel = parseInt(color.slice(at, at + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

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
  const { TicketList } = panel.h.load("client/ticket-row.tsx");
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
  const fold = find(tree, (props) => Array.isArray(props.tickets) && typeof props.onPress === "function");
  assert.deepEqual(plain(fold?.props.tickets.map((held: Ticket) => held.id)), ["Ticket 04", "Ticket 05"], "the fold row holds the finished tickets the filter left");
  // The list is the tabpanel, named by the chosen filter tab (TabPanel owns the
  // role and ids, see tabs.test.ts).
  const filters = find(tree, (props) => props.idBase === "ticket-filters-w" && props.view !== undefined);
  assert.ok(filters, "the list's filters use the workspace-unique id base");
  const tabpanel = find(tree, (props) => props.idBase === "ticket-filters-w" && props.view === undefined);
  assert.equal(tabpanel?.props.selected, "all", "the list is the panel of the chosen tab");

  // The fold row is a shortcut to Done, not an inline expansion.
  fold!.props.onPress();
  assert.deepEqual(calls, ["filter:done"], "the fold row opens Done");

  const waiting = render({ filter: "waiting", filtering: true });
  assert.deepEqual(rows(waiting), ["Ticket 03"], "Waiting shows only the ticket that hasn't started");
  assert.equal(find(waiting, (props) => Array.isArray(props.tickets)), undefined, "no finished ticket, no fold row");

  const done = render({ filter: "done", filtering: true });
  assert.deepEqual(rows(done), ["Ticket 04", "Ticket 05"], "Done lists the finished tickets in full");
  assert.equal(find(done, (props) => Array.isArray(props.tickets)), undefined, "Done needs no fold row");
  assert.deepEqual(rows(render({ filter: "done", query: "skipped", filtering: true })), ["Ticket 05"], "the search narrows Done too");

  assert.deepEqual(rows(render({ query: "export", filtering: true })), ["Ticket 02"], "the search reaches the rows");
  assert.deepEqual(rows(render({ query: "ticket 02", filtering: true })), ["Ticket 02"], "and finds a ticket by its id");

  const empty = render({ query: "zzz", filtering: true });
  assert.deepEqual(rows(empty), [], "nothing matches, so nothing is drawn");
  const emptyState = find(empty, (props) => props.query === "zzz" && typeof props.onClear === "function");
  assert.ok(emptyState, "and the list says so, with the way back");

  emptyState!.props.onClear();
  // The row press is the selection: it names the ticket, so a poll keeps the dialog on it.
  find(tree, (props) => props.ticket?.id === "Ticket 02")!.props.onOpen();
  assert.deepEqual(calls, ["filter:done", "clear", "open:Ticket 02"]);
});
