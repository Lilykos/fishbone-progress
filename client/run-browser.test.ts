// Browsing earlier runs (#50): the selector, the read-only run detail, and the
// promise that a poll of the current run never changes the run being inspected.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { ProgressMessages } from "./i18n.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
const NOW = Date.parse("2026-11-26T12:00:00.000Z");
// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
type Element = { type: unknown; props: Record<string, any> };

// Every string under an element tree, in order. The small presenters the rows
// hand their state to are drawn too, so their words count.
function texts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  const element = node as Element;
  const children = texts(element.props?.children);
  // A leaf presenter (one handed props rather than children) draws its own words
  // when it is called; a wrapper's words are already in its children.
  if (typeof element.type !== "function" || element.props?.children !== undefined) return children;
  const complaint = console.error;
  console.error = () => {};
  try {
    return [...children, ...texts((element.type as (props: unknown) => unknown)(element.props))];
  } catch {
    // A helper with its own hooks isn't drawable here; its words are not this test's.
    return children;
  } finally {
    console.error = complaint;
  }
}

function elements(node: unknown): Element[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node as Element, ...elements((node as Element).props?.children)];
}

const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

// One stored event, as the command writes it.
function line(iso: string, type: string, body: Record<string, unknown>): string {
  return JSON.stringify({ v: 1, ts: iso, ...body, type });
}

const at = (minutes: number) => new Date(Date.parse("2026-11-26T10:00:00.000Z") + minutes * 60_000).toISOString();

// The archived run: a working ticket, a decision already made, deliverables that
// are still there, moved out, and a URL.
const archived = [
  line(at(0), "run.start", { title: "First job" }),
  line(at(1), "ticket.add", { id: "T01", title: "Task 01: Archived auth", estimateMin: 30, status: "working", stage: "Build" }),
  line(at(2), "question.ask", { id: "Q1", title: "Format", question: "CSV or JSON?", options: [{ letter: "A", label: "CSV" }, { letter: "B", label: "JSON" }], recommend: "A" }),
  line(at(3), "question.answer", { id: "Q1", choice: "A" }),
  line(at(4), "deliverable.add", { id: "D1", title: "Archived report", path: "reports/a.md", kind: "report" }),
  line(at(5), "run.finish", { outcome: "Shipped the archived run" }),
].join("\n") + "\n";

