// #208: what a screen reader and the keyboard get from the run header and the rows
// it shares with the panel: the logo, the Started / Finished / Updated lines, the
// Worked or Took group, the Done fold row, the separator dots and the decorative icons.
// Rendered in jsdom, so the tree checked is the one the browser builds.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { orcaTheme } from "@getpaseo/plugin/client";
import type { Ticket } from "../shared/dashboard.ts";
import { Icon } from "../adapter/ui.tsx";
import { DatedLine, RunStarted } from "./run-identity.tsx";
import { Logo } from "./logo.tsx";
import { BrandLockup } from "./wordmark.tsx";
import { FinishedRow } from "./ticket-row.tsx";
import { ProgressBar } from "./progress-bar-view.tsx";
import { ticketLines } from "./ticket-lines.tsx";

const colors = orcaTheme.colors;
const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

async function render(element: React.ReactElement) {
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  return { container, stop: () => act(async () => root.unmount()) };
}

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: "T01",
  title: "T01: Signed URLs",
  points: 3,
  status: "working",
  statusSince: minutesAgo(10),
  workingSince: minutesAgo(10),
  lastUpdateAt: minutesAgo(1),
  history: [],
  ...overrides,
});

// The panel's focus order: what a Tab press reaches, in document order.
function tabStops(root: ParentNode): Element[] {
  return [...root.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [role='button']")].filter(
    (element) => element.getAttribute("tabindex") !== "-1" && !element.closest("[aria-hidden='true']"),
  );
}

test("the logo is one image with the name fishbone Progress logo, and takes no tab stop", async () => {
  const { container, stop } = await render(h(Logo, { size: 48 }));
  try {
    const image = container.querySelector("[role='img']") as HTMLElement;
    assert.ok(image, "the logo is an image role");
    assert.equal(image.getAttribute("aria-label"), "fishbone Progress logo");
    assert.equal(image.hasAttribute("tabindex"), false, "no tabindex");
    assert.deepEqual(tabStops(container), [], "the logo and what it holds are not tab stops");
    const svg = container.querySelector("svg");
    assert.equal(svg?.getAttribute("aria-hidden"), "true", "the svg inside is not a second image (#302)");
    assert.equal(svg?.getAttribute("focusable"), "false");
    assert.equal(container.querySelector("title"), null, "no <title>: it would show as a tooltip");
  } finally {
    await stop();
  }
});

test("the lockup announces the brand once: the wordmark names it and the logo beside it is decorative (#302)", async () => {
  const { container, stop } = await render(h(BrandLockup, { colors }));
  try {
    const announced = [...container.querySelectorAll("[role='img']")].filter(
      (element) => element.getAttribute("aria-hidden") !== "true" && !element.closest("[aria-hidden='true']"),
    );
    assert.deepEqual(
      announced.map((element) => element.getAttribute("aria-label")),
      ["fishbone Progress"],
      "one brand announcement for the one conceptual mark",
    );
    const logoSvg = [...container.querySelectorAll("svg")].find((svg) => svg.getAttribute("viewBox") === "0 0 512 512");
    assert.ok(logoSvg?.closest("[aria-hidden='true']"), "the logo is hidden from assistive tech");
    assert.equal(logoSvg?.getAttribute("aria-hidden"), "true", "its svg is hidden too");
    assert.equal(logoSvg?.getAttribute("focusable"), "false");
    assert.equal(container.querySelector("title"), null, "neither mark keeps a <title>");
    assert.deepEqual(tabStops(container), [], "the lockup adds no tab stop");
  } finally {
    await stop();
  }
});

test("Started reads as its label, then the date", async () => {
  const { container, stop } = await render(h(RunStarted, { colors, startedAt: minutesAgo(200) }));
  try {
    const line = container.textContent ?? "";
    assert.match(line, /^Started/, "the label comes first in reading order");
    assert.ok(line.length > "Started".length + 3, "then the date");
  } finally {
    await stop();
  }
});

test("a dated line keeps its label before its value in the tree, so both are read in that order", async () => {
  const { container, stop } = await render(h(DatedLine, { colors, label: "Updated", children: "Nov 30, 11:58 AM" }));
  try {
    const texts = [...container.querySelectorAll("div")].flatMap((element) => (element.children.length ? [] : [element.textContent]));
    assert.deepEqual(texts, ["Updated", "Nov 30, 11:58 AM"]);
  } finally {
    await stop();
  }
});

