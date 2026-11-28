// #55: the hierarchy's new pieces in a real browser. jsdom cannot lay out a
// wrapped identity line, resolve CSS-variable palettes, or give sequential Tab
// navigation, so the run's identity line and a question's option card run here.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-hierarchy-fixture.tsx", import.meta.url));

type Stop = { role: string | null; label: string | null; text: string; id: string };

function stop(page: BrowserPage) {
  return page.evaluate<Stop>(`(() => {
    const active = document.activeElement;
    return {
      role: active && active.getAttribute ? active.getAttribute("role") : null,
      label: active && active.getAttribute ? active.getAttribute("aria-label") : null,
      text: active ? (active.textContent || "").trim() : "",
      id: active && active.id ? active.id : "",
    };
  })()`);
}

type Layout = {
  scrollWidth: number;
  clientWidth: number;
  panelWidth: number;
  identity: { height: number; right: number; text: string; color: string; focusable: number };
  started: { text: string; right: number };
  card: { width: number };
  options: Array<{ width: number; text: string; checked: string | null }>;
  copies: Array<{ text: string; label: string | null; focusable: boolean }>;
  primary: { text: string; top: number; count: number };
  lastOptionBottom: number;
};

function layout(page: BrowserPage) {
  return page.evaluate<Layout>(`(() => {
    const identity = document.getElementById("identity");
    const panel = document.getElementById("panel");
    const card = document.getElementById("question-card");
    const leaves = (root) => [...root.querySelectorAll("*")].filter((node) => node.children.length === 0);
    const name = leaves(identity)[0];
    const radios = [...document.querySelectorAll('[role="radio"]')];
    const copies = [...document.querySelectorAll('[aria-label^="Copy Q7"]')];
    const record = [...document.querySelectorAll('[role="button"]')].filter((node) => (node.textContent || "").trim() === "Record answer");
    const started = leaves(identity).find((node) => /^Started /.test((node.textContent || "").trim()));
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      panelWidth: panel.getBoundingClientRect().width,
      identity: {
        height: identity.getBoundingClientRect().height,
        right: identity.getBoundingClientRect().right,
        text: (identity.textContent || "").trim(),
        color: name ? getComputedStyle(name).color : "",
        focusable: [...identity.querySelectorAll("*")].filter((node) => node.tabIndex >= 0).length,
      },
      started: { text: started ? started.textContent.trim() : "", right: started ? started.getBoundingClientRect().right : 0 },
      card: { width: card.getBoundingClientRect().width },
      options: radios.map((node) => ({
        width: node.getBoundingClientRect().width,
        text: (node.textContent || "").trim(),
        checked: node.getAttribute("aria-checked"),
      })),
      copies: copies.map((node) => ({ text: (node.textContent || "").trim(), label: node.getAttribute("aria-label"), focusable: node.tabIndex >= 0 })),
      primary: { text: record.length === 1 ? (record[0].textContent || "").trim() : "", top: record[0] ? record[0].getBoundingClientRect().top : 0, count: record.length },
      lastOptionBottom: radios.length ? Math.max(...radios.map((node) => node.parentElement.getBoundingClientRect().bottom)) : 0,
    };
  })()`);
}