function runHarness() {
  const requests: Array<{ name: string; input: { runId?: number; ref?: string } }> = [];
  // The page preview's opener: a row that is a page asks the host for exactly
  // this, once, and never also follows a Markdown link.
  const pages: Array<Record<string, unknown>> = [];
  const cache = new Map<string, { data?: unknown; error?: unknown; promise?: Promise<unknown> }>();
  const settling: Promise<unknown>[] = [];
  const slots: unknown[] = [];
  let cursor = 0;
  let messages: ProgressMessages;
  let inspected: string | null = null;
  let currentStartedAt: string | null = null;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [
          slots[slot],
          (value: unknown) => {
            slots[slot] = typeof value === "function" ? (value as (current: unknown) => unknown)(slots[slot]) : value;
          },
        ];
      },
    },
    "@getpaseo/plugin/client": {
      useRpc:
        (contract: { name: string }) =>
        async (input: { runId?: number; ref?: string }) => {
          requests.push({ name: contract.name, input });
          if (contract.name === "progress.runs") return { configured: true, runs: [summary("Second job", { startedAt: currentStartedAt ?? at(60) }), summary("First job")], truncated: false };
          if (contract.name === "progress.run.get") return { ...fixture(archived, []), run: { ...fixture(archived, []).run, id: input.runId } };
          throw new Error(`Unexpected RPC ${contract.name}`);
        },
    },
    "@tanstack/react-query": {
      // The one thing useQuery does that these tests care about: ask, once per
      // key, when enabled. Polling and caching are TanStack's own tests' business.
      useQuery: ({ queryKey, queryFn, enabled }: { queryKey: unknown[]; queryFn?: () => Promise<unknown>; enabled?: boolean }) => {
        const key = JSON.stringify(queryKey);
        if (enabled === false) return { data: undefined, isPending: true, error: null };
        inspected = queryKey[1] === "run" ? String(queryKey[4]) : null;
        if (!cache.has(key)) {
          const entry: { data?: unknown; error?: unknown; promise?: Promise<unknown> } = {};
          cache.set(key, entry);
          settling.push((entry.promise = queryFn!().then((data) => (entry.data = data), (error) => (entry.error = error))));
        }
        const entry = cache.get(key)!;
        return { data: entry.data, isPending: !entry.data && !entry.error, error: entry.error ?? null };
      },
    },
    "react-native": {
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      ActivityIndicator: "ActivityIndicator",
      Platform: { OS: "web" },
      Animated: { Value: class {}, View: "AnimatedView", loop: () => ({ start() {}, stop() {} }), sequence: () => ({}), timing: () => ({}) },
    },
    "@getpaseo/plugin/client/ui": {
      Modal: Object.assign(({ open, children }: { open?: boolean; children?: React.ReactNode }) => (open ? children : null), { Content: ({ children }: { children?: React.ReactNode }) => children }),
      Icon: () => null,
      // The archived rows use the panel's own opener, which reads the toast API.
      useToast: () => ({ show: () => {}, error: () => {} }),
      openPage: (target: Record<string, unknown>) => pages.push(target),
    },
  });
  messages = h.load("client/i18n.ts").messages;
  return {
    h,
    messages,
    requests,
    pages,
    get inspected() {
      return inspected;
    },
    setCurrent(startedAt: string | null) {
      currentStartedAt = startedAt;
    },
    // Let the query a render started finish, as a real fetch would.
    settle: async () => {
      await Promise.all(settling.splice(0));
    },
    render: (component: (props: Record<string, unknown>) => unknown, props: Record<string, unknown> = {}) => {
      cursor = 0;
      return component({ colors: {}, workspaceId: "ws-1", directory: "/repo", currentStartedAt, ...props });
    },
  };
}

// The dashboard the panel would derive for a run's own events, plus the file
// states the worker checks before sending it.
function fixture(text: string, files: Array<Record<string, unknown>>, activityTotal?: number) {
  const h = clientHarness(directory);
  const { parseProgress, reduceProgress } = h.load("shared/dashboard.ts");
  const { dashboard } = reduceProgress(parseProgress(text), new Date(NOW));
  const run = dashboard.run!;
  return {
    run: {
      id: 3,
      title: run.title,
      itemLabel: run.itemLabel,
      startedAt: run.startedAt,
      finishedAt: run.finished?.at ?? null,
      outcome: run.finished?.outcome ?? null,
      tickets: dashboard.tickets.length,
      unfinished: dashboard.tickets.filter((ticket: { status: string }) => ticket.status !== "done" && ticket.status !== "skipped").length,
      questions: dashboard.questions.open.length,
    },
    dashboard,
    files,
    activityTotal: activityTotal ?? dashboard.activity.length,
  };
}

function summary(title: string, overrides: Record<string, unknown> = {}) {
  return {
    id: title === "First job" ? 3 : 9,
    title,
    itemLabel: "Ticket",
    startedAt: title === "First job" ? at(0) : at(60),
    finishedAt: title === "First job" ? at(5) : null,
    outcome: title === "First job" ? "Shipped the archived run" : null,
    tickets: title === "First job" ? 2 : 3,
    unfinished: title === "First job" ? 1 : 2,
    questions: title === "First job" ? 0 : 1,
    ...overrides,
  };
}

function button(tree: unknown, label: string): Element | undefined {
  return elements(tree).find((element) => element.props?.accessibilityRole === "button" && texts(element).join("").trim() === label);
}

