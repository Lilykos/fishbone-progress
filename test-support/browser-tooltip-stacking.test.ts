// #243: the bar's tooltip paints above the header and the sections below it, in a real browser
// with the WHOLE panel mounted (its real Presence layers, not a fixture's). The header is a raised
// stacking context and the bar comes after it, so a tooltip that lives in the bar's section paints
// under the header's text unless the bar's section is raised while its tooltip is open. The check
// hovers the first, a middle and the last segment, in both placements (above the bar over the
// header's text, below it over the task rows), on Orca's light and dark palettes at 320, 360 and
// 430px, and asks the browser what is on top at every point inside the open tooltip. The gear menu
// must still hang over the bar when no tooltip is open. Set ORCA_TOOLTIP_STACKING_SHOTS to a folder to
// save a screenshot of each open tooltip at 320 and 430px, the first and the last segment.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-tooltip-stacking-fixture.tsx", import.meta.url));
const THEMES = ["light", "dark"] as const;
const WIDTHS = [320, 360, 430];
// The viewport is short enough that the panel scrolls, so the bar can be moved to the window's top.
const HEIGHT = 600;
// The segments the check hovers: the first, a middle one, and the last of the five.
const TARGETS = ["T01", "T03", "T05"] as const;
// Where the bar sits in the window when the tooltip is placed below it, after a scroll.
const BAR_AT_TOP = 12;

type Probe = {
  tip: { left: number; right: number; top: number; bottom: number } | null;
  segment: { left: number; right: number; top: number; bottom: number; centre: { x: number; y: number } };
  points: Array<{ x: number; y: number; ok: boolean; what: string }>;
  // What lies under the open tooltip, outside it: the content the tooltip must cover, not show through.
  under: string[];
};

// Hit-testing skips elements with pointer-events: none, and the tooltip has them (it must never
// take the pointer; Orca's stylesheet sets them with !important, so a plain inline value would not
// win). The probe switches them on, with !important, for the tooltip alone while it reads, so the
// answer is what is on top in paint order; it removes that override before it returns.
function probe(page: BrowserPage, target: string) {
  return page.evaluate<Probe>(`(() => {
    const tip = document.querySelector("[data-testid='bar-tooltip']");
    const seg = document.querySelector("[data-testid^='progress-segment-${target}-']").getBoundingClientRect();
    const segment = { left: seg.left, right: seg.right, top: seg.top, bottom: seg.bottom, centre: { x: (seg.left + seg.right) / 2, y: (seg.top + seg.bottom) / 2 } };
    if (!tip) return { tip: null, segment, points: [], under: [] };
    const r = tip.getBoundingClientRect();
    const what = (node) => {
      const id = node.getAttribute("data-testid");
      const text = node.childElementCount === 0 ? " \\"" + node.textContent.trim().slice(0, 32) + "\\"" : "";
      return node.tagName.toLowerCase() + (id ? "[" + id + "]" : "") + text;
    };
    const inset = 4;
    const xs = [], ys = [];
    for (let i = 0; i < 6; i++) xs.push(r.left + inset + ((r.right - r.left - 2 * inset) * i) / 5);
    for (let i = 0; i < 4; i++) ys.push(r.top + inset + ((r.bottom - r.top - 2 * inset) * i) / 3);
    const grid = [];
    for (const y of ys) for (const x of xs) grid.push([x, y]);
    grid.push([(r.left + r.right) / 2, (r.top + r.bottom) / 2]);
    tip.style.setProperty("pointer-events", "auto", "important");
    const points = grid.map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return { x, y, ok: Boolean(hit) && tip.contains(hit), what: hit ? what(hit) : "nothing" };
    });
    tip.style.removeProperty("pointer-events");
    // The panel's own boxes (not the tooltip, nor the containers around it) that the tooltip's box covers:
    // text, icons, rules and cards. Some placements cover only a card's padding, so this counts boxes, not text.
    const under = [...document.querySelectorAll("body *")]
      .filter((node) => !tip.contains(node) && !node.contains(tip))
      .filter((node) => {
        const b = node.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
      })
      .map((node) => node.textContent.trim().slice(0, 40) || node.tagName.toLowerCase());
    return { tip: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, segment, points, under };
  })()`);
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

// Moves the bar to the top of the window by scrolling the panel (the nearest scrollable ancestor),
// as a person would scroll it. The header then sits above the window and the task rows are under the bar.
// Each poll scrolls again and the wait ends when the bar stops moving: the
// panel is still growing into its full height after mounting, its scroll
// can clamp short of BAR_AT_TOP on a narrow pane, and a settled position —
// not a guessed pause — is what the probes below read their centres from.
async function scrollBarToTop(page: BrowserPage) {
  let lastTop = Number.NaN;
  await page.waitFor(
    () =>
      page.evaluate<number>(`(() => {
        const bar = document.querySelector("[role='progressbar']:not([aria-valuemax])");
        const top = bar.getBoundingClientRect().top;
        let scroller = null;
        for (let node = bar.parentElement; node && !scroller; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) scroller = node;
        }
        if (scroller) scroller.scrollTop += top - ${BAR_AT_TOP};
        else window.scrollBy(0, top - ${BAR_AT_TOP});
        return bar.getBoundingClientRect().top;
      })()`),
    (top) => {
      const settled = top === lastTop;
      lastTop = top;
      return settled;
    },
    "the bar to scroll to rest toward the top of the window",
    { timeout: 8_000 },
  );
}

async function load(page: BrowserPage, width: number) {
  // Each width starts at the top of the panel, whatever the last scroll left.
  await page.evaluate(`(() => { for (const node of document.querySelectorAll("*")) node.scrollTop = 0; window.scrollTo(0, 0); return true; })()`);
  await page.setViewport(width, HEIGHT);
  await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === width, `the ${width}px viewport to apply`, { timeout: 8_000 });
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[data-testid^='progress-segment-']"))`), Boolean, "the whole panel's bar to mount", 10_000);
}

