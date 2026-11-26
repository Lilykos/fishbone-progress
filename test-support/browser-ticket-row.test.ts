// The ticket row's two sharp edges, in a real browser (Sol's final review):
//
// 1. The estimate must stay visible. A working row states its estimate on its one
//    meta line ("7m of est 1h"), and a long stage name used to push that part
//    past the clamped line at 320px and past the row's edge at 430px, while the
//    row's estimate slot stayed empty (#55). The check measures where the
//    estimate's own text actually lands, not what the line's string contains.
// 2. A working mark must read against the surface it is painted on. The ticket
//    row's working background is surface1 (the card), not surface0 (the page), so
//    a theme whose page is mid-gray and whose card is dark used to draw a black
//    ring at 2.60:1 on the card (#111 chose the ink from surface0).
// 3. …and against the tint the row takes while it is hovered and pressed: a
//    working row's card is surface1 at rest, its hover is surface2 and its press
//    the border colour, so ink fixed at the resting surface drew white on
//    #eeeeee (1.16:1) and white on #ffffff (1:1).
// 4. …and against the surface the browser actually paints, not the token it was
//    told to prefer: a theme variable Orca sets on the body overrides the root's,
//    so root card #505050 with a body card #ffffff painted a white card and drew
//    white on it (1:1) because the root answered first.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-ticket-row-fixture.tsx", import.meta.url));

// What the page can say about the estimate: the box the meta line is drawn in,
// and where the estimate's own characters landed.
type Estimate = {
  text: string;
  row: { right: number; left: number } | null;
  meta: { top: number; right: number; bottom: number; left: number; scrollHeight: number; clientHeight: number } | null;
  rect: { top: number; right: number; bottom: number; left: number } | null;
};

function estimate(page: BrowserPage) {
  return page.evaluate<Estimate>(`(() => {
    const row = document.querySelector("#host > *");
    if (!row) return { text: "", row: null, meta: null, rect: null };
    const rowBox = row.getBoundingClientRect();
    const leaves = [...row.querySelectorAll("*")].filter((node) => node.children.length === 0 && (node.textContent || "").trim());
    // The meta line is the element that carries the estimate's words; the row's
    // fixed estimate slot would be another, but #55 leaves it empty here.
    const meta = leaves.find((node) => /of est/.test(node.textContent || ""));
    if (!meta) return { text: "", row: { right: rowBox.right, left: rowBox.left }, meta: null, rect: null };
    const box = meta.getBoundingClientRect();
    const walker = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
    let node;
    let range = null;
    while ((node = walker.nextNode())) {
      const match = /[0-9]+m of est [0-9]+h/.exec(node.data || "");
      if (match) {
        range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
      }
    }
    const rect = range ? range.getBoundingClientRect() : null;
    return {
      text: (meta.textContent || "").trim(),
      row: { right: rowBox.right, left: rowBox.left },
      meta: { top: box.top, right: box.right, bottom: box.bottom, left: box.left, scrollHeight: meta.scrollHeight, clientHeight: meta.clientHeight },
      rect: rect ? { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left } : null,
    };
  })()`);
}

// The mark's own ink and the background the row actually paints behind it.
type Mark = {
  ink: string[];
  background: string | null;
  found: boolean;
};