test("the run selector lists each run's title, date, outcome and unfinished work, and marks the current one", () => {
  const harness = runHarness();
  const { formatClientClock } = harness.h.load("client/i18n.ts");
  const { RunList } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const tree = RunList({
    colors: {},
    runs: [summary("Second job"), summary("First job")],
    truncated: false,
    currentStartedAt: at(60),
    onChoose: () => {},
  });
  const all = texts(tree).join("");
  for (const expected of [
    "Second job",
    "First job",
    formatClientClock(at(0)),
    m.runTickets(1, 2, "Ticket"),
    m.runTickets(2, 3, "Ticket"),
    "Shipped the archived run",
    m.currentRun,
  ])
    assert.ok(all.includes(expected), `the selector shows "${expected}"`);

  const rows = elements(tree).filter((element) => typeof element.props?.accessibilityLabel === "string" && element.props.accessibilityLabel.startsWith("Open "));
  assert.deepEqual(
    rows.map((row) => row.props.accessibilityLabel),
    [m.openItem("Second job"), m.openItem("First job")],
    "one row per run, newest first",
  );
  assert.ok(texts(rows[0]).join("").includes(m.currentRun), "the current run is marked");
  assert.ok(!texts(rows[1]).join("").includes(m.currentRun), "an archived run is not");
  assert.ok(!all.includes(m.runsTruncated(2)), "nothing is truncated here");
});

// Browse runs is a gear-menu item now: the dialog is closed until it is asked for, and
// the panel asks for nothing before then.
test("the browser draws nothing and asks for nothing until it is opened", () => {
  const harness = runHarness();
  const { RunBrowser } = harness.h.load("client/run-browser.tsx");
  harness.render(RunBrowser, { open: false, onClose: () => {} });
  assert.deepEqual(harness.requests, [], "opening the panel asks for nothing until the browser opens");
});

// The dialog, one panel at a time: the selector it shows, then the run it opened.
function browserHarness() {
  const harness = runHarness();
  const { RunBrowser } = harness.h.load("client/run-browser.tsx");
  const { RunList } = harness.h.load("client/run-browser.tsx");
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const open = () => harness.render(RunBrowser, { open: true, onClose: () => {} });
  const settle = async () => {
    await harness.settle();
  };
  const listOf = (tree: unknown) => {
    const found = elements(tree).find((element) => Array.isArray(element.props?.runs) && typeof element.props.onChoose === "function");
    assert.ok(found, "the selector is on screen");
    return RunList(found!.props);
  };
  const detailOf = (tree: unknown) => {
    const found = elements(tree).find((element) => element.props && "result" in element.props && typeof element.props.onBack === "function");
    assert.ok(found, "a run is on screen");
    return RunDetail(found!.props);
  };
  const choose = (run: string) => {
    elements(listOf(open())).find((element) => element.props?.accessibilityLabel === m.openItem(run))!.props.onPress();
  };
  return { harness, m, open, settle, listOf, detailOf, choose };
}

test("a run opens read-only with its own tickets, questions and deliverables, and asks for nothing else", async () => {
  const { harness, m, open, settle, listOf, detailOf, choose } = browserHarness();
  open();
  await settle();
  assert.deepEqual(
    harness.requests.map((request) => request.name),
    ["progress.runs"],
    "opening the browser only lists runs",
  );
  choose("First job");
  open();
  await settle();
  assert.deepEqual(
    harness.requests.map((request) => [request.name, request.input.runId]),
    [
      ["progress.runs", undefined],
      ["progress.run.get", 3],
    ],
    "the chosen run is loaded by its own id, once",
  );

  const detailTree = detailOf(open());
  const body = texts(detailTree).join("");
  for (const expected of [
    "First job",
    "Task 01: Archived auth",
    "Shipped the archived run",
    "CSV or JSON?",
    `${m.answerRecorded}A`,
    "Archived report",
    "reports/a.md",
    m.readOnly,
    m.runReadOnlyNote,
  ])
    assert.ok(body.includes(expected), `the archived run shows "${expected}"`);
  assert.ok(!body.includes("Ticket 01: Current work"), "nothing from the current run leaks in");

  // Read-only: back, and copying the handoff recap (#52). Nothing that changes the run.
  assert.deepEqual(
    elements(detailTree)
      .filter((element) => element.props?.accessibilityRole === "button")
      .map((element) => texts(element).join("").trim()),
    [m.allRuns],
    "no Send, answer or open button exists on an archived run",
  );
  assert.equal(elements(detailTree).filter((element) => element.props?.historical === true).length, 1, "the run's recap is copied as archived (#52)");
  button(detailTree, m.allRuns)!.props.onPress();
  await settle();
  assert.ok(texts(listOf(open())).join("").includes("First job"), "the list is back");
  assert.deepEqual(
    harness.requests.map((request) => request.name),
    ["progress.runs", "progress.run.get"],
    "going back to the list asks for nothing new",
  );
});

