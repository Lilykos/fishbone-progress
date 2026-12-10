// The working badge moves in a real browser (owner report: in Orca the badge on a
// working ticket row stayed on its first frame). The whole panel is mounted with one
// working ticket owned by a live agent; for each style the badge is sampled over a
// little more than one cycle, and its drawing must change from sample to sample.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";
import { WORKING_INDICATORS } from "../shared/settings.ts";

const fixture = fileURLToPath(new URL("./browser-working-badge-fixture.tsx", import.meta.url));

// Every style the setting offers, from the one list the manifest is checked against.
const STYLES = WORKING_INDICATORS;

// The badge as the page draws it right now: its outer HTML carries the glyph text
// for the text styles and the animated transform and opacity for the others.
function badgeNow(page: BrowserPage) {
  return page.evaluate<string | null>(`(() => {
    const badge = document.querySelector('[data-testid^="working-indicator-"]');
    return badge ? badge.outerHTML : null;
  })()`);
}

// Collects distinct drawings until `ms` passes: each step waits for the
// badge's drawing to change (its animation cycle: the shared useCycle rounds
// for the turning/breathing styles, the glyph timer for the text ones), so
// the sampler follows the product's own cadence instead of polling blind.
async function drawingsOver(page: BrowserPage, ms: number) {
  const seen = new Set<string>();
  const deadline = Date.now() + ms;
  let last: string | null = null;
  while (seen.size < 3 && Date.now() < deadline) {
    try {
      const drawn = await page.waitFor(() => badgeNow(page), (value) => value !== null && value !== last, "the badge to draw something new", {
        timeout: deadline - Date.now(),
        step: 80,
      });
      last = drawn;
      seen.add(drawn as string);
    } catch {
      break;
    }
  }
  return seen;
}

test("the working badge changes its drawing over time, in every style", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress working badge checks", signal: t.signal }, async (page) => {
    await page.emulateReducedMotion(false);
    for (const style of STYLES) {
      await page.evaluate(`sessionStorage.setItem("working-style", ${JSON.stringify(style)}); true`);
      await page.reload();
      await page.waitFor(() => badgeNow(page), (drawn) => drawn !== null, `the ${style} badge to draw`, 8_000);
      const drawings = await drawingsOver(page, 1_500);
      assert.ok(drawings.size >= 3, `the ${style} badge moves: ${drawings.size} distinct drawing(s) in 1.5s`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The owner saw a badge spin once when the panel opened and then stop. One cycle
// passes the check above, so this one waits past the first rounds and samples again.
test("the working badge is still moving after its first cycles", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress working badge keeps moving", signal: t.signal }, async (page) => {
    await page.emulateReducedMotion(false);
    // The rounds share one restart in useCycle, so a turning style, a breathing one
    // and a glyph one (its own timer) cover every way a badge moves.
    for (const style of ["spinner", "pulse", "braille"] as const) {
      await page.evaluate(`sessionStorage.setItem("working-style", ${JSON.stringify(style)}); true`);
      await page.reload();
      await page.waitFor(() => badgeNow(page), (drawn) => drawn !== null, `the ${style} badge to draw`, 8_000);
      // Past the first cycles the two product timers are the shared useCycle
      // restart and the glyph styles' own interval: wait until 4s have passed
      // with the badge alive and drawing, then sample its movement again.
      const drewAt = Date.now();
      await page.waitFor(() => badgeNow(page), (drawn) => drawn !== null && Date.now() - drewAt >= 4_000, `the ${style} badge to still be drawing after 4s`, {
        timeout: 12_000,
        step: 100,
      });
      const drawings = await drawingsOver(page, 1_500);
      assert.ok(drawings.size >= 3, `the ${style} badge still moves after 4s: ${drawings.size} distinct drawing(s) in 1.5s`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The badge reads at a glance: about 13px, on the mark's bottom-right corner, and no
// ancestor clips it.
test("the working badge is about 13px and sits at the mark's bottom-right, unclipped", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress working badge checks", signal: t.signal }, async (page) => {
    await page.emulateReducedMotion(false);
    await page.waitFor(() => badgeNow(page), (drawn) => drawn !== null, "the badge to draw", 8_000);
    const box = await page.evaluate<{ width: number; height: number; right: number; bottom: number; markRight: number; markBottom: number; clipped: boolean }>(`(() => {
      const badge = document.querySelector('[data-testid^="working-indicator-"]');
      const mark = badge.parentElement.getBoundingClientRect();
      const r = badge.getBoundingClientRect();
      let clipped = false;
      for (let node = badge.parentElement; node && node !== document.body; node = node.parentElement) {
        const s = getComputedStyle(node);
        const hides = s.overflow !== "visible" || s.overflowX !== "visible" || s.overflowY !== "visible";
        const box = node.getBoundingClientRect();
        if (hides && (r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5)) clipped = true;
      }
      return { width: badge.offsetWidth, height: badge.offsetHeight, right: r.right, bottom: r.bottom, markRight: mark.right, markBottom: mark.bottom, clipped };
    })()`);
    assert.ok(box.width >= 12.5 && box.width <= 14.5, `the badge is about 13px (was ${box.width.toFixed(1)}px)`);
    assert.ok(box.height >= 12.5 && box.height <= 14.5, `and as tall (was ${box.height.toFixed(1)}px)`);
    assert.ok(Math.abs(box.right - box.markRight) <= 8 && Math.abs(box.bottom - box.markBottom) <= 8, "it sits at the mark's bottom-right corner");
    assert.equal(box.clipped, false, "no ancestor clips it");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the working badge keeps moving while the panel re-renders under it",{ timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress working badge checks", signal: t.signal }, async (page) => {
    await page.emulateReducedMotion(false);
    // Orca repaints the panel far more often than a poll; here a body attribute changes
    // every 40ms, which re-renders every mark that watches the theme.
    const storm = "window.__storm = setInterval(() => document.body.setAttribute('data-tick', String(Date.now())), 40); true";
    for (const style of STYLES) {
      await page.evaluate(`sessionStorage.setItem("working-style", ${JSON.stringify(style)}); true`);
      await page.reload();
      await page.evaluate(storm);
      await page.waitFor(() => badgeNow(page), (drawn) => drawn !== null, `the ${style} badge to draw`, 8_000);
      const drawings = await drawingsOver(page, 1_500);
      assert.ok(drawings.size >= 3, `the ${style} badge moves under a re-render storm: ${drawings.size} distinct drawing(s) in 1.5s`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});