function mark(page: BrowserPage, root = "#host > *") {
  return page.evaluate<Mark>(`(() => {
    const row = document.querySelector(${JSON.stringify(root)});
    if (!row) return { ink: [], background: null, found: false };
    const spinner = row.querySelector('[role="progressbar"]') ?? row.querySelector('[data-testid^="working-indicator-"]') ?? row.querySelector('[data-testid="thinking-dots"]');
    const ink = new Set();
    // The spinner is an SVG ring in the browser; any other mark paints through
    // its own inline style. Only what the mark declares counts — an inherited
    // default colour is not ink.
    for (const circle of row.querySelectorAll("circle")) if (circle.style.stroke) ink.add(circle.style.stroke);
    for (const node of spinner ? [spinner, ...spinner.querySelectorAll("*")] : []) {
      for (const rule of (node.getAttribute("style") || "").split(";")) {
        const [property, value] = rule.split(":");
        if (!/color/i.test(property || "")) continue;
        for (const token of (value || "").replace(/rgba\\(0, 0, 0, 0\\)/g, "").split("rgb(").slice(1)) ink.add("rgb(" + token.slice(0, token.indexOf(")") + 1));
      }
    }
    // The first background actually painted behind the mark: the row's own when
    // it works (surface1), else the panel's (surface0).
    let background = null;
    for (let node = spinner; node && node !== document.documentElement; node = node.parentElement) {
      const value = getComputedStyle(node).backgroundColor;
      if (value && value !== "transparent" && value !== "rgba(0, 0, 0, 0)") {
        background = value;
        break;
      }
    }
    return { ink: [...ink].sort(), background, found: Boolean(spinner) };
  })()`);
}