test("a poll of the current run never changes the run being inspected", async () => {
  const { harness, m, open, settle, listOf, detailOf, choose } = browserHarness();
  harness.setCurrent(at(0));
  open();
  await settle();
  choose("First job");
  open();
  await settle();
  assert.ok(texts(detailOf(open())).join("").includes("Task 01: Archived auth"));

  // The current run carries on: a new run started, and the panel re-rendered.
  harness.setCurrent(at(120));
  const after = texts(detailOf(open())).join("");
  assert.ok(after.includes("Task 01: Archived auth"), "the inspected run stays open");
  assert.ok(!after.includes("Ticket 01: Current work"), "the new current run isn't swapped in");
  assert.deepEqual(
    harness.requests.filter((request) => request.name === "progress.run.get").map((request) => request.input.runId),
    [3],
    "the browser never asks for another run behind the user's back",
  );
  // The list still names the current run when the user goes back to it.
  button(detailOf(open()), m.allRuns)!.props.onPress();
  open();
  await settle();
  const list = texts(listOf(open())).join("");
  assert.equal(harness.requests.filter((request) => request.name === "progress.runs").length, 1, "the list is not refetched behind the reader");
  assert.ok(list.includes("Second job") && list.includes("First job"), "both runs are still listed");
});

test("a deliverable that was removed, moved outside, or is a URL is explained instead of opened", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const text = [
    line(at(0), "run.start", { title: "First job" }),
    line(at(1), "deliverable.add", { id: "D1", title: "Gone report", path: "reports/a.md", kind: "report" }),
    line(at(2), "deliverable.add", { id: "D2", title: "Linked report", path: "reports/b.md", kind: "report" }),
    line(at(3), "deliverable.add", { id: "D3", title: "Docs", url: "https://example.com/docs" }),
  ].join("\n") + "\n";
  const result = fixture(text, [
    { id: "D3", state: "url" },
    { id: "D2", state: "outside" },
    { id: "D1", state: "missing" },
  ]);
  const tree = RunDetail({ colors: {}, directory: "/repo", historical: true, result, isPending: false, error: null, onBack: () => {} });
  const body = texts(tree).join("");
  assert.ok(body.includes(m.runFileMissing("reports/a.md")), "a removed file says so, with its path");
  assert.ok(body.includes(m.runFileOutside("reports/b.md")), "a file that left the worktree says so");
  assert.ok(body.includes("https://example.com/docs"), "a URL deliverable shows its link");
  assert.deepEqual(
    elements(tree).filter((element) => element.props?.accessibilityRole === "button").map((element) => texts(element).join("").trim()),
    [m.allRuns],
    "an archived deliverable has no open or preview action",
  );
  // Nothing that failed to resolve can make the detail itself fail.
  assert.ok(body.includes("Gone report") && body.includes("Linked report"));
});

