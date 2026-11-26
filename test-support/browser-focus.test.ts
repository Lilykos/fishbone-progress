// Browser-only focus checks: jsdom moves focus when a test calls focus(), but it has
// no sequential Tab navigation and no `inert` focus blocking. Run the adapter's real
// Modal in headless Chrome/Chromium, where those browser behaviors exist. The page is
// a local fixture on 127.0.0.1; no Orca window or network is touched.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, bound, withBrowser, waitFor, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-focus-fixture.tsx", import.meta.url));

type Active = { id: string; label: string | null; text: string; inTopDialog: boolean; dialogs: number };

test("real Tab, Shift+Tab, inert, Escape and focus restore work in a headless browser", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser(
    {
      fixture,
      title: "Progress focus checks",
      body: '<button id="background">Background action</button><div id="root"></div>',
      signal: t.signal,
    },
    async (page: BrowserPage) => {
      const focused = () =>
        page.evaluate<Active>(`(() => {
          const active = document.activeElement;
          const dialogs = [...document.querySelectorAll('[role="dialog"]')];
          const top = dialogs.at(-1) ?? null;
          return {
            id: active && active.id || "",
            label: active && active.getAttribute ? active.getAttribute("aria-label") : null,
            text: active && active.textContent || "",
            inTopDialog: Boolean(top && active && top.contains(active)),
            dialogs: dialogs.length,
          };
        })()`);
      // Wait for the browser (or the handler) to settle focus instead of sleeping.
      const focusedWhen = (done: (active: Active) => boolean, label: string) => waitFor(focused, done, label, bound(2_000));

      await page.waitFor(() => page.evaluate<boolean>('Boolean(document.getElementById("opener"))'), Boolean, "the fixture to mount");

      // Opening with a real click moves focus to the dialog and makes the page behind inert.
      await page.evaluate('document.getElementById("opener").focus(); document.getElementById("opener").click(); true');
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 1, "the outer dialog");
      let current = await focusedWhen((active) => active.label === "Close", "the dialog's first control to take focus");
      assert.equal(current.label, "Close", "the dialog's first control takes focus");
      assert.equal(await page.evaluate('document.querySelector(\'[role="dialog"]\').getAttribute("aria-modal")'), "true");
      assert.equal(await page.evaluate('getComputedStyle(document.querySelector(\'[role="dialog"]\')).outlineStyle'), "none", "the dialog container draws no ring of its own");
      assert.equal(await page.evaluate('document.getElementById("root").hasAttribute("inert")'), true, "the page behind is inert");
      assert.equal(await page.evaluate('document.getElementById("root").getAttribute("aria-hidden")'), "true");
      assert.notEqual(await page.evaluate('document.getElementById("background").focus(); document.activeElement.id'), "background", "inert blocks focus");

      // Real Tab navigation wraps instead of leaving the top layer.
      await page.evaluate('document.getElementById("outer-last").focus(); true');
      await page.press("Tab");
      current = await focusedWhen((active) => active.label === "Close", "Tab from the last control to wrap to the first");
      assert.equal(current.label, "Close", "Tab from the last control wraps to the first");
      await page.press("Tab");
      current = await focusedWhen((active) => active.id === "outer-first", "Tab to move forward inside the dialog");
      assert.equal(current.id, "outer-first", "Tab then moves forward inside the dialog");
      await page.evaluate('document.querySelector(\'[aria-label="Close"]\').focus(); true');
      await page.press("Tab", true);
      current = await focusedWhen((active) => active.id === "outer-last", "Shift+Tab from the first control to wrap to the last");
      assert.equal(current.id, "outer-last", "Shift+Tab from the first control wraps to the last");
      for (let step = 0; step < 5; step++) {
        await page.press("Tab");
        current = await focusedWhen((active) => active.inTopDialog, `Tab ${step + 1} to stay inside the dialog`);
        assert.equal(current.inTopDialog, true, `Tab ${step + 1} stays inside the dialog`);
      }

      // Escape closes the only layer and returns focus to the opener.
      await page.press("Escape");
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 0, "the outer dialog to close");
      current = await focusedWhen((active) => active.id === "opener", "focus to return to the opener");
      assert.equal(current.id, "opener", "focus returns to the opener");

      // Nested layers: Escape closes only the top one, then the remaining one.
      await page.evaluate('document.getElementById("opener").click(); true');
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 1, "the outer dialog again");
      await page.evaluate('document.getElementById("outer-last").focus(); document.getElementById("outer-last").click(); true');
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 2, "the inner dialog");
      assert.equal((await focusedWhen((active) => active.inTopDialog, "focus to move into the inner dialog")).inTopDialog, true, "focus moves into the inner dialog");
      await page.press("Escape");
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 1, "only the inner dialog to close");
      current = await focusedWhen((active) => active.id === "outer-last", "focus to return to the inner dialog's opener");
      assert.equal(current.id, "outer-last", "focus returns to the inner dialog's opener");
      await page.press("Escape");
      await page.waitFor(async () => (await focused()).dialogs, (count) => count === 0, "the outer dialog to close too");
      current = await focusedWhen((active) => active.id === "opener", "focus to return to the page opener");
      assert.equal(current.id, "opener", "focus returns to the page opener");
    },
  );
  if (!ran) t.skip("Chrome/Chromium is not installed; browser focus checks were skipped (Windows/Linux manual coverage stays #18).");
});
