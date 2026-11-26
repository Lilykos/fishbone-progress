// Copying a handoff recap (#52): the panel and the run browser copy the same
// deterministic text, ask the worker for nothing, and start no work.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));
const NOW = Date.parse("2026-11-26T12:00:00.000Z");
type Element = { type: unknown; props: Record<string, any> };

function elements(node: unknown): Element[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node as Element, ...elements((node as Element).props?.children)];
}

function texts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  return texts((node as Element).props?.children);
}

// One stored event, as the command writes it.
function line(iso: string, type: string, body: Record<string, unknown>): string {
  return JSON.stringify({ v: 1, ts: iso, ...body, type });
}

const at = (minutes: number) => new Date(Date.parse("2026-11-26T10:00:00.000Z") + minutes * 60_000).toISOString();

const archivedText =
  [
    line(at(0), "run.start", { title: "First job" }),
    line(at(1), "ticket.add", { id: "T01", title: "Ticket 01: Archived auth", estimateMin: 30, status: "working", stage: "Build", source: { url: "https://github.com/Lilykos/orca-progress/issues/50" } }),
    line(at(2), "question.ask", { id: "Q1", title: "Format", question: "CSV or JSON?", options: [{ letter: "A", label: "CSV" }], recommend: "A" }),
    line(at(3), "deliverable.add", { id: "D1", title: "Archived report", path: "reports/a.md", kind: "report" }),
    line(at(4), "run.finish", { outcome: "Shipped the archived run" }),
  ].join("\n") + "\n";

const currentText =
  [
    line(at(60), "run.start", { title: "Second job" }),
    line(at(61), "ticket.add", { id: "T01", title: "Ticket 01: Current work", estimateMin: 20, status: "working", stage: "Build" }),
    line(at(62), "question.ask", { id: "Q1", title: "Format", question: "CSV or JSON?", options: [{ letter: "A", label: "CSV" }, { letter: "B", label: "JSON" }], recommend: "A" }),
  ].join("\n") + "\n";

function harness() {
  const copied: string[] = [];
  const toasts: string[] = [];
  const requests: string[] = [];
  let copyFails = false;
  let messages: any;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState: (initial: unknown) => [typeof initial === "function" ? (initial as () => unknown)() : initial, () => {}],
      useContext: () => ({ locale: "en", messages }),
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
    "@getpaseo/plugin/client": {
      useRpc:
        (contract: { name: string }) =>
        async () => {
          requests.push(contract.name);
          return {};
        },
    },
    "@tanstack/react-query": { useQuery: () => ({ data: undefined, isPending: true, error: null }) },
    "@getpaseo/plugin/client/ui": {
      Icon: () => null,
      Modal: Object.assign(({ open, children }: any) => (open ? children : null), { Content: ({ children }: any) => children }),
      useToast: () => ({ show: (text: string) => toasts.push(text), error: (text: string) => toasts.push(text) }),
      copyText: async (text: string) => {
        if (copyFails) throw new Error("clipboard blocked");
        copied.push(text);
      },
    },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  const { parseProgress, reduceProgress } = h.load("shared/dashboard.ts");
  const dashboardOf = (text: string) => reduceProgress(parseProgress(text), new Date(NOW)).dashboard;
  return {
    h,
    m: messages,
    copied,
    toasts,
    requests,
    setCopyFails(value: boolean) {
      copyFails = value;
    },
    dashboardOf,
    // The pressable labelled Copy recap, wherever a component drew it.
    press(nodes: unknown) {
      const found = elements(nodes).find((element) => element.props?.accessibilityRole === "button" && element.props?.accessibilityLabel === messages.copyRecap);
      assert.ok(found, `no "${messages.copyRecap}" button`);
      return found!.props.onPress();
    },
  };
}

test("Copy recap copies the current run's handoff text and asks the worker for nothing", async () => {
  const { h, m, copied, toasts, requests, dashboardOf, press } = harness();
  const { CopyRecapButton } = h.load("client/recap.tsx");
  const dashboard = dashboardOf(currentText);
  const tree = CopyRecapButton({ colors: {}, dashboard, workspace: "/repo/worktree-a" });
  await press(tree);

  assert.equal(copied.length, 1, "one press, one clipboard write");
  const text = copied[0];
  for (const expected of ["Workspace: /repo/worktree-a", "# Handoff recap: Second job", "T01 working, Build stage", "Q1 (Format)", "What to do next"]) {
    assert.ok(text.includes(expected), `the recap says "${expected}"\n\n${text}`);
  }
  assert.ok(!text.includes("First job"), "another run is not mixed in");
  assert.deepEqual(requests, [], "copying sends nothing anywhere and starts no work");
  assert.deepEqual(toasts, [m.recapCopied], "it says the recap is on the clipboard");
});

test("a failed copy says so instead of pretending it worked", async () => {
  const { h, m, copied, toasts, setCopyFails, dashboardOf, press } = harness();
  const { CopyRecapButton } = h.load("client/recap.tsx");
  setCopyFails(true);
  const tree = CopyRecapButton({ colors: {}, dashboard: dashboardOf(currentText), workspace: "/repo/worktree-a" });
  await press(tree);
  assert.deepEqual(copied, [], "nothing was copied");
  assert.deepEqual(toasts, [m.recapCopyFailed], "the failure is shown");
});

test("the run browser's copy says the run is archived and describes a missing file honestly", async () => {
  const { h, m, copied, requests } = harness();
  const { RunDetail } = h.load("client/run-browser.tsx");
  const { CopyRecapButton } = h.load("client/recap.tsx");
  const { parseProgress, reduceProgress } = h.load("shared/dashboard.ts");
  const dashboard = reduceProgress(parseProgress(archivedText), new Date(NOW)).dashboard;
  const run = dashboard.run!;
  const result = {
    run: {
      id: 3,
      title: run.title,
      itemLabel: run.itemLabel,
      startedAt: run.startedAt,
      finishedAt: run.finished?.at ?? null,
      outcome: run.finished?.outcome ?? null,
      tickets: dashboard.tickets.length,
      unfinished: 0,
      questions: dashboard.questions.open.length,
    },
    dashboard,
    files: [{ id: "D1", state: "missing" }],
    activityTotal: 0,
  };
  const tree = RunDetail({ colors: {}, result, isPending: false, error: null, onBack: () => {}, directory: "/repo/worktree-a", historical: true });
  // The archived run offers the copy, and only that, next to the way back.
  const action = elements(tree).find((element) => element.type === CopyRecapButton);
  assert.ok(action, "the archived run offers Copy recap");
  assert.equal(action!.props.historical, true, "and its recap says the run is archived");
  assert.deepEqual(action!.props.files, [{ id: "D1", state: "missing" }], "the file check the browser already did");
  await elements(CopyRecapButton(action!.props)).find((element) => element.props?.accessibilityRole === "button")!.props.onPress();
  assert.equal(copied.length, 1);
  const text = copied[0];
  assert.match(text, /Archived run: .*read-only/im, "the archived run is named as such");
  assert.match(text, /Status: finished .*Shipped the archived run/);
  assert.match(text, /no file at that path any more/, "a missing deliverable is described, not claimed");
  assert.match(text, /https:\/\/github\.com\/Lilykos\/orca-progress\/issues\/50/, "the archived source link is kept");
  assert.deepEqual(requests, [], "the browser copies what it already read");
});
