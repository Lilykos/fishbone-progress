import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import type { TimelineStep } from "../shared/ticket-story.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("explicit preferences override system locale without selecting Simplified for Traditional Chinese", () => {
  const { resolveLocale } = clientHarness(directory).load("client/i18n.ts");
  for (const system of ["zh", "zh-CN", "zh_SG", "zh-Hans", "zh-Hans-CN", "ZH-hans-sg", "zh-Hans-HK", "zh-Hans-TW", "zh-u-nu-hanidec", "zh-CN-u-ca-chinese"])
    assert.equal(resolveLocale("system", system), "zh-CN", system);
  for (const system of ["", "en-US", "fr-FR", "zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-CN", "zh-Hant-TW-u-nu-hanidec", "zh-US"])
    assert.equal(resolveLocale("system", system), "en", system);
  assert.equal(resolveLocale("en", "zh-CN"), "en");
  assert.equal(resolveLocale("zh-CN", "en-US"), "zh-CN");
});

// #83: the panel is English only, so the display-language document is gone.
// The catalogs and the locale helpers stay for the parts the panel still reads.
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

test("catalogs cover statuses, modes and note kinds while preserving authored interpolation", () => {
  const { messagesFor } = clientHarness(directory).load("client/i18n.ts");
  const en = messagesFor("en");
  const zh = messagesFor("zh-CN");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  assert.deepEqual(Object.keys(en.status), Object.keys(zh.status));
  assert.deepEqual(Object.keys(en.questionModes), ["stop", "work-around", "keep-building"]);
  assert.deepEqual(Object.keys(en.noteKinds), Object.keys(zh.noteKinds));
  assert.deepEqual([0, 1, 2].map(en.questionCount), ["0 questions", "1 question", "2 questions"]);
  assert.deepEqual([0, 1, 2].map(zh.questionCount), ["0 个问题", "1 个问题", "2 个问题"]);
  const authored = "API ${x} <b>Quoted</b> /tmp/My File.md";
  for (const m of [en, zh]) {
    assert.ok(m.openItem(authored).includes(authored));
    assert.ok(m.copyItemPath(authored).includes(authored));
    assert.ok(m.stageLabel(authored).includes(authored));
    assert.ok(m.headlineDone(1, 2, authored).toLowerCase().includes(authored.toLowerCase()));
    assert.ok(m.itemHeading(authored).startsWith(authored));
  }
  assert.equal(zh.itemHeading("Ticket"), "Ticket");
});

test("client duration boundaries localize while shared CLI formatters remain English", () => {
  const h = clientHarness(directory);
  const { formatClientMinutes, formatClientWorkDone, formatClientAgo } = h.load("client/i18n.ts");
  const { formatMinutes, formatWorkDone } = h.load("shared/format.ts");
  const cases: Array<[number, string, string]> = [
    [-1, "<1m", "<1 分钟"],
    [0, "<1m", "<1 分钟"],
    [0.99, "<1m", "<1 分钟"],
    [1, "1m", "1 分钟"],
    [59.9, "59m", "59 分钟"],
    [60, "1h", "1 小时"],
    [61, "1h 1m", "1 小时 1 分钟"],
    [120, "2h", "2 小时"],
  ];
  for (const [minutes, en, zh] of cases) {
    assert.equal(formatClientMinutes("en", minutes), en);
    assert.equal(formatClientMinutes("zh-CN", minutes), zh);
    assert.equal(formatMinutes(minutes), en);
  }
  assert.equal(formatClientWorkDone("zh-CN", 0, 90), "0 分钟 / 1 小时 30 分钟");
  assert.equal(formatClientWorkDone("zh-CN", 30, 90, 62), "took 1 小时 2 分钟, estimated 1 小时 30 分钟", "the done summary keeps the estimate beside the time it took (#85)");
  assert.equal(formatWorkDone(0, 90), "0m of 1h 30m");
  const now = Date.parse("2026-10-21T12:00:00Z");
  assert.equal(formatClientAgo("zh-CN", new Date(now - 59_999).toISOString(), now), "刚刚");
  assert.equal(formatClientAgo("zh-CN", new Date(now - 60_000).toISOString(), now), "1 分钟前");
  assert.equal(formatClientAgo("en", new Date(now - 60_000).toISOString(), now), "1m ago");
});

test("clock formatting uses explicit locales and local calendar-day boundaries", () => {
  const { formatClientClock, formatClientTimeOfDay } = clientHarness(directory).load("client/i18n.ts");
  const at = new Date(2026, 9, 21, 13, 8);
  for (const locale of ["en", "zh-CN"]) {
    const full = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(at);
    assert.equal(formatClientClock(locale, at.toISOString()), full);
    assert.equal(formatClientTimeOfDay(locale, at.toISOString(), new Date(2026, 9, 21, 23, 59).getTime()), time);
    assert.equal(formatClientTimeOfDay(locale, at.toISOString(), new Date(2026, 9, 22).getTime()), full);
    assert.equal(formatClientTimeOfDay(locale, at.toISOString(), new Date(2027, 9, 21).getTime()), full);
  }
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
  assert.deepEqual(plain(clientHeadline("en", dashboard)), [
    { text: "1 of 2 api tasks done", tone: "normal" },
    { text: "1 stuck", tone: "danger" },
  ]);
  assert.deepEqual(plain(clientHeadline("zh-CN", dashboard)), [
    { text: "API Task 已完成 1/2", tone: "normal" },
    { text: "1 项卡住", tone: "danger" },
  ]);
  assert.equal(dashboard.headline[0].text, "Server copy");
});

test("timeline descriptors preserve English labels and distinguish Added from later not-started steps", () => {
  const h = clientHarness(directory);
  const { ticketTimeline } = h.load("shared/ticket-story.ts");
  const { timelineLabel, messagesFor } = h.load("client/i18n.ts");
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
  assert.deepEqual(plain(steps.map((step) => timelineLabel(messagesFor("en"), step.label))), ["Added", "Authored stage stage", "Back to not started", "Done"]);
  assert.deepEqual(plain(steps.map((step) => timelineLabel(messagesFor("zh-CN"), step.label))), ["已添加", "Authored stage 阶段", "恢复为未开始", "已完成"]);
});

function languageHarness() {
  let current: unknown;
  const effects: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  const definitions: string[] = [];
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: () => current,
      useEffect: (effect: () => void) => effects.push(effect),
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
  return { h, effects, cleanups, definitions, renderProvider };
}

test("the language provider renders English and never reads the removed display setting", () => {
  const h = languageHarness();
  const language = h.renderProvider();
  assert.equal(language.locale, "en", "the panel locale is English");
  assert.equal(language.messages.questions, "Questions", "the English catalog is used even with zh-CN stored");
  assert.equal(language.messages.noProgress, "No progress recorded yet");
  assert.deepEqual(h.definitions, [], "no display.language read, so an old stored value can't break the panel");
});

// #83: the pills read the panel's language provider, which is English only now,
// so a stored language no longer relabels them. The in-place update still holds.
test("pill icons keep English copy, update a same-mode label in place and ignore late effects after cleanup", async () => {
  for (const attention of [true, false]) {
    const harness = languageHarness();
    const { h, effects, cleanups } = harness;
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
    effects.shift()?.();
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
    const updates = pill.updates;
    stop();
    effects.shift()?.();
    assert.equal(pill.updates, updates, "a late effect after cleanup changes nothing");
    for (const cleanup of cleanups) cleanup();
    assert.equal(h.timers.size, 0);
    assert.equal(h.agents.listenerCount, 0);
    assert.equal(h.workspaces.listenerCount, 0);
  }
});