// WCAG contrast between two rgb() colours.
function channels(color: string): number[] | null {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function luminance(color: string): number | null {
  const rgb = channels(color);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((value) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(ink: string, background: string): number {
  const [one, two] = [luminance(ink), luminance(background)];
  assert.notEqual(one, null, `${ink} is a colour`);
  assert.notEqual(two, null, `${background} is a colour`);
  const [high, low] = (one as number) > (two as number) ? [one as number, two as number] : [two as number, one as number];
  return (high + 0.05) / (low + 0.05);
}

const viewport = (page: BrowserPage, width: number) => page.setViewport(width, 700).then(() => sleep(250));

// Real pointer input: a working row is hovered and pressed like any other.
async function pointer(page: BrowserPage, kind: "move" | "down" | "up", x: number, y: number) {
  const type = kind === "move" ? "mouseMoved" : kind === "down" ? "mousePressed" : "mouseReleased";
  await page.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, pointerType: "mouse" });
  await sleep(200);
}

// A point inside the row, and one well outside it.
async function rowPoint(page: BrowserPage, inside: boolean) {
  const rect = await page.evaluate<{ x: number; y: number; width: number; height: number }>('(() => { const rect = document.querySelector("#host > *").getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })()');
  return inside ? { x: Math.round(rect.x + Math.min(60, rect.width / 2)), y: Math.round(rect.y + rect.height / 2) } : { x: 5, y: 400 };
}

test("a working row keeps its estimate visible under a long stage at 320, 430 and 900px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => estimate(page), (drawn) => drawn.meta !== null, "the row's meta line to draw");

    for (const width of [320, 430, 900]) {
      await viewport(page, width);
      const drawn = await estimate(page);
      assert.match(drawn.text, /7m of est 1h/, `the meta line still states the estimate at ${width}px`);
      assert.notEqual(drawn.rect, null, `the estimate's own text is drawn at ${width}px`);
      const rect = drawn.rect!;
      const box = drawn.meta!;
      assert.ok(
        rect.bottom <= box.bottom + 1,
        `the estimate is inside the meta line's visible box at ${width}px (its text ends at ${rect.bottom.toFixed(1)}px, the box at ${box.bottom.toFixed(1)}px)`,
      );
      assert.ok(
        rect.right <= box.right + 1,
        `and not pushed past its right edge at ${width}px (text ${rect.right.toFixed(1)}px, box ${box.right.toFixed(1)}px)`,
      );
      assert.ok(rect.left >= box.left - 1, `nor off its left edge at ${width}px`);
      assert.ok(rect.top >= box.top - 1, `nor above it at ${width}px`);
      assert.ok(box.right <= drawn.row!.right + 1, `the meta line itself stays inside the row at ${width}px (box ${box.right.toFixed(1)}px, row ${drawn.row!.right.toFixed(1)}px)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the working mark reads against the row's own surface, in every theme and after a switch", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page), (drawn) => drawn.found, "the working mark to draw");
    await viewport(page, 430);

    // theme, the row's painted background, the ink it must read on
    const themes = [
      { name: "light", background: "rgb(244, 244, 245)", ink: "rgb(0, 0, 0)" },
      { name: "dark", background: "rgb(23, 23, 28)", ink: "rgb(255, 255, 255)" },
      // Sol's regression: a mid-gray page with a dark card. The ink was chosen
      // from the page (#a0a0a0 answers black) and drawn on the card at 2.60:1.
      { name: "gray", background: "rgb(80, 80, 80)", ink: "rgb(255, 255, 255)" },
    ];
    for (const theme of themes) {
      const drawn = await page.waitFor(() => mark(page), (state) => state.background === theme.background, `the ${theme.name} theme's surface`, 8_000);
      assert.deepEqual(drawn.background, theme.background, `the ${theme.name} row is painted on its own surface`);
      assert.deepEqual(drawn.ink, [theme.ink], `the ${theme.name} theme draws the working mark in one ink, ${theme.ink}`);
      const ratio = contrast(drawn.ink[0], drawn.background!);
      assert.ok(ratio >= 4.5, `the ${theme.name} mark clears 4.5:1 on the surface it is drawn on (was ${ratio.toFixed(2)}:1)`);
      await page.evaluate('document.getElementById("theme").click(); true');
      await sleep(150);
    }

    // The switch back to light: a mounted row follows Orca's theme both ways.
    const back = await page.waitFor(() => mark(page), (state) => state.ink[0] === "rgb(0, 0, 0)", "the ink to follow the light theme back", 8_000);
    assert.deepEqual(back.background, "rgb(244, 244, 245)", "still on the row's own surface");
    assert.ok(contrast(back.ink[0], back.background!) >= 4.5, "and still readable");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("the mark keeps its contrast while the row is hovered and pressed", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page), (drawn) => drawn.found, "the working mark to draw");
    await viewport(page, 430);
    // The theme that broke: a dark card, a light muted step and a white border.
    await page.evaluate('document.getElementById("theme").click(); document.getElementById("theme").click(); true');
    const rest = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the gray theme's card", 8_000);
    const point = await rowPoint(page, true);

    // Hover: the row tints to surface2 (#eeeeee) and the ink must follow it.
    await pointer(page, "move", point.x, point.y);
    const hovered = await page.waitFor(() => mark(page), (state) => state.background === "rgb(238, 238, 238)", "the row's hover tint", 8_000);
    assert.equal(hovered.background, "rgb(238, 238, 238)", "the hovered working row paints surface2");
    assert.deepEqual(hovered.ink, ["rgb(0, 0, 0)"], "and the mark turns black there");
    assert.ok(contrast(hovered.ink[0], hovered.background!) >= 4.5, `the hovered mark reads (was white at 1.16:1, now ${contrast(hovered.ink[0], hovered.background!).toFixed(2)}:1)`);

    // Press: the row tints to the border colour (#ffffff) under the pointer.
    await pointer(page, "down", point.x, point.y);
    const pressed = await page.waitFor(() => mark(page), (state) => state.background === "rgb(255, 255, 255)", "the row's press tint", 8_000);
    assert.equal(pressed.background, "rgb(255, 255, 255)", "the pressed working row paints the border colour");
    assert.deepEqual(pressed.ink, ["rgb(0, 0, 0)"], "and the mark is black there too");
    assert.ok(contrast(pressed.ink[0], pressed.background!) >= 4.5, `the pressed mark reads (was white on white, now ${contrast(pressed.ink[0], pressed.background!).toFixed(2)}:1)`);

    // Release and leave: back to the card and its white ink.
    await pointer(page, "up", point.x, point.y);
    await pointer(page, "move", 5, 400);
    const back = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the row's resting card", 8_000);
    assert.deepEqual(back.ink, rest.ink, "the resting ink comes back with the resting card");
    assert.ok(contrast(back.ink[0], back.background!) >= 4.5, "and still reads");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("a theme variable set on the body wins over the root, as the browser paints it", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page), (drawn) => drawn.found, "the working mark to draw");
    await viewport(page, 430);
    await page.evaluate('document.getElementById("theme").click(); document.getElementById("theme").click(); true');
    await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the gray theme's card", 8_000);

    // Orca moves the card variable onto the body, where it overrides the root's:
    // the row is painted from the body's value, so the ink must be chosen there.
    await page.evaluate('document.body.style.setProperty("--orca-card", "#ffffff"); true');
    const overridden = await page.waitFor(() => mark(page), (state) => state.background === "rgb(255, 255, 255)", "the body's own card colour", 8_000);
    assert.equal(overridden.background, "rgb(255, 255, 255)", "the row is painted with the body's card, not the root's");
    assert.deepEqual(overridden.ink, ["rgb(0, 0, 0)"], "so the ink is chosen from it");
    assert.ok(contrast(overridden.ink[0], overridden.background!) >= 4.5, `and reads (was white on white, now ${contrast(overridden.ink[0], overridden.background!).toFixed(2)}:1)`);

    // Taking the override away puts the root's card back, and the ink with it.
    await page.evaluate('document.body.style.removeProperty("--orca-card"); true');
    const restored = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the root's card to come back", 8_000);
    assert.deepEqual(restored.ink, ["rgb(255, 255, 255)"], "the root's dark card takes white again");
    assert.ok(contrast(restored.ink[0], restored.background!) >= 4.5, "and still reads");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("a cleared or empty card token resolves to the fallback the browser paints, not the root's card", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page), (drawn) => drawn.found, "the working mark to draw");
    await viewport(page, 430);
    await page.evaluate('document.getElementById("theme").click(); document.getElementById("theme").click(); true');
    await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the gray theme's card", 8_000);

    // Orca clears the card token on the body: its computed value is the
    // guaranteed-invalid one, so the row paints the var()'s fallback — the page,
    // #a0a0a0 — and the ink must come from there, not from the root's dark card.
    await page.evaluate('document.body.style.setProperty("--orca-card", "initial"); true');
    const cleared = await page.waitFor(() => mark(page), (state) => state.background === "rgb(160, 160, 160)", "the fallback page colour", 8_000);
    assert.equal(cleared.background, "rgb(160, 160, 160)", "the row paints the page, the var()'s fallback");
    assert.deepEqual(cleared.ink, ["rgb(0, 0, 0)"], "and the ink is chosen from it");
    assert.ok(contrast(cleared.ink[0], cleared.background!) >= 4.5, `it reads (the root's card put white on it, ${contrast("rgb(255, 255, 255)", cleared.background!).toFixed(2)}:1)`);

    // A body card of `transparent` paints nothing, so the panel behind it does.
    await page.evaluate('document.body.style.setProperty("--orca-card", "transparent"); true');
    const transparent = await page.waitFor(() => mark(page), (state) => state.background === "rgb(160, 160, 160)", "the panel showing through the row", 8_000);
    assert.equal(transparent.background, "rgb(160, 160, 160)", "the row paints nothing and the page shows through");
    assert.deepEqual(transparent.ink, ["rgb(0, 0, 0)"], "so the ink is the page's, not the root card's");

    // The white-on-white case the review saw: the same cleared token over a white
    // page — a white spinner on a white surface before this fix.
    await page.evaluate('document.body.style.setProperty("--orca-card", "initial"); document.body.style.setProperty("--orca-background", "#ffffff"); true');
    const white = await page.waitFor(() => mark(page), (state) => state.background === "rgb(255, 255, 255)", "the white page", 8_000);
    assert.deepEqual(white.ink, ["rgb(0, 0, 0)"], "on a white surface the mark is black, not white");
    assert.ok(contrast(white.ink[0], white.background!) >= 4.5, `and reads (white on white was 1:1)`);

    // Putting the tokens back restores the card's own ink.
    await page.evaluate('document.body.style.removeProperty("--orca-card"); document.body.style.removeProperty("--orca-background"); true');
    const restored = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the root's card to come back", 8_000);
    assert.deepEqual(restored.ink, ["rgb(255, 255, 255)"], "the dark card takes white again");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("a transparent hover tint resolves to the panel the row shows, not the card its fallback names", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page), (drawn) => drawn.found, "the working mark to draw");
    await viewport(page, 430);
    await page.evaluate('document.getElementById("theme").click(); document.getElementById("theme").click(); true');
    await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the gray theme's card", 8_000);
    // A white panel under a row whose hover step is transparent: the row paints
    // nothing, so the panel is what the mark sits on. The var() fallback names the
    // dark card, which is not painted at all — following it drew white on white.
    await page.evaluate('document.body.style.setProperty("--orca-background", "#ffffff"); true');
    const point = await rowPoint(page, true);
    await pointer(page, "move", point.x, point.y);
    await page.waitFor(() => mark(page), (state) => state.background === "rgb(238, 238, 238)", "the row's hover tint", 8_000);
    await page.evaluate('document.body.style.setProperty("--orca-muted", "transparent"); true');
    const seeThrough = await page.waitFor(() => mark(page), (state) => state.background === "rgb(255, 255, 255)", "the white panel under the transparent tint", 8_000);
    assert.equal(seeThrough.background, "rgb(255, 255, 255)", "the hovered row paints nothing and the white panel shows");
    assert.deepEqual(seeThrough.ink, ["rgb(0, 0, 0)"], "so the ink is the panel's, not the card's fallback");
    assert.ok(contrast(seeThrough.ink[0], seeThrough.background!) >= 4.5, `and reads (the fallback card put white on white, 1:1)`);

    // The resting card is still the card's own ink once the tint comes back.
    await page.evaluate('document.body.style.removeProperty("--orca-muted"); document.body.style.removeProperty("--orca-background"); true');
    await pointer(page, "move", 5, 400);
    const back = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the resting card", 8_000);
    assert.deepEqual(back.ink, ["rgb(255, 255, 255)"], "the dark card takes white again");
  });
  if (!ran) return t.skip("no Chrome installed");
});

