// The ticket row's two sharp edges, in a real browser (Sol's final review):
//
// 1. The owner's chat title is cut short at 360px and the issue after it stays in
//    view (the approved row, owner request). The check measures where the drawn
//    text lands, not what the row's string says.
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
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-ticket-row-fixture.tsx", import.meta.url));

// What the page can say about a row's second line with an owner's chat on it: the
// chat link's title and the issue link after it, as they are drawn (owner request).
const CHAT_TITLE = "Mac E1 paging, with a chat title long enough to be cut short at 360px";

type ChatLine = {
  row: { left: number; right: number } | null;
  chat: { left: number; right: number; scrollWidth: number; clientWidth: number; overflow: string } | null;
  issue: { left: number; right: number; text: string } | null;
};

function chatLine(page: BrowserPage) {
  return page.evaluate<ChatLine>(`(() => {
    const host = document.querySelector("#chat-host > *");
    if (!host) return { row: null, chat: null, issue: null };
    const rowBox = host.getBoundingClientRect();
    const links = [...host.querySelectorAll("[role=link]")];
    const chatLink = links.find((node) => node.getAttribute("aria-label") === "Open workspace");
    const issueLink = links.find((node) => /^Open issue/.test(node.getAttribute("aria-label") || ""));
    const leaf = (link, text) => link ? [...link.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === text) : null;
    const chatText = leaf(chatLink, ${JSON.stringify(CHAT_TITLE)});
    const issueText = leaf(issueLink, "#829");
    return {
      row: { left: rowBox.left, right: rowBox.right },
      chat: chatText ? { ...box(chatText), scrollWidth: chatText.scrollWidth, clientWidth: chatText.clientWidth, overflow: getComputedStyle(chatText).textOverflow } : null,
      issue: issueText ? { ...box(issueText), text: issueText.textContent || "" } : null,
    };
    function box(node) {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }
  })()`);
}

