// #218: the folded Done row's Took figure on a narrow panel, in a real browser, on
// Orca's light palette and its dark one, at 320, 360 and 430px. The count and the
// Took figure are both drawn in full and do not overlap, nothing overflows the page,
// and the points chip follows the figure (#245): the chevron after it stays at the row's right
// edge on a wide panel, and a narrow one drops the chevron as the task rows do. The figure is one line at its natural
// width, and with a long count the count truncates while the figure keeps its width.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";
import { NARROW_MAX } from "../client/narrow.tsx";

const fixture = fileURLToPath(new URL("./browser-done-row-fixture.tsx", import.meta.url));
const THEMES = ["light", "dark"] as const;
const WIDTHS = [320, 360, 430];
// The fixture's hash picks its case: none is the short count, #case=long a count too long for 320px.
const CASES = [
  { name: "short", hash: "", count: "3 done, 1 skipped" },
  { name: "long", hash: "#case=long", count: "12345 done, 99999 skipped" },
] as const;
// One line of the row's 12px text at 18px line height.
const LINE = 18;

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
type Measure = {
  scrollWidth: number;
  clientWidth: number;
  row: Box | null;
  label: (Box & { text: string; scrollWidth: number; clientWidth: number; color: string }) | null;
  took: (Box & { text: string; scrollWidth: number; clientWidth: number; color: string; valueColor: string; natural: number }) | null;
  chevron: Box | null;
  chip: Box | null;
  expected: { muted: string; foreground: string };
};

// The deepest element whose own text starts with `prefix`: the count, and the figure's label.
const deepestStarting = (prefix: string) =>
  `[...document.querySelectorAll("*")].filter((node) => node.textContent.trim().startsWith(${JSON.stringify(prefix)}) && ![...node.children].some((child) => child.textContent.trim().startsWith(${JSON.stringify(prefix)})))`;

function measure(page: BrowserPage) {
  return page.evaluate<Measure>(`(() => {
    const rect = (node) => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
    };
    const probe = (variable) => {
      const node = document.createElement("div");
      node.style.color = "var(" + variable + ")";
      document.body.append(node);
      const color = getComputedStyle(node).color;
      node.remove();
      return color;
    };
    // The figure's width with no wrapping: a copy laid out on its own, as wide as its text.
    const naturalWidth = (node) => {
      const copy = node.cloneNode(true);
      copy.style.position = "absolute";
      copy.style.visibility = "hidden";
      copy.style.whiteSpace = "nowrap";
      copy.style.width = "auto";
      copy.style.flexShrink = "0";
      copy.style.left = "0px";
      document.body.append(copy);
      const width = copy.getBoundingClientRect().width;
      copy.remove();
      return width;
    };
    const row = document.querySelector('[role="button"]');
    const countNode = row ? [...row.querySelectorAll("*")].filter((node) => /^\\d+ done/.test(node.textContent.trim()) && ![...node.children].some((child) => /^\\d+ done/.test(child.textContent.trim())))[0] : null;
    // The "Took" label is a small uppercase span inside the figure; the figure is its parent.
    const tookLabel = ${deepestStarting("Took")}[0] || null;
    const figure = tookLabel ? tookLabel.parentElement : null;
    // #245: the row also draws a check in a circle, so the chevron is found by its own icon.
    const chevron = row ? row.querySelector("svg.lucide-chevron-right") : null;
    const chip = row ? row.querySelector('[data-testid="points-chip-done"]') : null;
    const value = figure ? [...figure.children].find((child) => child !== tookLabel) : null;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      row: row ? rect(row) : null,
      label: countNode ? { ...rect(countNode), text: countNode.textContent.trim(), scrollWidth: countNode.scrollWidth, clientWidth: countNode.clientWidth, color: getComputedStyle(countNode).color } : null,
      took: figure ? { ...rect(figure), text: figure.textContent.trim(), scrollWidth: figure.scrollWidth, clientWidth: figure.clientWidth, color: getComputedStyle(figure).color, valueColor: value ? getComputedStyle(value).color : "", natural: naturalWidth(figure) } : null,
      chevron: chevron ? rect(chevron) : null,
      chip: chip ? rect(chip) : null,
      expected: { muted: probe("--orca-muted-foreground"), foreground: probe("--orca-foreground") },
    };
  })()`);
}

async function viewport(page: BrowserPage, width: number) {
  await page.setViewport(width, 900);
  await sleep(300);
}