test("a chosen Settings option with a transparent fill reads the card behind it, not the page", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => mark(page, "#settings"), (drawn) => drawn.found, "the Settings preview to draw");
    await viewport(page, 430);
    await page.evaluate('document.getElementById("theme").click(); document.getElementById("theme").click(); true');
    await page.waitFor(() => mark(page, "#settings"), (drawn) => drawn.found, "the gray theme", 8_000);
    // Sol's case: a white page, a near-black card, and a transparent step. The
    // chosen option card paints nothing, so the SettingsCard's card is what the
    // mark sits on — the page is two levels up and never on screen here.
    await page.evaluate('document.body.style.setProperty("--orca-background", "#ffffff"); document.body.style.setProperty("--orca-card", "#050505"); document.body.style.setProperty("--orca-muted", "transparent"); true');
    const drawn = await page.waitFor(() => mark(page, "#settings"), (state) => state.background === "rgb(5, 5, 5)", "the SettingsCard's own card", 8_000);
    assert.equal(drawn.background, "rgb(5, 5, 5)", "the chosen option card is transparent over the SettingsCard's card");
    assert.deepEqual(drawn.ink, ["rgb(255, 255, 255)"], "so the mark is the card's ink, not the page's");
    assert.ok(contrast(drawn.ink[0], drawn.background!) >= 4.5, `and reads (the page's black on that card was ${contrast("rgb(0, 0, 0)", drawn.background!).toFixed(2)}:1)`);

    // A filled option card takes its own fill's ink again (the gray theme's
    // #eeeeee step), so the transparent case is not the only one that works.
    await page.evaluate('document.body.style.removeProperty("--orca-muted"); true');
    const filled = await page.waitFor(() => mark(page, "#settings"), (state) => state.background === "rgb(238, 238, 238)", "the filled option card", 8_000);
    assert.deepEqual(filled.ink, ["rgb(0, 0, 0)"], "a filled option card takes the fill's ink");
    assert.ok(contrast(filled.ink[0], filled.background!) >= 4.5, "and reads");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Every state a Settings preview can be in: the chosen card paints surface2 and an