test("a long run's activity is trimmed with a note, and still pages", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const lines = [line(at(0), "run.start", { title: "Long run" })];
  for (let index = 1; index <= 12; index++) lines.push(line(at(index), "activity.add", { id: `A${index}`, text: `Update ${index}` }));
  const result = fixture(lines.join("\n") + "\n", [], 80);
  const { ActivityRows } = harness.h.load("client/run-browser.tsx");
  // The run view hands the activity to its own paging component.
  const view = RunDetail({ colors: {}, directory: "/repo", historical: true, result, isPending: false, error: null, onBack: () => {} });
  const handed = elements(view).find((element) => Array.isArray(element.props?.activity) && typeof element.props.shownTotal === "number");
  assert.deepEqual(plain({ shown: handed?.props.activity.length, total: handed?.props.shownTotal }), { shown: 12, total: 80 });

  let tree = harness.render(ActivityRows, handed!.props);
  const body = texts(tree).join("");
  assert.ok(body.includes(m.runActivityShown(12, 80)), "the panel says how much of the history it holds");
  const shown = () => texts(tree).filter((text) => /^Update \d+$/.test(text));
  assert.deepEqual(plain(shown()), Array.from({ length: 10 }, (_, index) => `Update ${12 - index}`), "newest first, ten at a time");
  const { ShowMoreRow } = harness.h.load("client/show-more.tsx");
  const more = elements(tree).find((element) => Array.isArray(element.props?.paged?.shown));
  assert.ok(more, "a paged list offers the rest");
  button(ShowMoreRow(more!.props), m.showOlder(2))!.props.onPress();
  tree = harness.render(ActivityRows, handed!.props);
  assert.equal(shown().length, 12, "the rest is one press away");
});

test("an unanswered question in an archived run reads as not answered, not as waiting for you", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const text = [
    line(at(0), "run.start", { title: "First job" }),
    line(at(1), "question.ask", { id: "Q1", title: "Format", question: "CSV or JSON?", options: [{ letter: "A", label: "CSV" }], recommend: "A" }),
    line(at(2), "run.finish", { outcome: "Stopped" }),
  ].join("\n") + "\n";
  const tree = RunDetail({ colors: {}, directory: "/repo", historical: true, result: fixture(text, []), isPending: false, error: null, onBack: () => {} });
  const body = texts(tree).join("");
  assert.ok(body.includes("CSV or JSON?"), "the decision that was left open is still shown");
  assert.ok(body.includes(m.runNoAnswer), "it reads as unanswered");
  assert.ok(!body.includes(m.waitingForYou), "nobody can answer it here, so it doesn't wait for the reader");
});

test("a run whose ticket updates were trimmed says so", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const text = [line(at(0), "run.start", { title: "Long histories" }), line(at(1), "ticket.add", { id: "T01", title: "Ticket 01: Work", estimateMin: 30 })].join("\n") + "\n";
  const result = { ...fixture(text, []), trimmed: { history: { shown: 12, total: 1806 } } };
  const body = texts(RunDetail({ colors: {}, directory: "/repo", historical: true, result, isPending: false, error: null, onBack: () => {} })).join("");
  assert.ok(body.includes(m.runHistoryTrimmed(12, 1806)), "the run view says how much of the ticket history it holds");
});

test("an empty file lists no runs, and a truncated list says how many it shows", () => {
  const harness = runHarness();
  const { RunList } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  assert.ok(texts(RunList({ colors: {}, runs: [], truncated: false, currentStartedAt: null, onChoose: () => {} })).join("").includes(m.noRuns));
  const two = texts(RunList({ colors: {}, runs: [summary("Second job"), summary("First job")], truncated: true, currentStartedAt: null, onChoose: () => {} })).join("");
  assert.ok(two.includes(m.runsTruncated(2)), "older runs left out are named");
  assert.ok(!two.includes(m.currentRun), "with no current run named, nothing is marked current");
});

