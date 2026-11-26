// Browser checks for hidden scrollbars that keep scrolling (#108). jsdom has no
// CSS layout, real scrollbars, wheel input or native key scrolling, so the panel's
// own ScrollViews and its dialog run here in headless Chrome/Chromium.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-scrollbars-fixture.tsx", import.meta.url));

type Box = {
  scrollbarWidth: string;
  spaceX: number;
  spaceY: number;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
  top: number;
  left: number;
  x: number;
  y: number;
};
type Reading = { panel: Box; strip: Box; dialog: Box | null; root: string };

function reading(page: BrowserPage) {
  return page.evaluate<Reading>(`(() => {
    const scrollerOf = (id) => {
      for (let node = document.getElementById(id); node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY) || /(auto|scroll)/.test(style.overflowX)) return node;
      }
      return null;
    };
    const box = (node) => node ? {
      scrollbarWidth: getComputedStyle(node).scrollbarWidth,
      spaceX: node.offsetWidth - node.clientWidth,
      spaceY: node.offsetHeight - node.clientHeight,
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
      scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight,
      top: node.scrollTop,
      left: node.scrollLeft,
      x: node.getBoundingClientRect().left + node.clientWidth / 2,
      y: node.getBoundingClientRect().top + node.clientHeight / 2,
    } : null;
    return {
      panel: box(scrollerOf("panel")),
      strip: box(scrollerOf("strip")),
      dialog: box(scrollerOf("dialog-rows")),
      root: getComputedStyle(document.documentElement).scrollbarWidth,
    };
  })()`);
}

test("the panel hides scrollbars while wheel, keyboard, horizontal and dialog scrolling keep working", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress scrollbar checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => page.evaluate<boolean>('Boolean(document.getElementById("grow"))'), Boolean, "the fixture to mount");

    let view = await reading(page);
    assert.equal(view.root, "none", "the panel document hides its scrollbar");
    assert.equal(view.panel.scrollbarWidth, "none", "the panel's scroll view hides its scrollbar");
    assert.equal(view.strip.scrollbarWidth, "none", "the horizontal tab strip hides its scrollbar");
    assert.equal(view.panel.spaceX, 0, "no vertical scrollbar takes width");
    assert.equal(view.panel.spaceY, 0, "no horizontal scrollbar takes height");

    // Growing the list to overflowing must not shift the content sideways.
    const widthBefore = view.panel.clientWidth;
    await page.evaluate('document.getElementById("grow").click(); true');
    view = await page.waitFor(() => reading(page), (next) => next.panel.scrollHeight > next.panel.clientHeight, "the panel list to overflow");
    assert.ok(view.panel.scrollHeight > view.panel.clientHeight, "the grown list overflows");
    assert.equal(view.panel.clientWidth, widthBefore, "a scrollbar appearing shifts no content");
    assert.equal(view.panel.spaceY, 0, "the scrollbar still takes no space");

    // The wheel scrolls the panel.
    await page.wheel(view.panel.x, view.panel.y, 0, 160);
    view = await page.waitFor(() => reading(page), (next) => next.panel.top > 0, "the wheel to scroll the panel");
    const afterWheel = view.panel.top;

    // So do Page Down and the arrow keys, on the focused scroller.
    await page.evaluate('const panel = document.getElementById("panel"); panel.setAttribute("tabindex", "0"); panel.focus(); true');
    await page.press("PageDown");
    view = await page.waitFor(() => reading(page), (next) => next.panel.top > afterWheel, "Page Down to scroll the panel");

    // A narrow tab strip still scrolls sideways, by wheel and by ArrowRight.
    assert.ok(view.strip.scrollWidth > view.strip.clientWidth, "the tab strip overflows sideways");
    await page.wheel(view.strip.x, view.strip.y, 120, 0);
    view = await page.waitFor(() => reading(page), (next) => next.strip.left > 0, "the wheel to scroll the tab strip sideways");
    const afterStripWheel = view.strip.left;
    await page.evaluate('const strip = document.getElementById("strip"); strip.setAttribute("tabindex", "0"); strip.focus(); true');
    await page.press("ArrowRight");
    view = await page.waitFor(() => reading(page), (next) => next.strip.left > afterStripWheel, "ArrowRight to scroll the tab strip");

    // The dialog's own scroll view hides its scrollbar and still scrolls.
    await page.evaluate('document.getElementById("open-dialog").click(); true');
    view = await page.waitFor(() => reading(page), (next) => next.dialog !== null, "the dialog to open");
    assert.equal(view.dialog!.scrollbarWidth, "none", "the dialog's scroll view hides its scrollbar");
    assert.equal(view.dialog!.spaceY, 0, "the dialog's scrollbar takes no space");
    assert.ok(view.dialog!.scrollHeight > view.dialog!.clientHeight, "the dialog content overflows");
    await page.wheel(view.dialog!.x, view.dialog!.y, 0, 160);
    await page.waitFor(() => reading(page), (next) => (next.dialog?.top ?? 0) > 0, "the wheel to scroll the dialog");
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the scrollbar browser checks were skipped (Windows/Linux manual coverage stays #18).");
});