// unchosen one surface0, both on the SettingsCard's surface1; any of the three can
// be a colour or transparent. The mark must read the surface actually painted under
// it in each one — including the document, when all three paint nothing.
test("every Settings preview state reads the surface actually painted under it", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    const first = await page.waitFor(() => mark(page, "#settings-chosen"), (drawn) => drawn.found, "the Settings previews to draw");
    const unchosenFirst = await page.waitFor(() => mark(page, "#settings-unchosen"), (drawn) => drawn.found, "the unchosen preview to draw");
    await viewport(page, 430);

    // The page background and the card are what the two cards rest on; the
    // document behind everything is dark, so any mistake shows up as white-on-white
    // or black-on-black rather than as a near miss.
    const state = async (css: string, unchosenBackground: string, label: string) => {
      await page.evaluate(css);
      const unchosen = await page.waitFor(() => mark(page, "#settings-unchosen"), (drawn) => drawn.background === unchosenBackground, label, 8_000);
      const chosen = await mark(page, "#settings-chosen");
      for (const [name, drawn] of [["chosen", chosen], ["unchosen", unchosen]] as const) {
        assert.notEqual(drawn.background, null, `the ${name} preview has a painted surface in ${label}`);
        assert.ok(contrast(drawn.ink[0], drawn.background!) >= 4.5, `the ${name} preview reads in ${label} (${drawn.ink[0]} on ${drawn.background}: ${contrast(drawn.ink[0], drawn.background!).toFixed(2)}:1)`);
      }
      return { chosen, unchosen };
    };

    assert.ok(first.found && unchosenFirst.found, "both cards draw a preview");
    await page.evaluate('document.body.style.backgroundColor = "#050505"; true');

    // Both filled: each card reads its own fill (surface2 #e4e4e7, surface0 #ffffff).
    let drawn = await state('true', "rgb(255, 255, 255)", "both cards filled");
    assert.deepEqual(drawn.unchosen.ink, ["rgb(0, 0, 0)"], "the unchosen card reads the page colour it paints");
    assert.deepEqual(drawn.chosen.ink, ["rgb(0, 0, 0)"], "the chosen card reads its own fill");

    // The chosen card transparent: the SettingsCard's surface1 shows.
    drawn = await state('document.body.style.setProperty("--orca-muted", "transparent"); true', "rgb(255, 255, 255)", "the chosen card transparent");
    assert.deepEqual(drawn.chosen.ink, ["rgb(0, 0, 0)"], "the chosen card reads the card it rests on");

    // Sol's case: the page token transparent too, so the unchosen card paints
    // nothing and the SettingsCard is what is under it. The document is dark.
    drawn = await state(
      'document.body.style.setProperty("--orca-background", "transparent"); document.body.style.setProperty("--orca-card", "#ffffff"); true',
      "rgb(255, 255, 255)",
      "both option cards transparent, white card",
    );
    assert.deepEqual(drawn.unchosen.ink, ["rgb(0, 0, 0)"], "the unchosen card reads the white card, not the dark document");

    // Everything transparent: the document is what is left, so the marks are white.
    drawn = await state('document.body.style.setProperty("--orca-card", "transparent"); true', "rgb(5, 5, 5)", "nothing painted but the document");
    assert.deepEqual(drawn.unchosen.ink, ["rgb(255, 255, 255)"], "with every surface transparent the document's ink is used");
    assert.deepEqual(drawn.chosen.ink, ["rgb(255, 255, 255)"], "for both cards");

    // And back: the light theme's own fills again.
    drawn = await state(
      'document.body.style.removeProperty("--orca-muted"); document.body.style.removeProperty("--orca-background"); document.body.style.removeProperty("--orca-card"); true',
      "rgb(255, 255, 255)",
      "the light theme back",
    );
    assert.deepEqual(drawn.unchosen.ink, ["rgb(0, 0, 0)"], "the unchosen card is the page colour again");
  });
  if (!ran) return t.skip("no Chrome installed");
});
