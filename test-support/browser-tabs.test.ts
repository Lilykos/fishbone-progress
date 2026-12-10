// Browser checks for the W3C tabs pattern, announcements and reduced motion (#59).
// jsdom has no sequential Tab navigation, real `:focus-visible` or CSS layout, so
// the panel's actual tabs and toasts run here in headless Chrome/Chromium.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-tabs-fixture.tsx", import.meta.url));

type Active = {
  id: string;
  selected: string | null;
  tabIndex: string | null;
  controls: string | null;
  outlineWidth: string;
  outlineStyle: string;
  panelRole: string | null;
  panelLabelledBy: string | null;
  panelText: string;
};

function reading(page: BrowserPage) {
  return page.evaluate<Active>(`(() => {
    const active = document.activeElement;
    const panel = document.getElementById("story-panel");
    const style = active ? getComputedStyle(active) : null;
    return {
      id: active && active.id || "",
      selected: active && active.getAttribute ? active.getAttribute("aria-selected") : null,
      tabIndex: active && active.getAttribute ? active.getAttribute("tabindex") : null,
      controls: active && active.getAttribute ? active.getAttribute("aria-controls") : null,
      outlineWidth: style ? style.outlineWidth : "",
      outlineStyle: style ? style.outlineStyle : "",
      panelRole: panel && panel.getAttribute("role"),
      panelLabelledBy: panel && panel.getAttribute("aria-labelledby"),
      panelText: panel ? panel.textContent || "" : "",
    };
  })()`);
}

