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
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";
import { formatClientTimeOfDay } from "../client/i18n.ts";
import { atMin, BASE_MS } from "./clock.ts";

const fixture = fileURLToPath(new URL("./browser-bar-tooltip-fixture.tsx", import.meta.url));
const NOW = BASE_MS;
const clock = formatClientTimeOfDay(atMin(-120), NOW);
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
function read(page: BrowserPage, target: string) {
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
async function centre(page: BrowserPage, target: string) {
  const seg = (await read(page, target)).segment;
  return { x: (seg.left + seg.right) / 2, y: (seg.top + seg.bottom) / 2 };
}

async function moveTo(page: BrowserPage, x: number, y: number) {
  await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
}

// Two painted frames: a hover either opens its tooltip in the render the
// pointer move schedules or it never will, so absence after two frames is the
// observable end-state a negative check can wait for (no product timer runs
// here; the hover's state update is synchronous).
const paintedFrames = (page: BrowserPage) =>
  page.evaluate<boolean>(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);

// Resizing, then waiting until the page really is that wide, instead of
// reading segment centres the old size still reports.
async function viewport(page: BrowserPage, width: number) {
  await page.setViewport(width, 700);
  await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === width, `the ${width}px viewport to apply`, { timeout: 8_000 });
}

async function load(page: BrowserPage, origin: string, hash: string) {
  // The fragment is read when the fixture loads, so reload the page with it.
  await page.cdp.send("Page.navigate", { url: `${origin}/#${hash}` });
  await page.waitFor(() => page.evaluate<string>("location.hash"), (applied) => applied === `#${hash}`, `the ${hash} fragment to apply`, { timeout: 8_000 });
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
          await viewport(page, width);
          for (const target of Object.keys(TARGETS) as Target[]) {
            const tag = `${placement} ${theme} ${width}px ${target}`;
            const want = TARGETS[target];
            const before = await read(page, target);
            assert.equal(before.rect, null, `${tag}: no tooltip before the pointer comes`);

            const { x, y } = await centre(page, target);
            await moveTo(page, x, y);
            const shown = await page.waitFor(() => read(page, target), (found) => found.rect !== null, `${tag}: the tooltip to open`, { timeout: 8_000 });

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
            await page.waitFor(() => read(page, target), (found) => found.rect === null, `${tag}: the tooltip to close on leave`, { timeout: 8_000 });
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
    await viewport(page, 430);
    const first = await centre(page, "T01");
    await moveTo(page, first.x, first.y);
    const onFirst = await page.waitFor(() => read(page, "T01"), (found) => found.rect !== null, "the tooltip over the first segment", { timeout: 8_000 });
    const last = await centre(page, "T06");
    await moveTo(page, last.x, last.y);
    const onLast = await page.waitFor(() => read(page, "T06"), (found) => found.rect !== null && found.title === "Task 06: Ship it", "the tooltip to follow to the last segment", { timeout: 8_000 });
    assert.ok(onLast.rect!.left > onFirst.rect!.left, "the tooltip moved right with the pointer");
    assert.equal(onFirst.tabStops, onLast.tabStops, "hovering adds no tab stop");
    assert.equal(onLast.tabStops, 0, "the bar on its own has no tab stop: " + onLast.stops.join(" | "));
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The hover target is 16px tall: 4px above and below the visible 8px bar (#237). A pointer 3px
// above or below the bar's centre line is inside it; 6px beyond the visible edge is outside.
// Checked on a normal segment and on the 1-point segment of a 20-point bar, where it is narrow.
test("the 16px hover target: 3px either side of the bar's centre line opens the tooltip, 6px beyond its edge does not", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar hit area checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    await load(page, origin, "spacer=240&total=20");
    await viewport(page, 320);
    for (const target of ["T02", "T06"]) {
      const seg = (await read(page, target)).segment;
      const midX = (seg.left + seg.right) / 2;
      const midY = (seg.top + seg.bottom) / 2;
      const narrow = seg.right - seg.left;
      const tag = `${target} (${narrow.toFixed(1)}px wide)`;
      const probe = async (dy: number, expectOpen: boolean, where: string) => {
        await moveTo(page, 4, 690);
        await page.waitFor(() => read(page, target), (found) => found.rect === null, `${tag}: closed before ${where}`, { timeout: 8_000 });
        await moveTo(page, midX, midY + dy);
        if (expectOpen) {
          await page.waitFor(() => read(page, target), (found) => found.rect !== null, `${tag}: the tooltip to open ${where}`, { timeout: 8_000 });
        } else {
          await paintedFrames(page);
          const found = await read(page, target);
          assert.equal(found.rect, null, `${tag}: no tooltip ${where} (the target is only 16px tall)`);
        }
      };
      if (target === "T06") assert.ok(narrow < 16, `${tag}: the 1-point segment is narrow`);
      await probe(-3, true, "3px above the centre line, on the visible bar");
      await probe(3, true, "3px below the centre line, on the visible bar");
      // 6px from the centre line is 2px beyond the visible 8px bar and inside the 16px target: this is what
      // tells a 16px target from an 8px one.
      await probe(-6, true, "6px above the centre line, 2px beyond the visible bar, inside the 16px target");
      await probe(6, true, "6px below the centre line, 2px beyond the visible bar, inside the 16px target");
      await probe(-10, false, "6px above the visible bar");
      await probe(10, false, "6px below the visible bar");
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the tooltip does not take the pointer: it is pointer-events none, and the neighbour under its column still opens", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar pointer checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    // spacer=240: room above the bar, so the tooltip sits over the bar, in the neighbour's column.
    await load(page, origin, "spacer=240");
    await viewport(page, 430);
    const first = await centre(page, "T01");
    await moveTo(page, first.x, first.y);
    const open = await page.waitFor(() => read(page, "T01"), (found) => found.rect !== null, "the tooltip over the first segment", { timeout: 8_000 });
    const style = await page.evaluate<string>(`getComputedStyle(document.querySelector("[data-testid='bar-tooltip']")).pointerEvents`);
    assert.equal(style, "none", "the tooltip is pointer-events none");

    // The neighbour's centre is in the tooltip's columns (above the bar); a point inside the
    // tooltip is hit by whatever is beneath it, not by the tooltip.
    const second = await centre(page, "T02");
    const rect = open.rect!;
    assert.ok(second.x > rect.left && second.x < rect.right, "the tooltip is over the neighbour's column, so the check means something");
    const through = await page.evaluate<boolean>(`(() => {
      const tip = document.querySelector("[data-testid='bar-tooltip']");
      const r = tip.getBoundingClientRect();
      const hit = document.elementFromPoint(${second.x}, (r.top + r.bottom) / 2);
      return Boolean(hit) && !tip.contains(hit);
    })()`);
    assert.equal(through, true, "a point inside the tooltip is hit by what is beneath it");

    await moveTo(page, second.x, second.y);
    const neighbour = await page.waitFor(() => read(page, "T02"), (found) => found.title === "Task 02: Build the parser", "the neighbour's tooltip to open under the other one", { timeout: 8_000 });
    assert.equal(neighbour.meta, "3 points · Build", "the neighbour shows its own stage");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// #239: the card is opaque. With a see-through card colour, the header's text behind an open
// tooltip must not show through it: the card's own background is opaque (the panel's surface0)
// and the card colour is a gradient layer over it, like the bar's fills. Set
// ORCA_BAR_TOOLTIP_SHOTS to a folder to save the open tooltip over the DONE text.
test("the card is opaque: a see-through card colour lets no text through the open tooltip", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const shots = process.env.ORCA_BAR_TOOLTIP_SHOTS;
  const ran = await withBrowser({ fixture, title: "Progress bar tooltip opacity checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    await load(page, origin, "spacer=240&card=translucent");
    await viewport(page, 430);
    for (const theme of THEMES) {
      await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
      await page.waitFor(() => page.evaluate<string>("document.documentElement.dataset.theme ?? ''"), (applied) => applied === (theme === "dark" ? "dark" : ""), `${theme} theme to apply`, { timeout: 8_000 });
      const tag = `${theme} 430px T01`;
      const { x, y } = await centre(page, "T01");
      await moveTo(page, x, y);
      await page.waitFor(() => read(page, "T01"), (found) => found.rect !== null, `${tag}: the tooltip to open`, { timeout: 8_000 });
      const paint = await page.evaluate<{ background: string; image: string }>(`(() => {
        const tip = document.querySelector("[data-testid='bar-tooltip']");
        const style = getComputedStyle(tip);
        return { background: style.backgroundColor, image: style.backgroundImage };
      })()`);
      const alpha = (rgba: string) => {
        const m = rgba.match(/^rgba?\(([^)]*)\)$/);
        if (!m) return null;
        const parts = m[1]!.split(/[\s,\/]+/).filter(Boolean);
        return parts.length === 4 ? Number(parts[3]) : 1;
      };
      if (shots) {
        await mkdir(shots, { recursive: true });
        const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
        await writeFile(join(shots, `translucent-${theme}-430-T01.png`), Buffer.from(data, "base64"));
      }
      assert.equal(alpha(paint.background), 1, `${tag}: the card's background is opaque (${paint.background})`);
      const card = theme === "dark" ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.04)";
      assert.ok(paint.image.includes(card), `${tag}: the card colour is the gradient layer over the opaque background (${paint.image})`);
      await moveTo(page, 4, 690);
      await page.waitFor(() => read(page, "T01"), (found) => found.rect === null, `${tag}: the tooltip to close`, { timeout: 8_000 });
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});