test("the run identity and a question's options stay readable, themed and reachable at narrow and wide widths", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress hierarchy checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => page.evaluate<boolean>('Boolean(document.getElementById("identity"))'), Boolean, "the fixture to mount");
    await page.waitFor(() => layout(page), (drawn) => drawn.options.length === 3 && drawn.copies.length === 3, "the question's options and Copy presses");

    // Wide: one identity line, the Copy fallback in words, the primary action below the options.
    await page.setViewport(900, 800);
    await sleep(200);
    const wide = await layout(page);
    assert.ok(wide.scrollWidth <= wide.clientWidth + 1, "nothing runs off a 900px page");
    assert.match(wide.identity.text, /a-very-long-worktree-name-for-the-feature · Lilykos\/a-very-long-branch-name-for-this-feature · Started /);
    assert.ok(wide.identity.height <= 24, `the identity reads as one line at 900px (was ${wide.identity.height}px)`);
    assert.equal(wide.identity.focusable, 0, "the identity line adds no tab stop");
    assert.equal(wide.identity.right <= wide.panelWidth + 1, true, "the identity stays inside the panel");
    assert.deepEqual(wide.copies.map((copy) => copy.text), ["Copy Q7 A", "Copy Q7 B", "Copy Q7 C"], "the wide Copy presses name their choice");
    assert.ok(wide.options.every((option) => option.width > wide.card.width * 0.6), "each option keeps most of the card's width in words");
    assert.equal(wide.primary.count, 1, "exactly one Record answer action");
    assert.ok(wide.primary.top > wide.lastOptionBottom, "and it sits below the options");

    // Narrow: the line wraps instead of running off, Copy loses only its words.
    await page.setViewport(320, 700);
    await sleep(250);
    const narrow = await layout(page);
    assert.ok(narrow.scrollWidth <= narrow.clientWidth + 1, "nothing runs off a 320px page");
    assert.match(narrow.identity.text, /Started /, "the start marker is still drawn");
    assert.ok(narrow.identity.height > 24, `the identity wraps at 320px (was ${narrow.identity.height}px)`);
    assert.equal(narrow.identity.right <= 321, true, "the wrapped line stays inside the page");
    assert.equal(narrow.started.text.startsWith("Started "), true, "the start marker survives the wrap as its own text");
    assert.equal(narrow.started.right <= 321, true, "and is not clipped");
    assert.deepEqual(narrow.copies.map((copy) => copy.text), ["", "", ""], "the narrow Copy presses draw no words");
    assert.deepEqual(narrow.copies.map((copy) => copy.label), ["Copy Q7 A for your agent", "Copy Q7 B for your agent", "Copy Q7 C for your agent"], "but keep their names");
    assert.ok(narrow.copies.every((copy) => copy.focusable), "and stay reachable by keyboard");
    assert.ok(narrow.options.every((option) => option.width > narrow.card.width * 0.55), "each label keeps most of the narrowed card");
    assert.ok(narrow.options.every((option) => option.text.length > 0), "every option's words are still drawn");
    assert.equal(narrow.primary.count, 1, "one primary action still");
    assert.ok(narrow.primary.top > narrow.lastOptionBottom, "below the options");

    // Light and dark: the identity is drawn from Orca's variables in both.
    const light = narrow.identity.color;
    assert.equal(light, "rgb(24, 24, 27)", "the light palette resolves");
    await page.evaluate('document.getElementById("theme").click(); true');
    await page.waitFor(() => layout(page), (drawn) => drawn.identity.color !== light, "the dark palette to resolve");
    const dark = (await layout(page)).identity.color;
    assert.equal(dark, "rgb(244, 244, 245)", "the dark palette resolves to its own foreground");
    assert.notEqual(dark, light, "the identity never keeps the light color in the dark theme");
    await page.evaluate('document.getElementById("theme").click(); true');

    // Keyboard: the options, their Copy fallbacks and the primary action are in
    // reading order, and the identity line is not in the way.
    await page.evaluate('document.querySelector(\'[role="radio"]\').click(); true');
    await page.waitFor(() => layout(page), (drawn) => drawn.options[0].checked === "true", "the first option to be chosen");
    await page.evaluate('document.getElementById("before").focus(); true');
    const stops: Stop[] = [];
    // Six stops inside the card: the chosen answer, three Copy fallbacks, the
    // free-text field and the primary action.
    for (let index = 0; index < 6; index++) {
      await page.press("Tab");
      stops.push(await stop(page));
    }
    // One radio group, one tab stop (#150 review): the chosen option is where Tab
    // lands, the arrows move between the options, and the Copy fallbacks stay
    // their own stops.
    assert.deepEqual(
      stops.map((next) => next.label ?? next.text),
      ["Choose A for Q7", "Copy Q7 A for your agent", "Copy Q7 B for your agent", "Copy Q7 C for your agent", "Your own answer", "Record answer"],
      "Tab walks the one chosen answer, the Copy fallbacks and one primary action, in order",
    );
    assert.equal(stops.at(-1)?.role, "button", "the primary action is a real button");
    assert.equal(stops.some((next) => next.text.includes("a-very-long-worktree")), false, "the identity line is never a tab stop");
    // After the card, the panel's own controls: the next few stops reach the theme
    // switch (the free-text field and the actions sit between them).
    const after: string[] = [];
    for (let index = 0; index < 4; index++) {
      await page.press("Tab");
      after.push((await stop(page)).id);
    }
    assert.ok(after.includes("theme"), `the panel's own controls come after the card (${after.join(", ")})`);
    // The arrows choose within the group, and the moved-to option keeps the tab stop.
    await page.evaluate('document.querySelector(\'[role="radio"]\').focus(); true');
    await page.press("ArrowDown");
    await page.waitFor(() => layout(page), (drawn) => drawn.options[1]?.checked === "true", "the arrow to choose the next option");
    assert.equal(await page.evaluate('document.querySelectorAll(\'[role="radio"][tabindex="0"]\').length'), 1, "still exactly one tab stop in the group");

  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the narrow/wide, theme and keyboard hierarchy checks were skipped.");
});