test("the owner's chat title is cut short and the issue after it stays in view at 360, 430 and 900px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress ticket row checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => chatLine(page), (drawn) => drawn.chat !== null && drawn.issue !== null, "the owner's chat and its issue to draw", 8_000);

    for (const width of [360, 430, 900]) {
      await viewport(page, width);
      const drawn = await chatLine(page);
      assert.ok(drawn.row && drawn.chat && drawn.issue, `the chat and the issue are drawn at ${width}px`);
      const { row, chat, issue } = drawn as { row: { left: number; right: number }; chat: NonNullable<ChatLine["chat"]>; issue: NonNullable<ChatLine["issue"]> };
      assert.equal(issue.text, "#829", `the issue keeps its number at ${width}px`);
      assert.ok(issue.right <= row.right + 1, `the issue is inside the row at ${width}px (issue ${issue.right.toFixed(1)}px, row ${row.right.toFixed(1)}px)`);
      assert.ok(issue.left >= chat.right - 1, `and never under the chat title at ${width}px (chat ends ${chat.right.toFixed(1)}px, issue starts ${issue.left.toFixed(1)}px)`);
      if (width === 360) {
        assert.ok(chat.scrollWidth > chat.clientWidth, `the chat title is wider than its box at ${width}px, so it is cut short`);
        assert.equal(chat.overflow, "ellipsis", "and the cut is an ellipsis, not a silent clip");
      }
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Owner report: "37m elapsed·updated 36m ago". Each part sits in its own one-line text,
// whose edge spaces the browser drops, so the separator needs room of its own.
test("the separators between a row's parts keep visible space on both sides", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress row separator checks", signal: t.signal }, async (page) => {
    await viewport(page, 430);
    const gaps = await page.waitFor(
      () =>
        page.evaluate<Array<{ before: number; after: number }>>(`(() => {
          const host = document.querySelector("#chat-host > *");
          if (!host) return [];
          const leaves = [...host.querySelectorAll("*")].filter((node) => node.children.length === 0 && (node.textContent || "").trim());
          return leaves.flatMap((node, index) => {
            if ((node.textContent || "").trim() !== "·") return [];
            const sep = node.getBoundingClientRect();
            const prev = leaves[index - 1] && leaves[index - 1].getBoundingClientRect();
            const next = leaves[index + 1] && leaves[index + 1].getBoundingClientRect();
            const dot = document.createRange(); dot.selectNodeContents(node); const ink = dot.getBoundingClientRect();
            return prev && next ? [{ before: ink.left - prev.right, after: next.left - ink.right }] : [];
          });
        })()`),
      (found) => found.length >= 1,
      "the chat row's separators",
      8_000,
    );
    for (const gap of gaps) {
      assert.ok(gap.before >= 3 && gap.after >= 3, `a separator has room on both sides (${gap.before.toFixed(1)}px before, ${gap.after.toFixed(1)}px after)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// #189 review: the stage pill's tint must paint (react-native-web drops a color-mix()
// background colour, so it is a gradient layer); a "·" follows the pill, before the chat
// (owner request, after #189 had removed it).
test("the stage pill paints its tint and a dot separates it from the chat", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress stage pill checks", signal: t.signal }, async (page) => {
    await viewport(page, 430);
    const pill = await page.waitFor(
      () =>
        page.evaluate<{ image: string; next: string } | null>(`(() => {
          const host = document.querySelector("#chat-host > *");
          const leaf = host && [...host.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "Build");
          if (!leaf) return null;
          const leaves = [...host.querySelectorAll("*")].filter((node) => node.children.length === 0 && (node.textContent || "").trim());
          const after = leaves[leaves.indexOf(leaf) + 1];
          // #245: the pill is a box holding the stage's icon and its word, and the tint is the box's.
          const box = leaf.closest('[data-testid^="stage-pill-"]');
          return { image: box ? getComputedStyle(box).backgroundImage : "no pill box", next: (after && after.textContent || "").trim() };
        })()`),
      (found) => found !== null,
      "the stage pill",
      8_000,
    );
    assert.match(pill!.image, /gradient/, `the pill paints a tinted background (${pill!.image})`);
    assert.equal(pill!.next, "·", "a dot between the stage and the chat");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// #184 review: a short stage beside a long chat title kept its word ("Build" had
// shrunk to "B…"): only a long reason and the chat title give way.
test("a short stage keeps its whole word beside a long chat title", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress row stage checks", signal: t.signal }, async (page) => {
    for (const width of [320, 360, 430]) {
      await viewport(page, width);
      const stage = await page.waitFor(
        () =>
          page.evaluate<{ scroll: number; client: number } | null>(`(() => {
            const host = document.querySelector("#chat-host > *");
            const leaf = host && [...host.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "Build");
            return leaf ? { scroll: leaf.scrollWidth, client: leaf.clientWidth } : null;
          })()`),
        (found) => found !== null,
        `the row's stage at ${width}px`,
        8_000,
      );
      assert.ok(stage!.scroll <= stage!.client + 1, `"Build" is not cut short at ${width}px (needs ${stage!.scroll}px, has ${stage!.client}px)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

// #181 review: a long blocked reason gives way too, so the issue stays in the row at 320px.
test("a long blocked reason never pushes the issue off a narrow row", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress blocked row checks", signal: t.signal }, async (page) => {
    for (const width of [320, 360]) {
      await viewport(page, width);
      const drawn = await page.waitFor(
        () =>
          page.evaluate<{ row: number; issue: number | null; reason: number | null }>(`(() => {
            const host = document.querySelector("#blocked-host > *");
            const issue = host && [...host.querySelectorAll("[role=link]")].find((node) => /^Open issue/.test(node.getAttribute("aria-label") || ""));
            const leaf = issue && [...issue.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "#829");
            const reason = host && [...host.querySelectorAll("*")].find((node) => node.children.length === 0 && /^Needs the Apple ID/.test(node.textContent || ""));
            return {
              row: host ? host.getBoundingClientRect().right : 0,
              issue: leaf ? leaf.getBoundingClientRect().right : null,
              reason: reason ? reason.getBoundingClientRect().width : null,
            };
          })()`),
        (found) => found.issue !== null && found.reason !== null,
        `the blocked row's issue at ${width}px`,
        8_000,
      );
      assert.ok((drawn.issue as number) <= drawn.row + 1, `the issue stays inside the row at ${width}px (issue ${drawn.issue}px, row ${drawn.row}px)`);
      // #255: the reason gets more room than the old half-line cap left it (48px at 320px, "Nee…"): at least 70px, a couple of words.
      assert.ok((drawn.reason as number) >= 70, `the reason has room at ${width}px (${drawn.reason}px)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});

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
  const [r = 0, g = 0, b = 0] = rgb.map((value) => {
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

async function viewport(page: BrowserPage, width: number) {
  await page.setViewport(width, 700);
  await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === width, `the ${width}px viewport to apply`, { timeout: 8_000 });
}

// Real pointer input: a working row is hovered and pressed like any other.
async function pointer(page: BrowserPage, kind: "move" | "down" | "up", x: number, y: number) {
  const type = kind === "move" ? "mouseMoved" : kind === "down" ? "mousePressed" : "mouseReleased";
  await page.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, pointerType: "mouse" });
  // No settle sleep: every caller waits for the tint the pointer must produce.
}

// A point inside the row, and one well outside it.
async function rowPoint(page: BrowserPage, inside: boolean) {
  const rect = await page.evaluate<{ x: number; y: number; width: number; height: number }>('(() => { const rect = document.querySelector("#host > *").getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })()');
  return inside ? { x: Math.round(rect.x + Math.min(60, rect.width / 2)), y: Math.round(rect.y + rect.height / 2) } : { x: 5, y: 400 };
}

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
      const ratio = contrast(drawn.ink[0]!, drawn.background!);
      assert.ok(ratio >= 4.5, `the ${theme.name} mark clears 4.5:1 on the surface it is drawn on (was ${ratio.toFixed(2)}:1)`);
      await page.evaluate('document.getElementById("theme").click(); true');
    }

    // The switch back to light: a mounted row follows Orca's theme both ways.
    const back = await page.waitFor(() => mark(page), (state) => state.ink[0] === "rgb(0, 0, 0)", "the ink to follow the light theme back", 8_000);
    assert.deepEqual(back.background, "rgb(244, 244, 245)", "still on the row's own surface");
    assert.ok(contrast(back.ink[0]!, back.background!) >= 4.5, "and still readable");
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
    assert.ok(contrast(hovered.ink[0]!, hovered.background!) >= 4.5, `the hovered mark reads (was white at 1.16:1, now ${contrast(hovered.ink[0]!, hovered.background!).toFixed(2)}:1)`);

    // Press: the row tints to the border colour (#ffffff) under the pointer.
    await pointer(page, "down", point.x, point.y);
    const pressed = await page.waitFor(() => mark(page), (state) => state.background === "rgb(255, 255, 255)", "the row's press tint", 8_000);
    assert.equal(pressed.background, "rgb(255, 255, 255)", "the pressed working row paints the border colour");
    assert.deepEqual(pressed.ink, ["rgb(0, 0, 0)"], "and the mark is black there too");
    assert.ok(contrast(pressed.ink[0]!, pressed.background!) >= 4.5, `the pressed mark reads (was white on white, now ${contrast(pressed.ink[0]!, pressed.background!).toFixed(2)}:1)`);

    // Release and leave: back to the card and its white ink.
    await pointer(page, "up", point.x, point.y);
    await pointer(page, "move", 5, 400);
    const back = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the row's resting card", 8_000);
    assert.deepEqual(back.ink, rest.ink, "the resting ink comes back with the resting card");
    assert.ok(contrast(back.ink[0]!, back.background!) >= 4.5, "and still reads");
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
    assert.ok(contrast(overridden.ink[0]!, overridden.background!) >= 4.5, `and reads (was white on white, now ${contrast(overridden.ink[0]!, overridden.background!).toFixed(2)}:1)`);

    // Taking the override away puts the root's card back, and the ink with it.
    await page.evaluate('document.body.style.removeProperty("--orca-card"); true');
    const restored = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the root's card to come back", 8_000);
    assert.deepEqual(restored.ink, ["rgb(255, 255, 255)"], "the root's dark card takes white again");
    assert.ok(contrast(restored.ink[0]!, restored.background!) >= 4.5, "and still reads");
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
    assert.ok(contrast(cleared.ink[0]!, cleared.background!) >= 4.5, `it reads (the root's card put white on it, ${contrast("rgb(255, 255, 255)", cleared.background!).toFixed(2)}:1)`);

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
    assert.ok(contrast(white.ink[0]!, white.background!) >= 4.5, `and reads (white on white was 1:1)`);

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
    assert.ok(contrast(seeThrough.ink[0]!, seeThrough.background!) >= 4.5, `and reads (the fallback card put white on white, 1:1)`);

    // The resting card is still the card's own ink once the tint comes back.
    await page.evaluate('document.body.style.removeProperty("--orca-muted"); document.body.style.removeProperty("--orca-background"); true');
    await pointer(page, "move", 5, 400);
    const back = await page.waitFor(() => mark(page), (state) => state.background === "rgb(80, 80, 80)", "the resting card", 8_000);
    assert.deepEqual(back.ink, ["rgb(255, 255, 255)"], "the dark card takes white again");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// The second line's parts in order, with one dot between each pair: a stage pill, a long
// chat title and an issue (review of #209: the separators were checked at 430px only,
// never with all three parts). The parts are the row's own text leaves, so a doubled
// or dangling dot shows as an extra or missing entry.
test("a stage pill, a long chat and an issue keep one dot between each pair at 320 and 430px", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress row parts checks", signal: t.signal }, async (page) => {
    for (const width of [320, 430]) {
      await viewport(page, width);
      const line = await page.waitFor(
        () =>
          page.evaluate<{ parts: string[]; issue: { left: number; right: number } | null; row: { right: number } | null }>(`(() => {
            const host = document.querySelector("#chat-host > *");
            if (!host) return { parts: [], issue: null, row: null };
            const leaves = [...host.querySelectorAll("*")].filter((node) => node.children.length === 0 && (node.textContent || "").trim());
            const from = leaves.findIndex((node) => node.textContent === "Build");
            const issueLeaf = leaves.find((node) => node.textContent === "#829");
            const to = issueLeaf ? leaves.indexOf(issueLeaf) : -1;
            const issueBox = issueLeaf ? issueLeaf.getBoundingClientRect() : null;
            return {
              parts: from >= 0 && to >= from ? leaves.slice(from, to + 1).map((node) => (node.textContent || "").trim()) : [],
              issue: issueBox ? { left: issueBox.left, right: issueBox.right } : null,
              row: { right: host.getBoundingClientRect().right },
            };
          })()`),
        (found) => found.issue !== null,
        `the stage, chat and issue line at ${width}px`,
        8_000,
      );
      assert.deepEqual(line.parts, ["Build", "·", CHAT_TITLE, "·", "#829"], `the line reads stage, dot, chat, dot, issue at ${width}px`);
      assert.ok(line.issue!.right <= line.row!.right + 1, `the issue stays inside the row at ${width}px (issue ${line.issue!.right.toFixed(1)}px, row ${line.row!.right.toFixed(1)}px)`);
    }
  });
  if (!ran) return t.skip("no Chrome installed");
});
