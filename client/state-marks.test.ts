// #245: the livelier panel's marks. A stage pill with an icon and a stage colour, the
// header's stat tiles, and the Done fold row's check, count, Took and chevron. (The task
// rows' and the Done row's points chips are gone, #255; the dialog keeps its title chip.) Mounted in jsdom, so what is checked is the tree the
// browser builds; the colours are read from each mark's test id and from the pure maps.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { ICONS } from "../adapter/icons.ts";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import { FinishedRow } from "./ticket-row.tsx";
import { NarrowProvider } from "./narrow.tsx";
import { ProgressBar } from "./progress-bar-view.tsx";
import { chipTone, PointsChip, stageStyle, toneHue } from "./state-marks.tsx";
import { ticketLines } from "./ticket-lines.tsx";

const colors = {
  foreground: "#18181b",
  foregroundMuted: "#6b6b74",
  border: "#d9d9de",
  surface0: "#ffffff",
  surface1: "#f8f8fa",
  surface2: "#eeeef2",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#30a46c",
  statusWarning: "#e2a336",
  statusDanger: "#e5484d",
};
const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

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

async function render(element: React.ReactElement) {
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  return { container, stop: () => act(async () => root.unmount()) };
}

// What a Tab press reaches, in document order.
function tabStops(root: ParentNode): Element[] {
  return [...root.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [role='button']")].filter(
    (element) => element.getAttribute("tabindex") !== "-1" && !element.closest("[aria-hidden='true']"),
  );
}

test("a task's chip tone follows its state: working, done, blocked, and muted for waiting, added and skipped", () => {
  assert.equal(chipTone(ticket({ status: "working" })), "working");
  assert.equal(chipTone(ticket({ status: "done" })), "done");
  assert.equal(chipTone(ticket({ status: "blocked" })), "blocked");
  assert.equal(chipTone(ticket({ status: "not_started" })), "muted");
  assert.equal(chipTone(ticket({ status: "skipped" })), "muted");
  assert.equal(chipTone(ticket({ status: "not_started", waitingFor: { id: "T02", title: "T02: Login" } })), "muted", "a task that waits is muted");
  assert.equal(chipTone(ticket({ status: "blocked", waitingFor: { id: "T02", title: "T02: Login" } })), "muted", "waiting wins, as the row's words say Waits for");
});

test("each tone's hue is a theme token: accent, success, danger, and the muted foreground", () => {
  assert.equal(toneHue("working", colors), colors.accent);
  assert.equal(toneHue("done", colors), colors.statusSuccess);
  assert.equal(toneHue("blocked", colors), colors.statusDanger);
  assert.equal(toneHue("muted", colors), colors.foregroundMuted);
});

for (const tone of ["working", "done", "blocked", "muted"] as const) {
  for (const points of [1, 2, 3, 5, 8] as const) {
    test(`the ${tone} chip for ${points} point${points === 1 ? "" : "s"} draws the number, is hidden from screen readers and takes no tab stop`, async () => {
      const { container, stop } = await render(h(PointsChip, { colors, points, tone }));
      try {
        const chip = container.querySelector(`[data-testid="points-chip-${tone}"]`) as HTMLElement | null;
        assert.ok(chip, "the chip names its tone in its test id");
        assert.equal(chip.textContent, String(points), "the bold number alone");
        assert.equal(chip.getAttribute("aria-hidden"), "true", "decorative: the row's spoken label already says the size");
        assert.deepEqual(tabStops(container), [], "no tab stop");
      } finally {
        await stop();
      }
    });
  }
}

test("the stage map: Build a wrench on accent, Verify a shield on success, Review an eye on warning, Fixes a bug on danger", () => {
  assert.deepEqual(stageStyle("Build", colors), { kind: "build", icon: "Wrench", hue: colors.accent });
  assert.deepEqual(stageStyle("Verify", colors), { kind: "verify", icon: "ShieldCheck", hue: colors.statusSuccess });
  assert.deepEqual(stageStyle("Review", colors), { kind: "review", icon: "Eye", hue: colors.statusWarning });
  assert.deepEqual(stageStyle("Fixes", colors), { kind: "fixes", icon: "Bug", hue: colors.statusDanger });
  assert.deepEqual(stageStyle("  review ", colors), stageStyle("Review", colors), "the stage name is matched without case or edge spaces");
});

test("any other stage, and a working task with no stage, is a dot on accent", () => {
  for (const stage of ["Verifying both regressions against a narrow panel", "Deploy", "", undefined]) {
    assert.deepEqual(stageStyle(stage, colors), { kind: "other", icon: "Dot", hue: colors.accent }, `stage ${JSON.stringify(stage)}`);
  }
});

