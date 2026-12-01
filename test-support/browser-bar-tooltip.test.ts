// #237: hovering a progress bar segment shows its task, points, stage and start, in a real
// browser, on Orca's light and dark palettes, at 320, 360 and 430px, over the first, a middle
// and the last segment. The tooltip stays inside the panel, follows the segment, leaves on
// mouse-out, and the bar itself is still 8px tall. Set ORCA_BAR_TOOLTIP_SHOTS to a folder to
// save a screenshot of the open tooltip over the first and last segments.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";
import { formatClientTimeOfDay } from "../client/i18n.ts";

const fixture = fileURLToPath(new URL("./browser-bar-tooltip-fixture.tsx", import.meta.url));
const NOW = Date.parse("2026-11-26T12:00:00.000Z");
const clock = formatClientTimeOfDay("2026-11-26T10:00:00.000Z", NOW);
const THEMES = ["light", "dark"] as const;
const WIDTHS = [320, 360, 430];
// The segments the check hovers, with what their tooltip must say.
const TARGETS = {
  T01: { position: "first", title: "Task 01: Rebuild the export", meta: "1 point · Done", time: `Started ${clock} · Took 21m` },
  T04: { position: "middle", title: "Task 04: Notarize the app", meta: "5 points · Not started", time: null },
  T06: { position: "last", title: "Task 06: Ship it", meta: "1 point · Waiting for Task 04", time: null },
} as const;
type Target = keyof typeof TARGETS;

type Tip = {
  title: string | null;
  meta: string | null;
  time: string | null;
  rect: { left: number; right: number; top: number; bottom: number; height: number } | null;
  panel: { left: number; right: number };
  viewport: { width: number; height: number };
  bar: { height: number };
  segment: { left: number; right: number; top: number; bottom: number; label: string | null };
  titleHeight: number;
  tabStops: number;
  stops: string[];
};

// The open tooltip (if any), the bar and the target segment, as they are drawn now.
function read(page: BrowserPage, target: Target) {
  return page.evaluate<Tip>(`(() => {
    const tip = document.querySelector("[data-testid='bar-tooltip']");
    const text = (id) => {
      const node = tip ? tip.querySelector("[data-testid='" + id + "']") : null;
      return node ? node.textContent : null;
    };
    const box = (node) => {
      const r = node.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
    };
    const bar = document.querySelector("[data-testid^='progress-segment-']").parentElement;
    const segment = document.querySelector("[data-testid^='progress-segment-${target}-']");
    const title = tip ? tip.querySelector("[data-testid='bar-tooltip-title']") : null;
    const focusable = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [role='button']")].filter((node) => node.getAttribute("tabindex") !== "-1");
    return {
      title: text("bar-tooltip-title"),
      meta: text("bar-tooltip-meta"),
      time: text("bar-tooltip-time"),
      rect: tip ? box(tip) : null,
      panel: box(document.getElementById("root")),
      viewport: { width: innerWidth, height: innerHeight },
      bar: { height: box(bar).height },
      segment: { ...box(segment), label: segment.getAttribute("aria-label") },
      titleHeight: title ? title.getBoundingClientRect().height : 0,
      tabStops: focusable.length,
      stops: focusable.map((node) => node.outerHTML.slice(0, 160)),
    };
  })()`);
}

// The centre of a segment, where the pointer goes to hover it.
async function centre(page: BrowserPage, target: Target) {
  const seg = (await read(page, target)).segment;
  return { x: (seg.left + seg.right) / 2, y: (seg.top + seg.bottom) / 2 };
}

async function moveTo(page: BrowserPage, x: number, y: number) {
  await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
}

async function load(page: BrowserPage, origin: string, hash: string) {
  // The fragment is read when the fixture loads, so reload the page with it.
  await page.cdp.send("Page.navigate", { url: `${origin}/#${hash}` });
  await sleep(200);
  await page.cdp.send("Page.reload", { ignoreCache: true });
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[data-testid^='progress-segment-']"))`), Boolean, `the bar to mount (${hash})`, 10_000);
}

