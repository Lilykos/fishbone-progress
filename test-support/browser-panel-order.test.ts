// Owner request: the panel's sections always read in one order, top to bottom:
// questions, Tickets, Activity / Answered / Deliverables, then the More options footer.
// jsdom has no layout, so this runs the whole panel in a real browser at a wide and a
// narrow width and checks the order the reader sees in the DOM.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-panel-order-fixture.tsx", import.meta.url));

// Where each section's label sits among the page's text leaves, in document order (null when absent).
const ORDER = ["Questions", "Tickets", "Activity", "Answered", "Deliverables", "More options"];

function orderOf(page: BrowserPage) {
  // A section's label is the text its own element holds (an icon may sit beside it),
  // and the index in document order is where it sits on the page.
  return page.evaluate<Array<{ label: string; at: number | null }>>(`(() => {
    const labels = ${JSON.stringify(ORDER)};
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
  await sleep(600);
  const found = await orderOf(page);
  for (const entry of found) assert.notEqual(entry.at, null, `${entry.label} is on the page at ${width}px`);
  const positions = found.map((entry) => entry.at as number);
  const ascending = positions.every((value, index) => index === 0 || value > positions[index - 1]);
  assert.ok(ascending, `sections read in order at ${width}px: ${found.map((entry) => `${entry.label}@${entry.at}`).join(", ")}`);
}

test("the panel's sections always read in one order, at wide and narrow widths", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress section order checks", signal: t.signal }, async (page) => {
    await sleep(800);
    await assertOrder(page, 1000);
    await assertOrder(page, 360);
  });
  if (!ran) return t.skip("no Chrome installed");
});