test("an earlier run keeps the reviews it was given, read-only (#53)", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const text = [
    line(at(0), "run.start", { title: "First job" }),
    line(at(1), "deliverable.add", { id: "D1", title: "Report", path: "reports/a.md", kind: "report" }),
    line(at(2), "deliverable.add", { id: "D2", title: "Draft", path: "reports/b.md", kind: "report" }),
    line(at(3), "deliverable.review", { id: "D1", state: "reviewed" }),
    line(at(4), "deliverable.review", { id: "D2", state: "changes_requested", comment: "Use the Orca mark" }),
  ].join("\n") + "\n";
  const colors = {
    surface0: "#111111",
    surface1: "#222222",
    surface2: "#333333",
    border: "#444444",
    foreground: "#ffffff",
    foregroundMuted: "#aaaaaa",
    statusSuccess: "#33aa33",
    statusWarning: "#aaaa33",
  };
  const tree = RunDetail({ colors, directory: "/repo", historical: true, result: fixture(text, []), isPending: false, error: null, onBack: () => {} });
  const body = texts(tree).join("");
  assert.ok(body.includes(m.reviewReviewed), "the archived statement is shown");
  assert.ok(body.includes(m.reviewChanges));
  assert.ok(body.includes("Use the Orca mark"), "with the comment it carried");
  assert.deepEqual(
    elements(tree).filter((element) => element.props?.accessibilityRole === "button").map((element) => texts(element).join("").trim()),
    [m.allRuns],
    "an old run offers no way to review again: only going back",
  );
});

// #112 recheck (P2): one press, one action. An archived row holds no Markdown
// link any more, so an HTML page asks for the panel's page preview once (by
// reference) and a PDF asks for a host open once — never both, and never a
// second attempt against the path the run recorded.
test("an archived row takes exactly one action, for a page and for a PDF", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const page = fixture(archived, [{ id: "D1", state: "present" }]);
  // Make the archived D1 an HTML page, and then a PDF, in the same run record.
  const asPage = { ...page, dashboard: { ...page.dashboard, deliverables: [{ ...page.dashboard.deliverables[0], title: "Archived page", path: "reports/a.html" }] } };
  const props = { colors: {}, workspaceId: "ws-1", runId: 3, directory: "/repo", historical: true, isPending: false, error: null, onBack: () => {}, onOpenDeliverable: () => assert.fail("a page is not the preview dialog") };
  const html = harness.render(RunDetail, { ...props, result: asPage });
  const htmlRow = elements(html).find((element) => element.props?.accessibilityRole === "button" && texts(element).join("").includes("Archived page"));
  assert.ok(htmlRow, "the HTML row is a press");
  assert.equal(linksIn(htmlRow!).length, 0, "and holds no hidden Markdown link to follow as well");
  htmlRow!.props.onPress();
  assert.deepEqual(
    harness.pages.map(({ path, ref, runId }) => ({ path, ref, runId })),
    [{ path: "/repo/reports/a.html", ref: "D1", runId: 3 }],
    "one page preview, for this run's reference",
  );
  assert.deepEqual(harness.requests.filter(({ name }) => name === "adapter.open-file"), [], "and no tab was asked for");

  harness.pages.length = 0;
  const asPdf = { ...page, dashboard: { ...page.dashboard, deliverables: [{ ...page.dashboard.deliverables[0], title: "Archived pdf", path: "reports/a.pdf" }] } };
  const pdf = harness.render(RunDetail, { ...props, result: asPdf });
  const pdfRow = elements(pdf).find((element) => element.props?.accessibilityRole === "button" && texts(element).join("").includes("Archived pdf"));
  assert.ok(pdfRow, "the PDF row is a press");
  assert.equal(linksIn(pdfRow!).length, 0, "with no Markdown link to open an editor tab as well");
  pdfRow!.props.onPress();
  assert.deepEqual(
    harness.requests.filter(({ name }) => name === "progress.deliverable.open").map(({ input }) => ({ ref: input.ref, runId: input.runId })),
    [{ ref: "D1", runId: 3 }],
    "one host open, from this run's own copy",
  );
  assert.deepEqual(harness.pages, [], "and the page preview was not asked for");
});

