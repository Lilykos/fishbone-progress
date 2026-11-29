// The gear menu and the working indicator's list in a real browser. The menu drops from
// the header, and the sections below it are drawn later on the page; an item that
// another section paints over is a menu nobody can press. jsdom has no layout or
// stacking, so the check asks the browser which element is on top at each item's centre.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-settings-fixture.tsx", import.meta.url));

// Each element at the centre of an item, as the browser reports it: true when the item
// itself (or something inside it) is on top there.
const onTop = (page: BrowserPage, selector: string) =>
  page.evaluate<Array<{ text: string; top: boolean; visible: boolean }>>(`(() => {
    return [...document.querySelectorAll('${selector}')].map((item) => {
      const r = item.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { text: (item.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40), top: Boolean(hit) && item.contains(hit), visible: y >= 0 && y <= window.innerHeight };
    });
  })()`);

async function openGear(page: BrowserPage) {
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector('[aria-label="Progress menu"]'))`), Boolean, "the panel's gear", 10_000);
  await page.waitFor(
    () =>
      page.evaluate<boolean>(`(() => {
        const open = document.querySelectorAll('[role="menuitem"]').length > 0;
        if (!open) document.querySelector('[aria-label="Progress menu"]').click();
        return open;
      })()`),
    (opened) => opened,
    "the gear menu to open",
    10_000,
  );
  // The menu draws after the press; wait until its items are laid out with a size.
  await page.waitFor(() => page.evaluate<boolean>(`[...document.querySelectorAll('[role="menuitem"]')].every((n) => n.getBoundingClientRect().height > 0)`), Boolean, "the menu items to lay out", 5_000);
}

test("the open gear menu is on top of the sections below it at every item", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress gear menu checks", signal: t.signal }, async (page) => {
    await page.setViewport(430, 900);
    await openGear(page);
    const items = await onTop(page, '[role="menuitem"]');
    assert.ok(items.length >= 4, `the menu lists its items (${items.length})`);
    for (const item of items) assert.ok(item.top, `${item.text} is on top where it is drawn, not under a section below`);
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the working indicator list is on top of what is below it, even at a short window", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress indicator list checks", signal: t.signal }, async (page) => {
    await page.setViewport(430, 900);
    await openGear(page);
    await page.waitFor(
      () =>
        page.evaluate<boolean>(`(() => {
          const settings = [...document.querySelectorAll('[role="menuitem"]')].find((n) => (n.textContent || '').trim() === 'Settings');
          if (settings) settings.click();
          return Boolean(document.querySelector('[aria-haspopup="listbox"][aria-label="Working indicator"]'));
        })()`),
      Boolean,
      "the Settings screen",
      10_000,
    );
    await page.setViewport(430, 520);
    await sleep(400);
    await page.evaluate(`document.querySelector('[aria-haspopup="listbox"][aria-label="Working indicator"]').click(); true`);
    await page.waitFor(() => page.evaluate<number>(`document.querySelectorAll('[role="option"]').length`), (count) => count === 9, "the indicator options", 8_000);
    // A person can only scroll the list itself, so only the list is scrolled to each
    // option. scrollIntoView also scrolls a clipping ancestor, which no one can do by
    // hand: that is how a list cut off by its Settings card passed before (owner report).
    const options = await page.evaluate<number>(`document.querySelectorAll('[role="option"]').length`);
    for (let index = 0; index < options; index++) {
      await page.evaluate(`(() => {
        const list = document.querySelector('[role="listbox"]');
        const option = document.querySelectorAll('[role="option"]')[${index}];
        const l = list.getBoundingClientRect();
        const o = option.getBoundingClientRect();
        if (o.top < l.top) list.scrollTop -= l.top - o.top;
        else if (o.bottom > l.bottom) list.scrollTop += o.bottom - l.bottom;
        return true;
      })()`);
      await sleep(60);
      const [option] = (await onTop(page, '[role="option"]')).slice(index, index + 1);
      assert.ok(option.top, `option ${index + 1} is on top and not clipped at 520px high`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});
