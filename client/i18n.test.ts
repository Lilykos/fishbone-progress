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
// Code with its full-line comments removed: a commented-out `m.key` is not a
// reader, and scanning comments was letting dead keys look used (#150 review).
function withoutComments(source: string): string {
  return source
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !(trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*"));
    })
    .join("\n");
}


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
    for (const match of withoutComments(readFileSync(join(directory, file), "utf8")).matchAll(/\b(?:m|messages)\.([A-Za-z][A-Za-z0-9]*)/g)) {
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

// The other direction (#150 review): a catalog key nothing reads is dead weight
// that keeps being copied forward and reads as if a screen still uses it. The
// scan above proves reads resolve; this proves keys are read at all.
test("every catalog key is read somewhere, or is listed as deliberately kept", () => {
  const { messages } = clientHarness(directory).load("client/i18n.ts");
  const client = join(directory, "client");
  const files = [
    ...readdirSync(client, { recursive: true })
      .filter((name): name is string => typeof name === "string" && /\.tsx?$/.test(name) && !name.includes(".test.") && !name.startsWith("locales/"))
      .map((name) => join("client", name)),
    join("src", "attention.ts"),
    // The host draws the no-workspace screen from the catalog (Fishbone header).
    join("adapter", "host.tsx"),
  ];
  const read = new Set<string>();
  for (const file of files) {
    for (const match of withoutComments(readFileSync(join(directory, file), "utf8")).matchAll(/\b(?:m|messages)\.([A-Za-z][A-Za-z0-9]*)/g)) read.add(match[1]);
  }
  // #309: no key is kept unread any more. The Paseo agent-tools copy that
  // was kept here is deleted with the branches that read it, because Orca's
  // tools handler can never produce the states that rendered it.
  const kept = new Set<string>();
  const unread = Object.keys(messages).filter((key) => !read.has(key) && !kept.has(key));
  assert.deepEqual(unread, [], "a catalog key no screen reads should be deleted, not carried");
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

// #299 characterization, written before the shared-decomposition refactor and
// pinned to the strings both stacks produce today: the refactor may move the
// arithmetic, but these strings must not move with it. The two stacks are
// pinned separately where they already differ (the client's took/left under a
// minute read "<1m"; the shared spent form reads "0m").
test("client duration boundaries stay English and match the shared CLI formatters", () => {
  const h = clientHarness(directory);
  const { formatClientMinutes, formatClientSpent, formatClientWorkDone, formatClientAgo } = h.load("client/i18n.ts");
  const { formatMinutes, formatSpent, formatWorkDone } = h.load("shared/format.ts");
  const cases: Array<[number, string]> = [
    [-1, "<1m"],
    [0, "<1m"],
    [0.5, "<1m"],
    [0.99, "<1m"],
    [1, "1m"],
    [59, "59m"],
    [59.9, "59m"],
    [60, "1h"],
    [61, "1h 1m"],
    [90, "1h 30m"],
    [120, "2h"],
    [1440, "24h"],
    [1441, "24h 1m"],
    [1500, "25h"],
  ];
  for (const [minutes, text] of cases) {
    assert.equal(formatClientMinutes(minutes), text, `client minutes for ${minutes}`);
    assert.equal(formatMinutes(minutes), text, `shared minutes for ${minutes}`);
  }
  // The spent form: never "<1m" for nothing, in either stack. The client side
  // of this table is what the inline zero-spent ternaries produced before
  // #299; formatClientSpent is pinned against the same strings.
  const spentCases: Array<[number, string]> = [
    [-1, "0m"],
    [0, "0m"],
    [0.5, "0m"],
    [0.99, "0m"],
    [1, "1m"],
    [59, "59m"],
    [59.9, "59m"],
    [60, "1h"],
    [61, "1h 1m"],
    [90, "1h 30m"],
    [1440, "24h"],
    [1441, "24h 1m"],
  ];
  for (const [minutes, text] of spentCases) {
    assert.equal(formatSpent(minutes), text, `shared spent for ${minutes}`);
    assert.equal(formatClientSpent(minutes), text, `client spent for ${minutes}`);
    assert.equal(formatClientWorkDone({ workedMin: minutes, leftMin: null }), `worked ${text}`, `client worked (spent) for ${minutes}`);
  }
  // Shared work-done, by named options (#299). Took wins over left.
  const sharedWorkDone: Array<[Record<string, unknown>, string]> = [
    [{ workedMin: 0, leftMin: null }, "worked 0m"],
    [{ workedMin: 0.5, leftMin: null }, "worked 0m"],
    [{ workedMin: 1, leftMin: null }, "worked 1m"],
    [{ workedMin: 59, leftMin: 0 }, "worked 59m, about 0m left"],
    [{ workedMin: 59, leftMin: 1 }, "worked 59m, about 1m left"],
    [{ workedMin: 60, leftMin: 61 }, "worked 1h, about 1h 1m left"],
    [{ workedMin: 90, leftMin: 1440 }, "worked 1h 30m, about 24h left"],
    [{ workedMin: 1440, leftMin: null }, "worked 24h"],
    [{ workedMin: 120, leftMin: null, tookMin: 0 }, "took 0m"],
    [{ workedMin: 120, leftMin: null, tookMin: 0.99 }, "took 0m"],
    [{ workedMin: 120, leftMin: null, tookMin: 1 }, "took 1m"],
    [{ workedMin: 120, leftMin: null, tookMin: 62 }, "took 1h 2m"],
    [{ workedMin: 120, leftMin: 130, tookMin: 62 }, "took 1h 2m"],
    [{ workedMin: 30, leftMin: null, tookMin: 1441 }, "took 24h 1m"],
  ];
  for (const [options, text] of sharedWorkDone) {
    assert.equal(formatWorkDone(options), text, `shared work-done for ${JSON.stringify(options)}`);
  }
  // Client work-done takes the same named options (#299). Its took/left under
  // a minute read "<1m" through formatClientMinutes, unlike its worked
  // branch; pinned as it was before the refactor.
  const clientWorkDone: Array<[Record<string, unknown>, string]> = [
    [{ workedMin: 0, leftMin: null }, "worked 0m"],
    [{ workedMin: 45, leftMin: null }, "worked 45m"],
    [{ workedMin: 59, leftMin: 0 }, "worked 59m, about <1m left"],
    [{ workedMin: 59, leftMin: 1 }, "worked 59m, about 1m left"],
    [{ workedMin: 60, leftMin: 61 }, "worked 1h, about 1h 1m left"],
    [{ workedMin: 90, leftMin: 1440 }, "worked 1h 30m, about 24h left"],
    [{ workedMin: 1440, leftMin: null }, "worked 24h"],
    [{ workedMin: 120, leftMin: null, tookMin: 0 }, "took <1m"],
    [{ workedMin: 120, leftMin: null, tookMin: 0.99 }, "took <1m"],
    [{ workedMin: 120, leftMin: null, tookMin: 1 }, "took 1m"],
    [{ workedMin: 30, leftMin: null, tookMin: 62 }, "took 1h 2m"],
    [{ workedMin: 30, leftMin: 130, tookMin: 62 }, "took 1h 2m"],
    [{ workedMin: 30, leftMin: null, tookMin: 1441 }, "took 24h 1m"],
  ];
  for (const [options, text] of clientWorkDone) {
    assert.equal(formatClientWorkDone(options), text, `client work-done for ${JSON.stringify(options)}`);
  }
  const now = Date.parse("2026-10-21T12:00:00Z");
  assert.equal(formatClientAgo(new Date(now - 59_999).toISOString(), now), "just now");
  assert.equal(formatClientAgo(new Date(now - 60_000).toISOString(), now), "1m ago");
});

// #299: the client's zero-spent case was re-inlined at every call site. It now
// lives in formatClientSpent (client/i18n.ts), so no client source may carry
// the inline ternary again.
test("no client site re-inlines the zero-spent ternary", () => {
  const client = join(directory, "client");
  const files = readdirSync(client, { recursive: true })
    .filter((name): name is string => typeof name === "string" && /\.tsx?$/.test(name) && !name.includes(".test.") && !name.startsWith("locales/"))
    .map((name) => join("client", name));
  const offenders = files.filter((file) => /<\s*1\s*\?\s*(?:m|messages)\.zeroMinutes/.test(withoutComments(readFileSync(join(directory, file), "utf8"))));
  assert.deepEqual(offenders, [], "zero spent minutes go through formatClientSpent, not an inline ternary");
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
    points: 1,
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
    { text: "1 of 2 tasks done", tone: "normal" },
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
