import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import type { TimelineStep } from "../shared/ticket-story.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

// #91: one catalog, English. No second catalog to keep in step and no language
// selection left behind: this test fails if either comes back.
test("there is one English catalog and no language selection left", async () => {
  await assert.rejects(readFile(new URL("locales/zh-CN.ts", import.meta.url), "utf8"), "the zh-CN catalog is gone");
  const catalogue = await readFile(new URL("i18n.ts", import.meta.url), "utf8");
  assert.doesNotMatch(catalogue, /zh-CN|resolveLocale|systemLocale|LanguagePreference|ProgressLocale/, "the helpers no longer carry a locale");
  const settings = await readFile(new URL("../shared/settings.ts", import.meta.url), "utf8");
  assert.doesNotMatch(settings, /zh-CN|LanguagePreference|LANGUAGE_PREFERENCES/, "no language preference list or type");
  const english = await readFile(new URL("locales/en.ts", import.meta.url), "utf8");
  assert.doesNotMatch(english, /^\s+language(?:Hint)?:/m, "the removed language picker leaves no message keys behind");
});

// #91: the guard the parity test became. Every key the client speaks through a
// catalog must exist in en.ts, whether it reads `m.<key>` (the usual panel
// habit) or the catalog directly (`messages.<key>`, as client/i18n.ts does), so
// a missing English string fails the suite instead of costing a Chinese twin
// nobody reviews.
test("every message key used in the client exists in the English catalog", () => {
  const { messages } = clientHarness(directory).load("client/i18n.ts");
  const client = join(directory, "client");
  const files = [
    ...readdirSync(client, { recursive: true })
      .filter((name): name is string => typeof name === "string" && /\.tsx?$/.test(name) && !name.includes(".test.") && !name.startsWith("locales/"))
      .map((name) => join("client", name)),
    join("src", "attention.ts"),
  ];
  const used = new Map<string, Set<string>>();
  for (const file of files) {
    for (const match of readFileSync(join(directory, file), "utf8").matchAll(/\b(?:m|messages)\.([A-Za-z][A-Za-z0-9]*)/g)) {
      const where = used.get(match[1]) ?? new Set<string>();
      where.add(file);
      used.set(match[1], where);
    }
  }
  assert.ok(used.size > 300, `the scan found the client's message reads (${used.size})`);
  // `lessThanMinute` is only ever read as `messages.lessThanMinute` in
  // client/i18n.ts; seeing it proves the scan covers direct catalog reads too.
  assert.ok(used.has("lessThanMinute"), "the scan covers messages.<key> reads, not only m.<key>");
  const missing = [...used].filter(([key]) => !(key in messages)).map(([key, where]) => `${key} (${[...where].join(", ")})`);
  assert.deepEqual(missing, [], "a key the client speaks must exist in the English catalog");
});

// #83: the panel is English only, so the display-language document is gone,
// and #91 removed the preference list and the second catalog it selected.
test("question behavior and notifications have separate documents and defaults, with no display language", () => {
  const { displaySettings, questionSettings, notificationsSettings } = clientHarness(directory).load("shared/settings.ts");
  assert.equal(displaySettings, undefined, "there is no display language setting any more");
  assert.equal(questionSettings.id, "questions");
  assert.equal(questionSettings.scope, "host");
  assert.deepEqual(plain(questionSettings.schema.parse({})), { mode: "work-around" });
  assert.deepEqual(plain(questionSettings.schema.parse({ mode: "stop", language: "zh-CN" })), { mode: "stop" }, "an old language field is ignored");
  assert.equal(notificationsSettings.id, "notifications");
  assert.deepEqual(plain(notificationsSettings.schema.parse({})), { questions: true });
});

test("the English catalog covers statuses, modes and note kinds while preserving authored interpolation", () => {
  const { messages } = clientHarness(directory).load("client/i18n.ts");
  assert.deepEqual(Object.keys(messages.status), ["not_started", "working", "blocked", "done", "skipped"]);
  assert.deepEqual(Object.keys(messages.questionModes), ["stop", "work-around", "keep-building"]);
  assert.deepEqual(Object.keys(messages.noteKinds), ["new", "improved", "fixed"]);
  assert.deepEqual([0, 1, 2].map(messages.questionCount), ["0 questions", "1 question", "2 questions"]);
  const authored = "API ${x} <b>Quoted</b> /tmp/My File.md";
  for (const text of [
    messages.openItem(authored),
    messages.copyItemPath(authored),
    messages.stageLabel(authored),
    messages.headlineDone(1, 2, authored),
    messages.itemHeading(authored),
  ]) {
    assert.ok(text.toLowerCase().includes(authored.toLowerCase()), text);
  }
});