test("every icon the new marks name is bundled, so none draws nothing", () => {
  for (const name of ["Wrench", "ShieldCheck", "Eye", "Bug", "Dot", "CircleCheck", "Timer", "Hourglass", "Check"]) {
    assert.ok(name in ICONS, `${name} is listed in adapter/icons.ts`);
  }
});

test("a stage pill draws its icon before the word, hidden from screen readers; the word is unchanged", async () => {
  for (const [stage, icon] of [["Build", "wrench"], ["Verify", "shield-check"], ["Review", "eye"], ["Fixes", "bug"]] as const) {
    const lines = ticketLines({ colors: colors as never, ticket: ticket({ stage, stageSince: minutesAgo(5) }), now: NOW, presence: null, snapshot: null as never, place: null });
    const { container, stop } = await render(h("div", null, lines.line2));
    try {
      const pill = container.querySelector(`[data-testid^="stage-pill-"]`) as HTMLElement | null;
      assert.ok(pill, `${stage}: the pill is drawn`);
      assert.equal(pill.textContent, stage, `${stage}: the pill's word is the stage`);
      const svg = pill.querySelector("svg");
      assert.ok(svg, `${stage}: the pill has an icon`);
      assert.match(svg.getAttribute("class") ?? "", new RegExp(`lucide-${icon}\\b`), `${stage}: the ${icon} icon`);
      assert.equal(svg.getAttribute("aria-hidden"), "true", `${stage}: the icon is decorative`);
      assert.ok(pill.firstElementChild?.contains(svg), `${stage}: the icon comes before the word`);
    } finally {
      await stop();
    }
  }
});

test("any other stage's pill leads with a small disc in the accent's ink, hidden from screen readers", async () => {
  const lines = ticketLines({ colors: colors as never, ticket: ticket({ stage: "Polish copy", stageSince: minutesAgo(5) }), now: NOW, presence: null, snapshot: null as never, place: null });
  const { container, stop } = await render(h("div", null, lines.line2));
  try {
    const pill = container.querySelector('[data-testid="stage-pill-other"]') as HTMLElement | null;
    assert.ok(pill, "the pill is drawn");
    assert.equal(pill.textContent, "Polish copy");
    const dot = pill.querySelector('[data-testid="stage-dot"]');
    assert.ok(dot, "the dot is drawn");
    assert.equal(pill.firstElementChild, dot, "before the word");
    assert.equal(dot.getAttribute("aria-hidden"), "true");
  } finally {
    await stop();
  }
});

const progressFor = (overrides: Partial<Dashboard["progress"]>): Dashboard["progress"] =>
  ({ percent: 40, donePoints: 4, totalPoints: 10, forecastLeftMin: null, segments: [], ...overrides }) as Dashboard["progress"];

async function tiles(progress: Dashboard["progress"]) {
  const worked = ticket({ workingSince: minutesAgo(60), statusSince: minutesAgo(60) });
  const { container, stop } = await render(h(ProgressBar, { colors: colors as never, progress, tickets: [worked], now: NOW, liveness: "running", reporting: [] }));
  const drawn = [...container.querySelectorAll('[data-testid^="stat-tile-"]')].map((tile) => ({
    id: tile.getAttribute("data-testid"),
    text: tile.textContent,
    icon: tile.querySelector("svg")?.getAttribute("class") ?? "",
    hidden: tile.querySelector("svg")?.getAttribute("aria-hidden"),
  }));
  return { container, drawn, stop };
}

test("the header's stat tiles: Done, Worked and Left in that order, each with its icon, and the same words as before", async () => {
  const { container, drawn, stop } = await tiles(progressFor({ forecastLeftMin: 130 }));
  try {
    assert.deepEqual(drawn.map((tile) => tile.id), ["stat-tile-done", "stat-tile-worked", "stat-tile-left"]);
    assert.deepEqual(drawn.map((tile) => tile.text), ["Done ~40%", "Worked 1h", "Left ~2h 10m"], "the words and their order stay");
    assert.match(drawn[0].icon, /lucide-circle-check\b/, "Done is the circle check");
    assert.match(drawn[1].icon, /lucide-timer\b/, "Worked is the timer");
    assert.match(drawn[2].icon, /lucide-hourglass\b/, "Left is the hourglass");
    for (const tile of drawn) assert.equal(tile.hidden, "true", `${tile.id}: the icon is decorative`);
    assert.ok(container.querySelector("[aria-label='40% of the points done']"), "Done keeps its spoken sentence");
    const group = container.querySelector("[aria-label='worked 1h, about 2h 10m left']");
    assert.ok(group, "the Worked and Left group keeps its sentence");
    assert.equal(group.getAttribute("role"), "group");
    assert.deepEqual(tabStops(container), [], "the tiles add no tab stop");
  } finally {
    await stop();
  }
});