test("the open bar tooltip is on top of the header and the sections below it, above and below the bar, at 320, 360 and 430px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const shots = process.env.ORCA_TOOLTIP_STACKING_SHOTS;
  const ran = await withBrowser({ fixture, title: "Progress tooltip stacking checks", signal: t.signal }, async (page) => {
    for (const theme of THEMES) {
      await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
      for (const width of WIDTHS) {
        await load(page, width);
        for (const placement of ["above", "below"] as const) {
          if (placement === "below") await scrollBarToTop(page);
          for (const target of TARGETS) {
            const tag = `${placement} ${theme} ${width}px ${target}`;
            await moveTo(page, 4, HEIGHT - 6);
            await paintedFrames(page);
            const before = await probe(page, target);
            assert.equal(before.tip, null, `${tag}: no tooltip before the pointer comes`);

            const at = before.segment.centre;
            await moveTo(page, at.x, at.y);
            // The tooltip mounts a render before its section is raised over
            // the header, so wait until the probe's grid is covered, not just
            // until the tooltip exists.
            const open = await page.waitFor(
              () => probe(page, target),
              (found) => found.tip !== null && found.points.length >= 25 && found.points.every((point) => point.ok),
              `${tag}: the tooltip to open and paint on top`,
              { timeout: 8_000 },
            );
            assert.ok(open.tip, `${tag}: the tooltip is open`);
            const tip = open.tip!;
            // Saved before the checks below, so a failing placement still leaves its picture.
            if (shots && (target === "T01" || target === "T05") && (width === 320 || width === 430)) {
              await mkdir(shots, { recursive: true });
              const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
              await writeFile(join(shots, `${placement}-${theme}-${width}-${target}.png`), Buffer.from(data, "base64"));
            }

            if (placement === "above") assert.ok(tip.bottom <= open.segment.top, `${tag}: the tooltip is above the bar, where the header's text is (${tip.bottom} > ${open.segment.top})`);
            else assert.ok(tip.top >= open.segment.bottom, `${tag}: the tooltip is below the bar, over the task rows (${tip.top} < ${open.segment.bottom})`);
            assert.ok(open.under.length >= 1, `${tag}: something lies under the open tooltip, so the check is about something (${JSON.stringify(open.under)})`);
            assert.ok(open.points.length >= 25, `${tag}: the probe reads a grid of points (${open.points.length})`);
            const covered = open.points.filter((point) => !point.ok);
            assert.deepEqual(
              covered.map((point) => `${point.what} at ${Math.round(point.x)},${Math.round(point.y)}`),
              [],
              `${tag}: nothing paints over the open tooltip (${open.points.length - covered.length}/${open.points.length} points are the tooltip; under it: ${JSON.stringify(open.under)})`,
            );
          }
        }
      }
      await page.evaluate(`document.documentElement.dataset.theme = ""; true`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Regression guard for the gear menu's portal, not for the raise. On the web the menu is portaled to
// document.body at zIndex 1000 (client/dropdown.tsx), so no section's stacking can cover it: this check
// passes whether or not the bar's section is raised. The raise itself is checked by the zIndex tests below.
test("the open gear menu is on top of the bar's section it hangs over", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress gear over bar checks", signal: t.signal }, async (page) => {
    const overlaps: string[] = [];
    for (const width of WIDTHS) {
      await load(page, width);
      await page.waitFor(
        () =>
          page.evaluate<boolean>(`(() => {
            const open = document.querySelectorAll('[role="menuitem"]').length > 0;
            if (!open) document.querySelector('[aria-label="fishbone Progress menu"]').click();
            return open;
          })()`),
        (opened) => opened,
        `${width}px: the gear menu to open`,
        10_000,
      );
      await page.waitFor(() => page.evaluate<boolean>(`[...document.querySelectorAll('[role="menuitem"]')].every((n) => n.getBoundingClientRect().height > 0)`), Boolean, `${width}px: the menu items to lay out`, { timeout: 8_000 });
      // The bar's section (the stat tiles and the bar): since the header's lockup (the fishbone
      // wordmark) the menu ends just above the bar itself, over the tiles of its section.
      const items = await page.evaluate<Array<{ text: string; overlapsBar: boolean; top: boolean }>>(`(() => {
        const bar = ${barSection}.getBoundingClientRect();
        return [...document.querySelectorAll('[role="menuitem"]')].map((item) => {
          const r = item.getBoundingClientRect();
          const overlapsBar = r.left < bar.right && r.right > bar.left && r.top < bar.bottom && r.bottom > bar.top;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { text: (item.textContent || "").trim().slice(0, 40), overlapsBar, top: Boolean(hit) && item.contains(hit) };
        });
      })()`);
      assert.ok(items.length >= 4, `${width}px: the menu lists its items (${items.length})`);
      for (const item of items.filter((found) => found.overlapsBar)) {
        overlaps.push(`${width}px ${item.text}`);
        assert.ok(item.top, `${width}px: ${item.text} is on top of the bar where they overlap`);
      }
      await page.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return true; })()`);
      await page.waitFor(() => page.evaluate<boolean>(`document.querySelectorAll('[role="menuitem"]').length === 0`), Boolean, `${width}px: the menu to close`, { timeout: 8_000 });
    }
    // The guard only means something if the menu really hangs over the bar's section somewhere: its
    // last items do (the section's tiles sit under the menu's last rows).
    assert.ok(overlaps.length >= 1, `the menu hangs over the bar at some width, so the check applies (${overlaps.length})`);
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The bar's section is raised only while one of its tooltips is open (#243): the header is raised
// above the sections below it, and the bar is raised with it only so its tooltip can paint over the
// header's text. At rest it is not raised (z-index 0, RN-web's default for a View).
const barSection = `(() => {
  // #302: the lockup logo is decorative; its wrapper is found by the svg's 512 viewBox.
  const logo = ([...document.querySelectorAll("svg")].find((node) => node.getAttribute("viewBox") === "0 0 512 512") || null)?.parentElement;
  let header = logo;
  while (header && getComputedStyle(header).zIndex !== "2") header = header.parentElement;
  const segment = document.querySelector("[data-testid^='progress-segment-']");
  let section = segment;
  while (section && section.parentElement !== header.parentElement) section = section.parentElement;
  return section;
})()`;

const zIndexOfBar = (page: BrowserPage) => page.evaluate<string>(`getComputedStyle(${barSection}).zIndex`);

test("the bar's section is raised only while a tooltip is open", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress bar raise checks", signal: t.signal }, async (page) => {
    await load(page, 430);
    // RN-web gives every View z-index 0 by default, so "not raised" is 0, not auto; raised is 2.
    assert.equal(await zIndexOfBar(page), "0", "at rest the bar's section is not raised");

    const at = await page.evaluate<{ x: number; y: number }>(`(() => { const r = document.querySelector("[data-testid^='progress-segment-T01-']").getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; })()`);
    await moveTo(page, at.x, at.y);
    await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[data-testid='bar-tooltip']"))`), Boolean, "the tooltip to open", { timeout: 8_000 });
    assert.equal(await zIndexOfBar(page), "2", "while a tooltip is open the bar's section is raised above the header");

    await moveTo(page, 4, HEIGHT - 6);
    await page.waitFor(() => page.evaluate<boolean>(`!document.querySelector("[data-testid='bar-tooltip']")`), Boolean, "the tooltip to close", { timeout: 8_000 });
    assert.equal(await zIndexOfBar(page), "0", "after the pointer leaves, the bar's section is unraised again");
  });
  if (!ran) return t.skip("no Chrome installed");
});
