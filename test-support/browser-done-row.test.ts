// #218: the folded Done row's Took figure on a narrow panel, in a real browser, on
// Orca's light palette and its dark one, at 320, 360 and 430px. The count and the
// Took figure are both drawn in full and do not overlap, nothing overflows the page,
// and the chevron stays at the row's right edge. The label may truncate before the
// figure does.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-done-row-fixture.tsx", import.meta.url));
const THEMES = ["light", "dark"] as const;
const WIDTHS = [320, 360, 430];

type Box = { left: number; right: number; top: number; bottom: number };
type Measure = {
  scrollWidth: number;
  clientWidth: number;
  row: Box | null;
  label: (Box & { text: string; scrollWidth: number; clientWidth: number; color: string }) | null;
  took: (Box & { text: string; scrollWidth: number; clientWidth: number; color: string; valueColor: string }) | null;
  chevron: Box | null;
  expected: { muted: string; foreground: string };
};

// The deepest element whose own text starts with `prefix`: the count, and the figure's label.
const deepestStarting = (prefix: string) =>
  `[...document.querySelectorAll("*")].filter((node) => node.textContent.trim().startsWith(${JSON.stringify(prefix)}) && ![...node.children].some((child) => child.textContent.trim().startsWith(${JSON.stringify(prefix)})))`;

function measure(page: BrowserPage) {
  return page.evaluate<Measure>(`(() => {
    const rect = (node) => {
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    };
    const probe = (variable) => {
      const node = document.createElement("div");
      node.style.color = "var(" + variable + ")";
      document.body.append(node);
      const color = getComputedStyle(node).color;
      node.remove();
      return color;
    };
    const row = document.querySelector('[role="button"]');
    const labelNode = ${deepestStarting("3 done")}[0] || null;
    // The "Took" label is a small uppercase span inside the figure; the figure is its parent.
    const tookLabel = ${deepestStarting("Took")}[0] || null;
    const figure = tookLabel ? tookLabel.parentElement : null;
    const chevrons = row ? row.querySelectorAll("svg") : [];
    const chevron = chevrons.length ? chevrons[chevrons.length - 1] : null;
    const value = figure ? [...figure.children].find((child) => child !== tookLabel) : null;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      row: row ? rect(row) : null,
      label: labelNode ? { ...rect(labelNode), text: labelNode.textContent.trim(), scrollWidth: labelNode.scrollWidth, clientWidth: labelNode.clientWidth, color: getComputedStyle(labelNode).color } : null,
      took: figure ? { ...rect(figure), text: figure.textContent.trim(), scrollWidth: figure.scrollWidth, clientWidth: figure.clientWidth, color: getComputedStyle(figure).color, valueColor: value ? getComputedStyle(value).color : "" } : null,
      chevron: chevron ? rect(chevron) : null,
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
    for (const theme of THEMES) {
      await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
      for (const width of WIDTHS) {
        const tag = `${theme} ${width}px`;
        await viewport(page, width);
        const m = await page.waitFor(() => measure(page), (drawn) => drawn.row !== null && drawn.label !== null && drawn.took !== null, `${tag} Done row to draw`, 10_000);

        assert.ok(m.scrollWidth <= m.clientWidth, `${tag}: nothing overflows the page (${m.scrollWidth} > ${m.clientWidth})`);
        assert.ok(m.row && m.label && m.took && m.chevron, `${tag}: the row, its count, its figure and its chevron are drawn`);
        const { row, label, took, chevron } = m;
        assert.equal(label.text, "3 done, 1 skipped", `${tag}: the count reads as the panel words it`);
        assert.match(took.text, /^Took 1h 58m$/, `${tag}: the figure is the time the three took (${took.text})`);
        assert.ok(took.left >= row.left - 0.5 && took.right <= row.right + 0.5, `${tag}: the figure is inside the row (${took.left.toFixed(1)}..${took.right.toFixed(1)} of ${row.left.toFixed(1)}..${row.right.toFixed(1)})`);
        assert.ok(took.scrollWidth <= took.clientWidth + 1, `${tag}: the figure is not clipped (${took.scrollWidth} > ${took.clientWidth})`);
        assert.ok(label.right <= took.left + 0.5, `${tag}: the count ends before the figure starts (count ${label.right.toFixed(1)}, figure ${took.left.toFixed(1)})`);
        assert.ok(label.left >= row.left - 0.5, `${tag}: the count is inside the row`);
        assert.ok(chevron.right <= row.right + 0.5 && row.right - chevron.right < 24, `${tag}: the chevron stays at the row's right edge (${chevron.right.toFixed(1)} of ${row.right.toFixed(1)})`);
        assert.ok(chevron.left >= took.right - 0.5, `${tag}: the chevron sits after the figure, not over it`);
        assert.equal(label.color, m.expected.muted, `${tag}: the count is the palette's muted colour`);
        assert.equal(took.valueColor, m.expected.foreground, `${tag}: the figure's value is the palette's foreground`);
      }
    }
    await page.evaluate(`document.documentElement.dataset.theme = ""; true`);
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the Done row's narrow-width checks were skipped.");
});