test("the folded Done row shows its count and Took figure in full at 320, 360 and 430px, light and dark", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress done row checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    for (const testCase of CASES) {
      // The fragment is read when the fixture loads, so reload the page with it.
      await page.cdp.send("Page.navigate", { url: `${origin}/${testCase.hash}` });
      await sleep(200);
      await page.cdp.send("Page.reload", { ignoreCache: true });
      await page.waitFor(() => measure(page), (drawn) => drawn.row !== null && drawn.label !== null && drawn.took !== null, `the ${testCase.name} Done row to draw`, 15_000);

      for (const theme of THEMES) {
        await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
        for (const width of WIDTHS) {
          const tag = `${testCase.name} ${theme} ${width}px`;
          await viewport(page, width);
          const m = await page.waitFor(() => measure(page), (drawn) => drawn.row !== null && drawn.label !== null && drawn.took !== null && drawn.chip !== null && (width <= NARROW_MAX) === (drawn.chevron === null), `${tag} Done row to draw`, 10_000);

          assert.ok(m.scrollWidth <= m.clientWidth, `${tag}: nothing overflows the page (${m.scrollWidth} > ${m.clientWidth})`);
          const { row, label, took, chevron } = m as Measure & { row: Box; label: NonNullable<Measure["label"]>; took: NonNullable<Measure["took"]>; chevron: Box | null };
          assert.equal(label.text, testCase.count, `${tag}: the count reads as the panel words it`);
          if (testCase.name === "short") assert.equal(took.text, "Took 1h 58m", `${tag}: the figure is the time the three took (${took.text})`);
          else assert.match(took.text, /^Took /, `${tag}: the figure is still drawn beside the long count (${took.text})`);

          // The figure is one line, at its natural width, inside the row and not clipped.
          assert.ok(Math.abs(took.height - LINE) <= 2, `${tag}: the figure is one line (${took.height.toFixed(1)}px tall, a line is ${LINE}px)`);
          assert.ok(took.width >= took.natural - 1, `${tag}: the figure is at least its natural width (${took.width.toFixed(1)} of ${took.natural.toFixed(1)}px)`);
          assert.ok(took.scrollWidth <= took.clientWidth + 1, `${tag}: the figure is not clipped (${took.scrollWidth} > ${took.clientWidth})`);
          assert.ok(took.left >= row.left - 0.5 && took.right <= row.right + 0.5, `${tag}: the figure is inside the row (${took.left.toFixed(1)}..${took.right.toFixed(1)} of ${row.left.toFixed(1)}..${row.right.toFixed(1)})`);

          // The count ends before the figure starts; a long count truncates to one line first.
          assert.ok(label.right <= took.left + 0.5, `${tag}: the count ends before the figure starts (count ${label.right.toFixed(1)}, figure ${took.left.toFixed(1)})`);
          assert.ok(label.left >= row.left - 0.5, `${tag}: the count is inside the row`);
          assert.ok(label.height <= LINE + 2, `${tag}: the count is one line (${label.height.toFixed(1)}px tall)`);
          if (testCase.name === "long" && width === 320) {
            assert.ok(label.scrollWidth > label.clientWidth + 1, `${tag}: the long count is cut short (${label.scrollWidth} > ${label.clientWidth})`);
          }

          // #245: the points chip follows the figure. A narrow panel drops the chevron, as the task rows
          // do, so the chip ends the row there; a wide one keeps the chevron at the row's right edge.
          const chip = m.chip!;
          assert.ok(chip.left >= took.right - 0.5, `${tag}: the chip sits after the figure, not over it`);
          if (width <= NARROW_MAX) {
            assert.equal(chevron, null, `${tag}: no chevron on a narrow panel, as the task rows have none`);
            assert.ok(chip.right <= row.right + 0.5 && row.right - chip.right < 24, `${tag}: the chip ends the row (${chip.right.toFixed(1)} of ${row.right.toFixed(1)})`);
          } else {
            assert.ok(chevron && chevron.right <= row.right + 0.5 && row.right - chevron.right < 24, `${tag}: the chevron stays at the row's right edge (${chevron?.right.toFixed(1)} of ${row.right.toFixed(1)})`);
            assert.ok(chevron && chevron.left >= chip.right - 0.5, `${tag}: the chevron sits after the chip and the figure, not over them`);
          }
          assert.equal(label.color, m.expected.muted, `${tag}: the count is the palette's muted colour`);
          assert.equal(took.valueColor, m.expected.foreground, `${tag}: the figure's value is the palette's foreground`);
        }
      }
    }
    await page.evaluate(`document.documentElement.dataset.theme = ""; true`);
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the Done row's narrow-width checks were skipped.");
});
