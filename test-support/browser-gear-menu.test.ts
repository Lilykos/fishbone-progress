// The gear menu and the working indicator's list in a real browser. The menu drops from
// the header, and the sections below it are drawn later on the page; an item that
// another section paints over is a menu nobody can press. jsdom has no layout or
// stacking, so the check asks the browser which element is on top at each item's centre.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";
import { WORKING_INDICATORS } from "../shared/settings.ts";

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
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector('[aria-label="fishbone Progress menu"]'))`), Boolean, "the panel's gear", 10_000);
  await page.waitFor(
    () =>
      page.evaluate<boolean>(`(() => {
        const open = document.querySelectorAll('[role="menuitem"]').length > 0;
        if (!open) document.querySelector('[aria-label="fishbone Progress menu"]').click();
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
    await page.waitFor(() => page.evaluate<number>("innerHeight"), (applied) => applied === 520, "the short viewport to apply", { timeout: 8_000 });
    await page.evaluate(`document.querySelector('[aria-haspopup="listbox"][aria-label="Working indicator"]').click(); true`);
    await page.waitFor(() => page.evaluate<number>(`document.querySelectorAll('[role="option"]').length`), (count) => count === WORKING_INDICATORS.length, "the indicator options", 8_000);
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
      const list = await page.waitFor(
        () => onTop(page, '[role="option"]'),
        (found) => found[index]?.top === true,
        `option ${index + 1} to be scrolled on top`,
        { timeout: 8_000 },
      );
      assert.ok(list[index]!.top, `option ${index + 1} is on top and not clipped at 520px high`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The header's run title is long (#title=long, a 123-character title on the line under the
// lockup of the 37px logo, the fishbone wordmark and the gear, before the workspace's name). At
// 220, 320 and 430px the gear stays in view and is what a press lands on, the title wraps clear
// of it, nothing runs off the page, and the gear's menu still opens and hangs below the header. The title's first words, to find it.
const LONG_TITLE_START = "Rebuild the signed-URL export flow";

type Box = { left: number; right: number; top: number; bottom: number };
type HeaderBoxes = {
  width: number;
  height: number;
  gear: Box | null;
  gearOnTop: boolean;
  overflows: boolean;
  title: (Box & { text: string; wraps: boolean; ellipsis: boolean }) | null;
};

function headerBoxes(page: BrowserPage) {
  return page.evaluate<HeaderBoxes>(`(() => {
    const box = (r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    const gear = document.querySelector('[aria-label="fishbone Progress menu"]');
    const title = [...document.querySelectorAll('h1,h2,h3,[role="heading"]')].find((n) => (n.textContent || '').startsWith(${JSON.stringify(LONG_TITLE_START)}));
    const result = { width: window.innerWidth, height: window.innerHeight, gear: null, gearOnTop: false, overflows: document.documentElement.scrollWidth > document.documentElement.clientWidth, title: null };
    if (!gear || !title) return result;
    const g = gear.getBoundingClientRect();
    const hit = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2);
    const t = title.getBoundingClientRect();
    const style = getComputedStyle(title);
    const lineHeight = parseFloat(style.lineHeight) || 0;
    result.gear = box(g);
    result.gearOnTop = Boolean(hit) && gear.contains(hit);
    result.title = {
      ...box(t),
      text: (title.textContent || '').trim(),
      wraps: lineHeight > 0 && t.height > lineHeight * 1.5,
      ellipsis: style.textOverflow === 'ellipsis' && title.scrollWidth > title.clientWidth,
    };
    return result;
  })()`);
}

// The fragment is read when the fixture loads, so reload the page with it (a fragment-only
// navigation keeps the same document, as browser-settings.test.ts notes).
async function loadLongTitle(page: BrowserPage) {
  const origin = await page.evaluate<string>("location.origin");
  await page.cdp.send("Page.navigate", { url: `${origin}/#title=long` });
  await page.waitFor(() => page.evaluate<string>("location.hash"), (hash) => hash === "#title=long", "the long-title fragment to apply", { timeout: 8_000 });
  await page.cdp.send("Page.reload", { ignoreCache: true });
}

test("a long title under the lockup keeps the gear in view and its menu below the header at 220, 320 and 430px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress gear title checks", signal: t.signal }, async (page) => {
    for (const width of [220, 320, 430]) {
      await page.setViewport(width, 900);
      await loadLongTitle(page);
      const header = await page.waitFor(
        () => headerBoxes(page),
        (found) => found.title !== null && found.gear !== null,
        `the long title and the gear at ${width}px`,
        10_000,
      );
      const { gear, title } = header as HeaderBoxes & { gear: Box; title: NonNullable<HeaderBoxes["title"]> };
      assert.ok(title.text.length >= 110, `the title is long (${title.text.length} characters)`);
      assert.ok(gear.left >= 0 && gear.right <= header.width && gear.top >= 0 && gear.bottom <= header.height, `the gear is in view at ${width}px (${JSON.stringify(gear)})`);
      assert.ok(header.gearOnTop, `the gear is what a press at its centre lands on at ${width}px`);
      const overlaps = title.left < gear.right && title.right > gear.left && title.top < gear.bottom && title.bottom > gear.top;
      assert.ok(!overlaps, `the title does not overlap the gear at ${width}px`);
      assert.ok(title.wraps || title.ellipsis, `the title wraps or ends in an ellipsis at ${width}px (height ${(title.bottom - title.top).toFixed(1)}px)`);
      assert.ok(title.top >= gear.bottom, `the title sits under the lockup's row, below the gear, at ${width}px`);
      assert.ok(!header.overflows, `nothing runs off the page at ${width}px`);

      await openGear(page);
      const items = await onTop(page, '[role="menuitem"]');
      assert.ok(items.length >= 4, `the menu lists its items at ${width}px (${items.length})`);
      for (const item of items) assert.ok(item.top, `${item.text} is on top where it is drawn at ${width}px`);
      const settled = await page.waitFor(
        () =>
          page.evaluate<{ menuTop: number; gearBottom: number }>(`(() => {
            const gearBox = document.querySelector('[aria-label="fishbone Progress menu"]').getBoundingClientRect();
            return { menuTop: Math.min(...[...document.querySelectorAll('[role="menuitem"]')].map((n) => n.getBoundingClientRect().top)), gearBottom: gearBox.bottom };
          })()`),
        (found) => found.menuTop >= found.gearBottom - 1,
        `the menu to hang below the gear at ${width}px`,
        { timeout: 8_000 },
      );
      assert.ok(settled.menuTop >= settled.gearBottom - 1, `the menu hangs below the gear at ${width}px (menu top ${settled.menuTop.toFixed(1)}px, gear bottom ${settled.gearBottom.toFixed(1)}px)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// #239: the gear menu floats over the panel's text, so its card is opaque even with a see-through
// card colour: the menu's own background is the panel's surface0 and the card colour is a layer over it.
test("the gear menu's card is opaque with a see-through card colour, in light and dark", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress gear menu opacity checks", signal: t.signal }, async (page) => {
    await page.setViewport(430, 900);
    await page.evaluate(`(() => {
      const see = document.createElement("style");
      see.textContent = ":root { --orca-card: rgba(0, 0, 0, 0.04); } :root[data-theme='dark'] { --orca-card: rgba(255, 255, 255, 0.06); }";
      document.head.append(see);
      return true;
    })()`);
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "dark" ? "dark" : "")}; true`);
      await openGear(page);
      const paint = await page.evaluate<{ background: string; image: string }>(`(() => {
        const menu = document.querySelector('[role="menu"]');
        const style = getComputedStyle(menu);
        return { background: style.backgroundColor, image: style.backgroundImage };
      })()`);
      const alpha = paint.background.match(/^rgba\(([^)]*)\)$/) ? Number(paint.background.match(/^rgba\(([^)]*)\)$/)![1]!.split(/[\s,]+/).pop()!) : 1;
      assert.equal(alpha, 1, `${theme}: the menu's background is opaque (${paint.background})`);
      const card = theme === "dark" ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.04)";
      assert.ok(paint.image.includes(card), `${theme}: the card colour is the layer over the opaque background (${paint.image})`);
      await page.evaluate(`document.querySelector('[role="menu"]') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
      await page.waitFor(() => page.evaluate<boolean>(`document.querySelectorAll('[role="menuitem"]').length === 0`), Boolean, `${theme}: the menu to close`, 5_000);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});