test("client duration boundaries stay English and match the shared CLI formatters", () => {
  const h = clientHarness(directory);
  const { formatClientMinutes, formatClientWorkDone, formatClientAgo } = h.load("client/i18n.ts");
  const { formatMinutes, formatWorkDone } = h.load("shared/format.ts");
  const cases: Array<[number, string]> = [
    [-1, "<1m"],
    [0, "<1m"],
    [0.99, "<1m"],
    [1, "1m"],
    [59.9, "59m"],
    [60, "1h"],
    [61, "1h 1m"],
    [120, "2h"],
  ];
  for (const [minutes, text] of cases) {
    assert.equal(formatClientMinutes(minutes), text);
    assert.equal(formatMinutes(minutes), text);
  }
  assert.equal(formatClientWorkDone(0, 90), "0m of 1h 30m");
  assert.equal(formatClientWorkDone(30, 90, 62), "took 1h 2m, estimated 1h 30m", "the done summary keeps the estimate beside the time it took (#85)");
  assert.equal(formatWorkDone(0, 90), "0m of 1h 30m");
  const now = Date.parse("2026-10-21T12:00:00Z");
  assert.equal(formatClientAgo(new Date(now - 59_999).toISOString(), now), "just now");
  assert.equal(formatClientAgo(new Date(now - 60_000).toISOString(), now), "1m ago");
});

test("clock formatting is English and respects local calendar-day boundaries", () => {
  const { formatClientClock, formatClientTimeOfDay } = clientHarness(directory).load("client/i18n.ts");
  const at = new Date(2026, 9, 21, 13, 8);
  const full = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(at);
  assert.equal(formatClientClock(at.toISOString()), full);
  assert.equal(formatClientTimeOfDay(at.toISOString(), new Date(2026, 9, 21, 23, 59).getTime()), time);
  assert.equal(formatClientTimeOfDay(at.toISOString(), new Date(2026, 9, 22).getTime()), full);
  assert.equal(formatClientTimeOfDay(at.toISOString(), new Date(2027, 9, 21).getTime()), full);
});

function ticket(status: Ticket["status"]): Ticket {
  return {
    id: "T01",
    title: "Authored title",
    estimateMin: 10,
    status,
    statusSince: "2026-10-21T00:00:00Z",
    history: [],
  };
}

test("headlines derive from structured counts while preserving server copy and custom item labels, without repeating the questions count", () => {
  const h = clientHarness(directory);
  const { clientHeadline } = h.load("client/i18n.ts");
  const { EMPTY_DASHBOARD } = h.load("shared/dashboard.ts");
  const dashboard: Dashboard = {
    ...EMPTY_DASHBOARD,
    run: { title: "Authored run", startedAt: "2026-10-21T00:00:00Z", itemLabel: "API Task" },
    tickets: [ticket("done"), ticket("working"), ticket("skipped")],
    headline: [{ text: "Server copy", tone: "normal" }],
    questions: {
      open: [{ id: "Q1", title: "Choice", question: "Question?", options: [], recommended: "A", state: "waiting", files: [], askedAt: "2026-10-21T00:00:00Z" }],
      answered: [],
    },
    stuck: [{ kind: "manual", key: "manual:S1", id: "S1", title: "Authored blocker", reason: "Authored reason", since: "2026-10-21T00:00:00Z" }],
  };
  // #55: the open-question count lives on the questions section, not here, so
  // the same number is not stated twice inside the panel.
  assert.deepEqual(plain(clientHeadline(dashboard)), [
    { text: "1 of 2 api tasks done", tone: "normal" },
    { text: "1 stuck", tone: "danger" },
  ]);
  assert.equal(dashboard.headline[0].text, "Server copy");
});