// Every Markdown link inside a row, as the leaf string a Markdown element is
// handed: a hidden `[page](…)` is what a press would follow as well.
function linksIn(node: unknown): string[] {
  return texts(node).filter((value) => /\[[^\]]*\]\([^)]*\)/.test(value));
}

// The recovered report: a deliverable an earlier run recorded from another
// worktree, copied into this workspace's attachments, is inspectable again from
// that run's own record — and the preview is scoped to that run, whose D1 is not
// the live run's D1.
test("an archived deliverable that is still there opens the preview for its own run", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const result = fixture(archived, [{ id: "D1", state: "present" }]);
  const opened: Array<{ ref: string; group: string[] }> = [];
  const props = {
    colors: {},
    workspaceId: "ws-1",
    runId: 3,
    directory: "/repo",
    historical: true,
    result,
    isPending: false,
    error: null,
    onBack: () => {},
    onOpenDeliverable: (attachment: { ref: string }, group: Array<{ ref: string }>) => opened.push({ ref: attachment.ref, group: group.map((item) => item.ref) }),
  };
  const tree = harness.render(RunDetail, props);
  const row = elements(tree).find((element) => element.props?.accessibilityRole === "button" && texts(element).join("").includes("Archived report"));
  assert.ok(row, "a file that is still there is a press");
  row!.props.onPress();
  assert.deepEqual(plain(opened), [{ ref: "D1", group: ["D1"] }], "the preview is asked for the archived run's deliverable");
  // A file that is gone, moved outside, or a link is still only explained.
  const gone = fixture(archived, [{ id: "D1", state: "missing" }]);
  const quiet = harness.render(RunDetail, { ...props, result: gone });
  assert.equal(
    elements(quiet).filter((element) => element.props?.accessibilityRole === "button" && texts(element).join("").includes("Archived report")).length,
    0,
  );
});

// #241: a row shows a stage only while its task is working. A finished task keeps its last
// stage in the dashboard, so the row reads its state word alone, as the bar's tooltip does.
test("a row shows a stage only while its task is working, else its state word alone", () => {
  const harness = runHarness();
  const { RunDetail } = harness.h.load("client/run-browser.tsx");
  const m = harness.messages;
  const text = [
    line(at(0), "run.start", { title: "Stages" }),
    line(at(1), "ticket.add", { id: "T01", title: "Task 01: Finished", estimateMin: 30, points: 3, status: "working", stage: "Build" }),
    line(at(2), "ticket.update", { id: "T01", status: "done", stage: "Review" }),
    line(at(3), "ticket.add", { id: "T02", title: "Task 02: Blocked", estimateMin: 30, points: 3, status: "working", stage: "Build" }),
    line(at(4), "ticket.update", { id: "T02", status: "blocked" }),
    line(at(5), "ticket.add", { id: "T03", title: "Task 03: Working", estimateMin: 30, points: 3, status: "working", stage: "Build" }),
    line(at(6), "ticket.add", { id: "T04", title: "Task 04: Waiting to start", estimateMin: 30, points: 3 }),
  ].join("\n") + "\n";
  const result = fixture(text, []);
  const rows = texts(RunDetail({ colors: {}, directory: "/repo", historical: true, result, isPending: false, error: null, onBack: () => {} }));
  const sep = m.listSeparator;
  // A row's state line is drawn as separate strings: contiguous in the tree, in this order.
  const flat = rows.filter((row) => row !== "");
  const has = (...parts: string[]) => flat.some((_, i) => parts.every((part, j) => flat[i + j] === part));
  assert.ok(has(m.status.done, sep, "3 points"), "a finished task reads its state and points alone");
  assert.ok(has(m.status.blocked, sep, "3 points"), "a blocked task reads its state alone, not the stage before the block");
  assert.ok(has(m.status.working, `${sep}${m.stageLabel("Build")}`, sep, "3 points"), "a working task shows its stage");
  assert.ok(has(m.status.not_started, sep, "3 points"), "a task not started reads its state alone");
  assert.ok(!flat.includes(m.stageLabel("Review")), "a finished task's last stage is not shown");
});
