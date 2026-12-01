// The bar's tooltip state reported to the panel (#243): `onTooltipOpen` follows what is shown.
// A segment whose task a refresh drops takes its tooltip with it, and the panel must not keep
// the bar raised until the next hover (no pointer-leave ever fires for a segment that is gone).
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import { ProgressBar } from "./progress-bar-view.tsx";

const colors = {
  foreground: "#111111",
  foregroundMuted: "#666666",
  border: "#dddddd",
  surface0: "#ffffff",
  surface1: "#f5f5f5",
  surface2: "#eeeeee",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};
// jsdom has no layout, so the bar's segments would never report their size and the tooltip (which
// needs its segment's span) would never draw. A ResizeObserver that reports each node once, on observe,
// gives every segment a layout, as a browser does.
class ReportOnObserve {
  callback: (entries: Array<{ target: Element }>) => void;
  constructor(callback: (entries: Array<{ target: Element }>) => void) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.callback([{ target }]);
  }
  unobserve() {}
  disconnect() {}
}
(window as unknown as { ResizeObserver: unknown }).ResizeObserver = ReportOnObserve;

const NOW = Date.parse("2026-11-26T12:00:00.000Z");
const ticket = (id: string, points: number): Ticket =>
  ({ id, title: `${id}: Task ${id}`, points, status: "working", statusSince: "2026-11-26T10:00:00.000Z", workingSince: "2026-11-26T10:00:00.000Z", history: [] }) as unknown as Ticket;
const tickets = [ticket("T01", 2), ticket("T02", 2), ticket("T03", 3)];
const progress = (ids: string[]): Dashboard["progress"] =>
  ({
    percent: 0,
    donePoints: 0,
    totalPoints: 7,
    forecastLeftMin: null,
    segments: ids.map((id) => ({ id, points: tickets.find((t) => t.id === id)!.points, status: "working" })),
  }) as unknown as Dashboard["progress"];

function bar(ids: string[], keep: Ticket[], onTooltipOpen: (open: boolean) => void) {
  return h(ProgressBar, {
    colors,
    progress: progress(ids),
    tickets: keep,
    now: NOW,
    liveness: "running",
    reporting: [],
    onTooltipOpen,
  });
}

test("a segment dropped while its tooltip is open reports the tooltip closed", async () => {
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const reports: boolean[] = [];
  const onTooltipOpen = (open: boolean) => reports.push(open);
  try {
    await act(async () => void root.render(bar(["T01", "T02", "T03"], tickets, onTooltipOpen)));
    // The hover target of T02: the second of the transparent targets, one per segment.
    const targets = [...container.querySelectorAll<HTMLElement>('[aria-hidden] [tabindex="-1"]')];
    assert.equal(targets.length, 3, "one hover target per segment");
    // RN-web listens for pointerenter (mouseenter where pointer events are missing); jsdom has no pointer events, so it is mouseenter.
    await act(async () => void targets[1].dispatchEvent(new window.MouseEvent("mouseenter", { bubbles: false })));
    assert.equal(reports.at(-1), true, "hovering a segment reports the tooltip open");

    // The refresh drops T02; the bar stays mounted, and the pointer's segment is gone.
    const kept = tickets.filter((t) => t.id !== "T02");
    await act(async () => void root.render(bar(["T01", "T03"], kept, onTooltipOpen)));
    assert.equal(container.querySelector('[data-testid="bar-tooltip"]'), null, "the dropped task's tooltip is not drawn");
    assert.equal(reports.at(-1), false, "the section is told the tooltip closed as soon as it is gone");
  } finally {
    await act(async () => root.unmount());
  }
});