test("timeline descriptors keep English labels and distinguish Added from later not-started steps", () => {
  const h = clientHarness(directory);
  const { ticketTimeline } = h.load("shared/ticket-story.ts");
  const { timelineLabel, messages } = h.load("client/i18n.ts");
  const steps: TimelineStep[] = ticketTimeline(
    {
      history: [
        { at: "2026-10-21T00:00:00Z", status: "not_started" },
        { at: "2026-10-21T00:01:00Z", status: "working", stage: "Authored stage" },
        { at: "2026-10-21T00:02:00Z", status: "not_started" },
        { at: "2026-10-21T00:03:00Z", status: "done" },
      ],
    },
    Date.parse("2026-10-21T00:04:00Z"),
  );
  assert.deepEqual(plain(steps.map((step) => timelineLabel(messages, step.label))), ["Added", "Authored stage stage", "Back to not started", "Done"]);
});

function languageHarness() {
  let current: unknown;
  const cleanups: Array<() => void> = [];
  const definitions: string[] = [];
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: () => current,
      useSyncExternalStore: (subscribe: (listener: () => void) => () => void, snapshot: () => unknown) => {
        cleanups.push(subscribe(() => {}));
        return snapshot();
      },
    },
    "@getpaseo/plugin/client": {
      // A stored language from an older build is still there; the panel must not read it.
      useSettings: (definition: { id: string }) => {
        definitions.push(definition.id);
        return { status: "ready", values: { language: "zh-CN" }, revision: "r1" };
      },
    },
  });
  function renderProvider() {
    const rendered = h.load("client/language.tsx").ProgressLanguageProvider({ children: null });
    current = rendered.props.value;
    return rendered.props.value;
  }
  return { h, cleanups, definitions, renderProvider };
}

test("the language provider renders English and never reads the removed display setting", () => {
  const h = languageHarness();
  const language = h.renderProvider();
  assert.deepEqual(Object.keys(language), ["messages"], "the provider hands out the English catalog and no locale");
  assert.equal(language.messages.questions, "Questions", "the English catalog is used even with zh-CN stored");
  assert.equal(language.messages.noProgress, "No progress recorded yet");
  assert.deepEqual(h.definitions, [], "no display.language read, so an old stored value can't break the panel");
});

// #83/#91: the pills read the panel's language provider, which is English only
// now. The in-place update still holds, and a later poll changes the count in
// the same pill instead of registering a new one.
test("pill icons keep English copy and update a same-mode label in place", async () => {
  for (const attention of [true, false]) {
    const harness = languageHarness();
    const { h, cleanups } = harness;
    // The icon reads the provider's value through the harness's useContext stub.
    harness.renderProvider();
    const { contributePills, PILL_POLL_MS } = h.load("client/pills.tsx");
    h.responses["progress.attention"] = {
      configured: true,
      questions: attention ? 2 : 0,
      stuck: attention ? 1 : 0,
      run: "ticketsLeft",
      panelOpened: attention,
    };
    const stop = contributePills(h.client);
    h.agents.bootstrap([{ agent: { id: "a", workspaceId: "w" } }]);
    h.workspaces.bootstrap([{ id: "w", workspaceDirectory: "/w", projectRootPath: "/w" }]);
    await h.flush();
    const [pill] = h.registrations;
    assert.equal(pill.button.title, attention ? "Progress needs you" : "Open Progress");
    assert.equal(pill.button.label, attention ? "2Q · 1 stuck" : "Progress");
    const renderIcon = () => {
      const icon = pill.button.icon({ workspaceId: "w", size: 12, color: "gray", theme: { colors: {} } });
      const child = icon.props.children;
      child.type(child.props);
    };
    renderIcon();
    assert.equal(pill.button.title, attention ? "Progress needs you" : "Open Progress", "the pill stays English");
    assert.equal(pill.button.label, attention ? "2Q · 1 stuck" : "Progress");
    assert.equal(h.registrations.length, 1);
    assert.equal(pill.removed, false);
    const timers = h.timers.size;
    // A later look in the same mode changes the count in place, not the pill.
    h.responses["progress.attention"] = { configured: true, questions: attention ? 3 : 0, stuck: attention ? 1 : 0, run: "ticketsLeft", panelOpened: attention };
    await h.tick(PILL_POLL_MS);
    await h.flush();
    assert.equal(pill.button.label, attention ? "3Q · 1 stuck" : "Progress");
    assert.equal(h.registrations.length, 1, "an in-place update, not a new pill");
    assert.equal(h.timers.size, timers, "the update schedules nothing extra");
    renderIcon();
    stop();
    for (const cleanup of cleanups) cleanup();
    assert.equal(h.timers.size, 0);
    assert.equal(h.agents.listenerCount, 0);
    assert.equal(h.workspaces.listenerCount, 0);
  }
});