test("the Worked group reads as one sentence: worked 3h 53m (no estimate any more, #230)", async () => {
  const progress = { percent: 21, donePoints: 0, totalPoints: 15, forecastLeftMin: null, segments: [] };
  const { container, stop } = await render(h(ProgressBar, { colors, progress, tickets: [ticket({ workingSince: minutesAgo(233), statusSince: minutesAgo(233) })], now: NOW, liveness: "running", reporting: [] }));
  try {
    const group = container.querySelector("[aria-label='worked 3h 53m']") as HTMLElement | null;
    assert.ok(group, "one labelled group holds the sentence");
    assert.equal(group.getAttribute("role"), "group", "a labelled group must have a role, or a screen reader drops its name");
  } finally {
    await stop();
  }
});

test("the Worked group with a forecast reads as one sentence: worked 3h 53m, about 2h 10m left (#231)", async () => {
  const progress = { percent: 40, donePoints: 6, totalPoints: 15, forecastLeftMin: 130, segments: [] };
  const { container, stop } = await render(h(ProgressBar, { colors, progress, tickets: [ticket({ workingSince: minutesAgo(233), statusSince: minutesAgo(233) })], now: NOW, liveness: "running", reporting: [] }));
  try {
    const group = container.querySelector("[aria-label='worked 3h 53m, about 2h 10m left']") as HTMLElement | null;
    assert.ok(group, "one labelled group holds the worked time and the left time");
    assert.equal(group.getAttribute("role"), "group");
    assert.match(group.textContent ?? "", /Left ~2h 10m/, "the left fact is drawn beside Worked");
  } finally {
    await stop();
  }
});

test("the Took group, once the run is done, reads as: took 3h 53m (#230)", async () => {
  const progress = { percent: 100, donePoints: 15, totalPoints: 15, forecastLeftMin: null, tookMin: 233, segments: [] };
  const done = ticket({ status: "done", workingSince: undefined, statusSince: minutesAgo(5) });
  const { container, stop } = await render(h(ProgressBar, { colors, progress, tickets: [done], now: NOW, liveness: "paused", reporting: [] }));
  try {
    const group = container.querySelector("[aria-label='took 3h 53m']") as HTMLElement | null;
    assert.ok(group, "one labelled group holds the sentence");
    assert.equal(group.getAttribute("role"), "group");
  } finally {
    await stop();
  }
});

test("the Done fold row's name says how many are done and how long they took, not only an icon", async () => {
  const done = [ticket({ id: "T01", status: "done", workingSince: minutesAgo(200), statusSince: minutesAgo(70) })];
  const { container, stop } = await render(h(FinishedRow, { colors, tickets: done, onPress() {} }));
  try {
    const row = container.querySelector("[role='button']") as HTMLElement;
    assert.equal(row.getAttribute("aria-label"), "Show 1 done, took 2h 10m");
  } finally {
    await stop();
  }
});

test("the separator dots between a row's state, chat and issue are hidden from screen readers", async () => {
  const working = ticket({ stage: "Build", stageSince: minutesAgo(20), source: { url: "https://github.com/Lilykos/fishbone-progress/issues/208" } });
  const { container, stop } = await render(
    h("div", null, ticketLines({ colors, ticket: working, now: NOW, presence: "working", snapshot: { title: "Polish chat", agent: "claude" } as never, place: null }).line2),
  );
  try {
    const dots = [...container.querySelectorAll("span, div")].filter((element) => element.childElementCount === 0 && element.textContent?.trim() === "·");
    assert.equal(dots.length, 2, "a state, a chat and an issue make two separators");
    for (const dot of dots) assert.ok(dot.closest("[aria-hidden='true']"), `a separator dot is hidden: ${dot.outerHTML}`);
  } finally {
    await stop();
  }
});

test("the decorative icons (the flag, the clock, the check) are hidden from screen readers", async () => {
  const { container, stop } = await render(h(Fragment, null, h(Icon, { name: "Flag" }), h(Icon, { name: "Clock" }), h(Icon, { name: "CircleCheck" })));
  try {
    const icons = [...container.querySelectorAll("svg")];
    assert.equal(icons.length, 3);
    for (const icon of icons) assert.equal(icon.getAttribute("aria-hidden"), "true", icon.outerHTML.slice(0, 80));
  } finally {
    await stop();
  }
});

test("Tab order is unchanged: the logo adds no stop, and the header's only stop is the one it always had", async () => {
  const done = [ticket({ status: "done", workingSince: minutesAgo(200), statusSince: minutesAgo(70) })];
  const { container, stop } = await render(h(Fragment, null, h(Logo, { size: 48 }), h("span", null, "Run title"), h(FinishedRow, { colors, tickets: done, onPress() {} })));
  try {
    const stops = tabStops(container);
    assert.equal(stops.length, 1, "one stop: the Done row");
    assert.equal(stops[0].getAttribute("role"), "button");
  } finally {
    await stop();
  }
});
