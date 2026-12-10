// The header's progress bar, in a real browser (owner's design): each segment shows its
// own ticket's state, a working segment has a light that moves along it, and a quiet or
// blocked one has its stripes drawn. Reduced motion takes the light away.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-progress-bar-fixture.tsx", import.meta.url));

type Segment = { testId: string; background: string; image: string; sweep: { left: number; width: number } | null };

// Each segment by its test id, with its computed paint and the light on it, if any.
function segments(page: BrowserPage) {
  return page.evaluate<Segment[]>(`(() => {
    return [...document.querySelectorAll("[data-testid^='progress-segment-']")].map((segment) => {
      const style = getComputedStyle(segment);
      const sweep = segment.querySelector("[data-testid='progress-sweep']");
      const box = sweep ? sweep.getBoundingClientRect() : null;
      return {
        testId: segment.getAttribute("data-testid"),
        background: style.backgroundColor,
        image: style.backgroundImage,
        sweep: box ? { left: box.left, width: box.width } : null,
      };
    });
  })()`);
}

const byState = (drawn: Segment[], state: string) => drawn.find((segment) => segment.testId === `progress-segment-${state}`);

test("each segment shows its ticket's state, and the working and quiet ones are drawn as specified", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar checks", signal: t.signal }, async (page) => {
    const drawn = await page.waitFor(() => segments(page), (found) => found.length === 6, "the six segments to draw", 8_000);
    const ids = drawn.map((segment) => segment.testId).sort();
    assert.deepEqual(
      ids,
      [
        "progress-segment-T01-done",
        "progress-segment-T02-working",
        "progress-segment-T03-quiet",
        "progress-segment-T04-blocked",
        "progress-segment-T05-not-started",
        "progress-segment-T06-waiting",
      ],
      "each segment carries its ticket and its state",
    );

    // Working: a muted accent fill, no stripes, and the light on it.
    const working = byState(drawn, "T02-working");
    assert.ok(working, "the working segment draws");
    assert.match(working.image, /linear-gradient/, "a muted fill while working");
    assert.doesNotMatch(working.image, /repeating-linear-gradient/, "and no stripes");
    assert.ok(working.sweep, "a light sweeps along a working segment");

    // Quiet and blocked: the same muted fill, with repeating stripes over it, and no light.
    for (const state of ["T03-quiet", "T04-blocked"]) {
      const stripes = byState(drawn, state);
      assert.ok(stripes, `${state} draws`);
      assert.match(stripes.image, /repeating-linear-gradient/, `${state} has its stripes`);
      assert.ok(stripes.image.endsWith(working.image), `${state} keeps the muted fill under its stripes`);
      assert.equal(stripes.sweep, null, `${state} has no light`);
    }

    // Done is the full accent; waiting and not started are the empty track, with no light.
    const done = byState(drawn, "T01-done")!;
    assert.equal(done.background, "rgb(37, 99, 235)", "done is the full accent");
    for (const state of ["T05-not-started", "T06-waiting"]) {
      const track = byState(drawn, state)!;
      assert.equal(track.background, byState(drawn, "T05-not-started")!.background, "the empty track");
      assert.equal(track.sweep, null);
    }

    // The light moves: wait until its sweep is somewhere else, instead of
    // sampling again after a guessed interval.
    const first = working.sweep!.left;
    const moved = await page.waitFor(
      () => segments(page),
      (found) => {
        const sweep = found.find((segment) => segment.testId === "progress-segment-T02-working")?.sweep;
        return sweep !== null && sweep !== undefined && Math.abs(sweep.left - first) > 0.5;
      },
      "the light to move along the segment",
      { timeout: 8_000 },
    );
    const second = moved.find((segment) => segment.testId === "progress-segment-T02-working")!.sweep!.left;
    assert.notEqual(second, first, `the light moved along the segment (${first.toFixed(1)}px, then ${second.toFixed(1)}px)`);
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the light stops under reduced motion and the muted fill stays", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar reduced-motion checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => segments(page), (found) => found.some((segment) => segment.sweep !== null), "the light to draw", 8_000);
    await page.emulateReducedMotion(true);
    const still = await page.waitFor(
      () => segments(page),
      (found) => found.every((segment) => segment.sweep === null),
      "the light to leave the page under reduced motion",
      8_000,
    );
    const working = still.find((segment) => segment.testId === "progress-segment-T02-working");
    assert.ok(working, "the working segment is still drawn");
    assert.match(working.image, /linear-gradient/, "as a muted fill");
  });
  if (!ran) return t.skip("no Chrome installed");
});
