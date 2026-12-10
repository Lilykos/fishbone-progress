// Owner request: the panel's sections read in one order, top to bottom: the waiting
// questions, then Tasks, and nothing below the Tasks card. Activity, answered questions
// and deliverables live in each task's dialog, so the panel has no run-wide card for them.
// The footer's actions moved to the gear menu.
// jsdom has no layout, so this runs the whole panel in a real browser at a wide and a
// narrow width and checks the order the reader sees in the DOM.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-panel-order-fixture.tsx", import.meta.url));

// Where each section's label sits among the page's text leaves, in document order (null when absent).
const ORDER = ["Questions", "Tasks"];
// Labels of the run-wide card that is gone: none of them may be a section on the page.
const REMOVED = ["Activity", "Answered", "Deliverables"];

function orderOf(page: BrowserPage) {
  // A section's label is the text its own element holds (an icon may sit beside it),
  // and the index in document order is where it sits on the page.
  return page.evaluate<Array<{ label: string; at: number | null }>>(`(() => {
    const labels = ${JSON.stringify([...ORDER, ...REMOVED])};
    const all = [...document.querySelectorAll("*")];
    const ownText = (node) => [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent).join("").trim();
    return labels.map((label) => {
      const index = all.findIndex((node) => ownText(node) === label);
      return { label, at: index === -1 ? null : index };
    });
  })()`);
}

async function assertOrder(page: BrowserPage, width: number) {
  await page.setViewport(width, 1400);
  await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === width, `the ${width}px viewport to apply`, { timeout: 8_000 });
  const found = await orderOf(page);
  const shown = found.filter((entry) => ORDER.includes(entry.label));
  for (const entry of shown) assert.notEqual(entry.at, null, `${entry.label} is on the page at ${width}px`);
  for (const entry of found.filter((item) => REMOVED.includes(item.label))) {
    assert.equal(entry.at, null, `${entry.label} is not a panel section at ${width}px`);
  }
  const positions = shown.map((entry) => entry.at as number);
  const ascending = positions.every((value, index) => index === 0 || value > positions[index - 1]!);
  assert.ok(ascending, `sections read in order at ${width}px: ${shown.map((entry) => `${entry.label}@${entry.at}`).join(", ")}`);
}

test("the panel's sections read in one order, and nothing follows the Tasks card, at wide and narrow widths", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress section order checks", signal: t.signal }, async (page) => {
    await page.waitFor(
      () => orderOf(page),
      (found) => found.filter((entry) => ORDER.includes(entry.label)).every((entry) => entry.at !== null),
      "the panel's sections to mount",
      { timeout: 10_000 },
    );
    await assertOrder(page, 1000);
    await assertOrder(page, 360);
  });
  if (!ran) return t.skip("no Chrome installed");
});
