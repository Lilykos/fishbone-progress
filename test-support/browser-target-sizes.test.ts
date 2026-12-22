// #303: the listed small controls (the error Retry, Open workspace, the empty
// state's disclosure, the review buttons and the answer chips) measure at least
// 44px in both directions in a real browser, so the 44px target does not rest on
// hitSlop alone. The chips whose tint fills their box carry that 44px as
// transparent padding around the unchanged visual chip, so their inner tinted
// box (a button's first child) stays under 44px. The conflict replace chip is
// reached by pressing Record answer, which the fixture's worker refuses.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-target-sizes-fixture.tsx", import.meta.url));

type Measured = { text: string; label: string | null; width: number; height: number; childHeight: number | null };

// Every button's words and box, by its own role, plus its first child's height:
// for a PressScale chip that child is the tinted visual box inside the pressable.
function measure(page: BrowserPage) {
  return page.evaluate<Measured[]>(`(() => [...document.querySelectorAll('[role="button"]')].map((node) => {
    const box = node.getBoundingClientRect();
    const child = node.firstElementChild?.getBoundingClientRect();
    return { text: node.textContent.trim(), label: node.getAttribute("aria-label"), width: box.width, height: box.height, childHeight: child ? child.height : null };
  }))()`);
}

// Buttons matched by the words on them (the list the issue names).
const EXPECTED = [
  "Try again",
  "Open workspace",
  "Commands and paths",
  "Dialog action",
  "Fit to width",
  "Copy a starter prompt for an agent",
  "Mark reviewed",
  "Request changes",
  "Change",
  "Copy answer",
  "Change answer",
  "Type it into the terminal",
  "Record answer",
  "Cancel",
] as const;

// The tinted chips restructured to transparent outer padding: their visual box
// (the first child) keeps its pre-#303 height, well under the 44px target.
const INNER_UNCHANGED = new Set(["Mark reviewed", "Request changes", "Change", "Copy answer", "Change answer", "Type it into the terminal", "Record answer", "Cancel", "Record A instead"]);

function assertAtLeast44(buttons: Measured[], text: string) {
  const found = buttons.filter((button) => button.text === text);
  assert.ok(found.length > 0, `${text}: drawn`);
  for (const button of found) {
    assert.ok(button.height >= 43.5, `${text}: at least 44px tall (${button.height.toFixed(1)}px)`);
    assert.ok(button.width >= 43.5, `${text}: at least 44px wide (${button.width.toFixed(1)}px)`);
    if (INNER_UNCHANGED.has(text)) {
      assert.ok(button.childHeight !== null && button.childHeight > 0 && button.childHeight < 44, `${text}: tinted box unchanged, under 44px (${button.childHeight?.toFixed(1)}px)`);
    }
  }
  return found.length;
}

test("the listed controls measure at least 44px, without relying on hitSlop", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress target sizes checks", signal: t.signal }, async (page) => {
    await page.setViewport(480, 1600);
    await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === 480, "the 480px viewport to apply", { timeout: 8_000 });
    await page.waitFor(
      () => measure(page),
      (drawn) => EXPECTED.every((text) => drawn.some((button) => button.text === text)) && drawn.some((button) => button.label === "Exit full screen"),
      "every listed control to draw",
      15_000,
    );
    const buttons = await measure(page);
    for (const text of EXPECTED) assertAtLeast44(buttons, text);
    const close = buttons.find((button) => button.label === "Exit full screen");
    assert.ok(close && close.width >= 43.5 && close.height >= 43.5, "fullscreen close button is at least 44px in both directions");

    // The conflict replace chip only appears after a refused record.
    await page.evaluate(`[...document.querySelectorAll('[role="button"]')].find((node) => node.textContent.trim() === "Record answer")?.click(); true`);
    await page.waitFor(
      () => measure(page),
      (drawn) => drawn.some((button) => button.text === "Record A instead"),
      "the conflict replace chip to draw",
      10_000,
    );
    assertAtLeast44(await measure(page), "Record A instead");
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the target-size checks were skipped.");
});