test("a finished run's tiles are Done and Took, with the timer", async () => {
  const { drawn, stop } = await tiles(progressFor({ percent: 100, donePoints: 10, tookMin: 142 }));
  try {
    assert.deepEqual(drawn.map((tile) => tile.id), ["stat-tile-done", "stat-tile-took"]);
    assert.deepEqual(drawn.map((tile) => tile.text), ["Done 100%", "Took 2h 22m"]);
    assert.match(drawn[1].icon, /lucide-timer\b/);
  } finally {
    await stop();
  }
});

test("the Done fold row: a check in a success circle, the count, Took, and the chevron, with no points chip (#255)", async () => {
  const done = [
    ticket({ id: "T01", points: 2, status: "done", workingSince: minutesAgo(90), statusSince: minutesAgo(80), history: [{ at: minutesAgo(90), status: "working" }, { at: minutesAgo(80), status: "done" }] }),
    ticket({ id: "T02", points: 3, status: "done", workingSince: minutesAgo(80), statusSince: minutesAgo(70), history: [{ at: minutesAgo(80), status: "working" }, { at: minutesAgo(70), status: "done" }] }),
    ticket({ id: "T03", points: 5, status: "skipped" }),
  ];
  const { container, stop } = await render(h(Fragment, null, h(FinishedRow, { colors: colors as never, tickets: done, onPress() {} })));
  try {
    const row = container.querySelector("[role='button']") as HTMLElement;
    assert.equal(row.getAttribute("aria-label"), "Show 2 done, 1 skipped, took 20m", "the row's name is unchanged");
    const check = row.querySelector('[data-testid="fold-check"]');
    assert.ok(check, "the success circle is drawn");
    assert.match(check.querySelector("svg")?.getAttribute("class") ?? "", /lucide-check\b/, "with a check in it");
    assert.equal(row.querySelector('[data-testid^="points-chip-"]'), null, "no points chip: the fold row draws no size");
    assert.doesNotMatch(row.textContent ?? "", /\b5\b/, "the done points are not drawn");
    assert.match(row.textContent ?? "", /2 done, 1 skipped.*Took 20m/, "the count, then Took");
    const chevron = row.querySelector("svg.lucide-chevron-right");
    assert.ok(chevron, "the chevron ends the row");
  } finally {
    await stop();
  }
});

test("a fold row of skipped tasks has its chevron and no check, the count, and no chip", async () => {
  const { container, stop } = await render(h(FinishedRow, { colors: colors as never, tickets: [ticket({ status: "skipped" }), ticket({ id: "T02", status: "skipped" })], onPress() {} }));
  try {
    const row = container.querySelector("[role='button']") as HTMLElement;
    assert.equal(container.querySelector('[data-testid^="points-chip-"]'), null);
    assert.equal(row.querySelector('[data-testid="fold-check"]'), null, "nothing was done, so no check");
    assert.ok(row.querySelector("svg.lucide-chevron-right"), "the chevron is drawn");
  } finally {
    await stop();
  }
});

// #255: the Done fold row keeps its chevron on a narrow panel, as the one way out of the folded list.
test("the Done fold row keeps its chevron on a narrow panel (#255)", async () => {
  const done = [ticket({ id: "T01", status: "done", workingSince: minutesAgo(90), statusSince: minutesAgo(80), history: [{ at: minutesAgo(90), status: "working" }, { at: minutesAgo(80), status: "done" }] })];
  const { container, stop } = await render(h(NarrowProvider, { value: true }, h(FinishedRow, { colors: colors as never, tickets: done, onPress() {} })));
  try {
    const row = container.querySelector("[role='button']") as HTMLElement;
    assert.ok(row.querySelector("svg.lucide-chevron-right"), "the chevron is drawn at 320px too");
  } finally {
    await stop();
  }
});

// A blocked reason with nothing after it may use the whole line; with an issue or chat after
// it, it gets 65% of the line, so a long reason reads past a few words at 320px (#255), and
// the issue or chat still fits (#184 review).
test("a blocked state alone on line 2 is not capped at half the line; with an issue after it, it still is", () => {
  const stateOf = (value: Ticket) => {
    const line2 = ticketLines({ colors: colors as never, ticket: value, now: NOW, presence: null, snapshot: null as never, place: null }).line2 as React.ReactElement<{ children: React.ReactElement<{ style: { maxWidth?: string } }>[] }>;
    return line2.props.children.find((child) => child.key === "state")!;
  };
  const blocked = ticket({ status: "blocked", note: "Needs the Apple ID password and the signing certificate" });
  assert.equal(stateOf(blocked).props.style.maxWidth, "100%", "alone, the reason may use the line");
  const withIssue = ticket({ ...blocked, source: { url: "https://github.com/Lilykos/fishbone-progress/issues/245" } });
  assert.equal(stateOf(withIssue).props.style.maxWidth, "65%", "with the issue after it, 65% of the line (#255)");
});