test("tabs are one tab stop with APG keyboard behavior, a named panel, and a visible focus ring", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress tabs checks", signal: t.signal }, async (page) => {
    const focusTab = async (id: string) => page.waitFor(() => reading(page), (active) => active.id === id, `${id} to take focus`);
    const waitPanel = (id: string) => page.waitFor(() => reading(page), (active) => active.panelLabelledBy === id, `the panel to be labelled by ${id}`);

    await page.waitFor(() => page.evaluate<boolean>('Boolean(document.getElementById("story-tab-write-up"))'), Boolean, "the fixture to mount");
    assert.equal(await page.evaluate('document.querySelectorAll(\'[role="tablist"]\').length'), 1);
    assert.equal(await page.evaluate('document.querySelectorAll(\'[role="tab"]\').length'), 3);
    const first = await reading(page);
    assert.equal(first.panelRole, "tabpanel", "the content is a tab panel");
    assert.equal(first.panelLabelledBy, "story-tab-write-up", "the panel is named by the chosen tab");
    const controls = await page.evaluate<string[]>('[...document.querySelectorAll(\'[role="tab"]\')].map((tab) => tab.getAttribute("aria-controls"))');
    assert.deepEqual(controls, ["story-panel", "story-panel", "story-panel"], "every tab names its panel");
    const tabIndexes = await page.evaluate<string[]>('[...document.querySelectorAll(\'[role="tab"]\')].map((tab) => tab.getAttribute("tabindex"))');
    assert.deepEqual(tabIndexes, ["0", "-1", "-1"], "only the chosen tab is a tab stop");
    // #82: a word-less narrow tab can carry a full name of its own.
    const labels = await page.evaluate<Array<string | null>>('[...document.querySelectorAll(\'[role="tab"]\')].map((tab) => tab.getAttribute("aria-label"))');
    assert.deepEqual(labels, [null, "Timeline of work", null]);

    // Reaching the tab with the keyboard, not a click, is what shows the focus ring.
    await page.evaluate('document.getElementById("before").focus(); true');
    await page.press("Tab");
    let current = await focusTab("story-tab-write-up");
    assert.equal(current.outlineStyle, "solid", "a focus indicator is drawn");
    assert.equal(current.outlineWidth, "2px");

    await page.press("ArrowRight");
    current = await focusTab("story-tab-timeline");
    assert.equal(current.selected, "true", "the arrow moves focus and the choice together");
    assert.equal(current.tabIndex, "0");
    await waitPanel("story-tab-timeline");
    assert.match((await reading(page)).panelText, /Panel timeline/);

    await page.press("End");
    await focusTab("story-tab-deliverables");
    await waitPanel("story-tab-deliverables");
    await page.press("ArrowRight");
    await focusTab("story-tab-write-up");
    await waitPanel("story-tab-write-up");
    await page.press("ArrowLeft");
    await focusTab("story-tab-deliverables");
    await page.press("Home");
    await focusTab("story-tab-write-up");

    // Tab leaves the row for the panel's content; Shift+Tab returns to the row.
    await page.press("Tab");
    await page.waitFor(() => reading(page), (active) => active.id === "panel-action", "Tab to reach the panel content");
    await page.press("Tab", true);
    await focusTab("story-tab-write-up");

    // 200% zoom on an 800px panel, then a genuinely narrow sidebar width.
    for (const [width, height, scale] of [[400, 800, 2], [320, 700, 1]] as const) {
      await page.setViewport(width, height, scale);
      await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === width, `the ${width}px viewport to apply`, { timeout: 8_000 });
      const overflow = await page.evaluate<{ scroll: number; client: number; tabs: number[] }>(
        `(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
          tabs: [...document.querySelectorAll('[role="tab"]')].map((tab) => Math.round(tab.getBoundingClientRect().width)) }))()`,
      );
      assert.ok(overflow.scroll <= overflow.client + 1, `nothing runs off the ${width}px page at ${scale}x`);
      assert.ok(overflow.tabs.every((size) => size > 0), "every tab stays visible and usable");
      assert.ok((await reading(page)).panelText.length > 0, "the panel content stays reachable");
    }
    await page.evaluate('document.getElementById("before").focus(); true');
    await page.press("Tab");
    current = await focusTab("story-tab-write-up");
    assert.equal(current.outlineWidth, "2px", "the focus ring survives zoom and narrow widths");

    // Routine feedback is polite, failures assertive, and the bubble is hidden
    // from the reader so each message is heard once.
    const live = (tone: "polite" | "assertive") => page.evaluate<string>(`document.querySelector('[aria-live="${tone}"]')?.textContent ?? ""`);
    assert.equal(await live("polite"), "");
    await page.evaluate('document.getElementById("routine-toast").click(); true');
    await page.waitFor(() => live("polite"), (text) => /Copied the run recap/.test(text), "the routine announcement");
    assert.equal(await live("assertive"), "", "routine feedback never interrupts");
    assert.equal(await page.evaluate('Boolean([...document.querySelectorAll(\'[aria-hidden="true"]\')].find((node) => node.textContent.includes("Copied the run recap")))'), true, "the visible bubble is hidden from the reader");

    await page.evaluate('document.getElementById("failure-toast").click(); true');
    await page.waitFor(() => live("assertive"), (text) => /Copying isn't available here/.test(text), "the failure announcement");
    assert.match(await live("polite"), /Copied the run recap/, "the earlier routine message is not overwritten by a failure");

    // A poll re-renders the panel and must not announce anything.
    const before = await live("polite");
    await page.evaluate('document.getElementById("poll").click(); true');
    await page.waitFor(() => page.evaluate<number>('Number(document.getElementById("poll-count").textContent)'), (count) => count === 1, "the poll to render");
    assert.equal(await live("polite"), before, "a refresh announces nothing new");

    // One hook reads the system setting everywhere; the real browser proves it.
    await page.emulateReducedMotion(true);
    await page.reload();
    await page.waitFor(() => page.evaluate<string>('document.getElementById("reduced-motion")?.textContent ?? ""'), (text) => text === "true", "reduced motion to be read");
    await page.emulateReducedMotion(false);
    await page.reload();
    await page.waitFor(() => page.evaluate<string>('document.getElementById("reduced-motion")?.textContent ?? ""'), (text) => text === "false", "the setting to turn back off");
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the tabs, announcement and reduced-motion browser checks were skipped (VoiceOver and live Orca stay unverified).");
});