test("hovering a segment shows its task, points, stage and start, inside the panel, at 320, 360 and 430px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const shots = process.env.ORCA_BAR_TOOLTIP_SHOTS;
  const ran = await withBrowser({ fixture, title: "Progress bar tooltip checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    // spacer=0: no room above the bar, so the tooltip goes below it; spacer=240: room above.
    for (const [spacer, placement] of [
      [0, "below"],
      [240, "above"],
    ] as const) {
      await load(page, origin, `spacer=${spacer}`);
      for (const theme of THEMES) {
        await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
        for (const width of WIDTHS) {
          await page.setViewport(width, 700);
          await sleep(300);
          for (const target of Object.keys(TARGETS) as Target[]) {
            const tag = `${placement} ${theme} ${width}px ${target}`;
            const want = TARGETS[target];
            const before = await read(page, target);
            assert.equal(before.rect, null, `${tag}: no tooltip before the pointer comes`);

            const { x, y } = await centre(page, target);
            await moveTo(page, x, y);
            const shown = await page.waitFor(() => read(page, target), (found) => found.rect !== null, `${tag}: the tooltip to open`, 4_000);

            assert.equal(shown.title, want.title, `${tag}: line 1 is the task`);
            assert.equal(shown.meta, want.meta, `${tag}: line 2 is the points and the stage or state`);
            assert.equal(shown.time, want.time, `${tag}: line 3 is the start (and the time taken once done)`);
            assert.equal(shown.bar.height, 8, `${tag}: the bar stays 8px tall while hovered (${shown.bar.height})`);
            assert.ok(shown.segment.label?.startsWith(want.title), `${tag}: the segment's aria-label says its task (${shown.segment.label})`);

            const r = shown.rect!;
            assert.ok(r.left >= shown.panel.left - 0.5 && r.right <= shown.panel.right + 0.5, `${tag}: the tooltip stays inside the panel (${r.left}..${r.right} of ${shown.panel.left}..${shown.panel.right})`);
            assert.ok(r.left >= 0 && r.right <= shown.viewport.width, `${tag}: the tooltip stays inside the viewport`);
            assert.ok(r.top >= 0 && r.bottom <= shown.viewport.height, `${tag}: the tooltip stays inside the window (${r.top}..${r.bottom})`);
            if (placement === "above") assert.ok(r.bottom <= shown.segment.top, `${tag}: above the bar when there is room`);
            else assert.ok(r.top >= shown.segment.bottom, `${tag}: below the bar when there is no room above it`);
            assert.ok(shown.titleHeight <= 2 * 17 + 1, `${tag}: the title is at most two lines (${shown.titleHeight}px)`);

            if (shots && (target === "T01" || target === "T06") && (width === 320 || width === 430)) {
              await mkdir(shots, { recursive: true });
              const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
              await writeFile(join(shots, `${placement}-${theme}-${width}-${TARGETS[target].position}.png`), Buffer.from(data, "base64"));
            }

            // Moving off the bar closes it, and the pointer is not on any segment.
            await moveTo(page, 4, 690);
            await page.waitFor(() => read(page, target), (found) => found.rect === null, `${tag}: the tooltip to close on leave`, 4_000);
          }
        }
      }
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("moving across segments moves the tooltip with the segment, and the bar's tab order is unchanged", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar tooltip follow checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    await load(page, origin, "spacer=0");
    await page.setViewport(430, 700);
    await sleep(300);
    const first = await centre(page, "T01");
    await moveTo(page, first.x, first.y);
    const onFirst = await page.waitFor(() => read(page, "T01"), (found) => found.rect !== null, "the tooltip over the first segment", 4_000);
    const last = await centre(page, "T06");
    await moveTo(page, last.x, last.y);
    const onLast = await page.waitFor(() => read(page, "T06"), (found) => found.rect !== null && found.title === "Task 06: Ship it", "the tooltip to follow to the last segment", 4_000);
    assert.ok(onLast.rect!.left > onFirst.rect!.left, "the tooltip moved right with the pointer");
    assert.equal(onFirst.tabStops, onLast.tabStops, "hovering adds no tab stop");
    assert.equal(onLast.tabStops, 0, "the bar on its own has no tab stop: " + onLast.stops.join(" | "));
  });
  if (!ran) return t.skip("no Chrome installed");
});
