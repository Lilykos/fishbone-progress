// #207: the run header in a real browser, on Orca's light palette and its dark one, at
// 220, 320, 360 and 430px, in a running run and a finished one, and on the owner's own Orca theme (#245). The header is the whole
// mounted panel's top (the lockup of the 37px logo, the fishbone wordmark and the gear; the title
// and workspace name under it; dated lines, Worked/Left or Took, the Done fold row), so what the
// check measures is what the panel draws.
// Set ORCA_HEADER_SHOTS to a folder to save a screenshot of each state, theme and width.
// The states: running (Worked and Left), early (Worked alone, no forecast yet), finished (Took alone).
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-header-fixture.tsx", import.meta.url));
const TITLE = "Rebuild the signed-URL export flow with retries, an audit trail, a migration for the staging copies and the reviewers notes";
const WORKSPACE_NAME = "a-very-long-worktree-name-for-the-header-visual-check-branch";
const STATES = ["running", "early", "finished"] as const;
// "orca" is the owner's own dark theme (#245; see the fixture).
const THEMES = ["light", "dark", "orca"] as const;
const WIDTHS = [220, 320, 360, 430];

type Measure = {
  scrollWidth: number;
  clientWidth: number;
  logo: { width: number; height: number; drawn: boolean; visible: boolean; top: number; bottom: number; right: number };
  wordmark: { found: boolean; top: number; left: number; right: number; height: number; expectedHeight: number; name: string; faded: string };
  title: { text: string; color: string; expected: string; coversGear: boolean; right: number; top: number; gearLeft: number };
  identity: { text: string; height: number; color: string; expected: string; right: number; panelRight: number };
  gear: { found: boolean; left: number; right: number; top: number; bottom: number; onTop: boolean };
  dates: Array<{ label: string; labelWidth: number; labelRight: number; valueLeft: number }>;
  pair: Array<{ label: string; left: number; right: number; scrollWidth: number; clientWidth: number }>;
  took: number;
  chips: Array<{ id: string; left: number; right: number; top: number; width: number; height: number; scrollWidth: number; clientWidth: number; rowRight: number }>;
  tiles: Array<{ id: string; left: number; right: number; scrollWidth: number; clientWidth: number }>;
};

// The deepest element whose own text is exactly `text`: a label or a value as it is drawn.
const deepest = (text: string) => `[...document.querySelectorAll("*")].filter((node) => node.textContent.trim() === ${JSON.stringify(text)} && ![...node.children].some((child) => child.textContent.trim() === ${JSON.stringify(text)}))`;

function measure(page: BrowserPage) {
  return page.evaluate<Measure>(`(() => {
    const rect = (node) => node.getBoundingClientRect();
    const first = (list) => list[0] || null;
    const probe = (variable) => {
      const node = document.createElement("div");
      node.style.color = "var(" + variable + ")";
      document.body.append(node);
      const color = getComputedStyle(node).color;
      node.remove();
      return color;
    };
    // #302: in the lockup the logo is decorative (no announcement); find its wrapper by
    // the svg's 512 viewBox — the wordmark's is 225.6 wide, so this is unambiguous.
    const logo = ([...document.querySelectorAll("svg")].find((node) => node.getAttribute("viewBox") === "0 0 512 512") || null)?.parentElement;
    const wordmark = document.querySelector('[role="img"][aria-label="fishbone Progress"]');
    const gear = document.querySelector('[aria-label="fishbone Progress menu"]');
    const title = first(${deepest(TITLE)});
    const identity = first(${deepest(WORKSPACE_NAME)});
    const panel = document.getElementById("root");
    const logoBox = rect(logo);
    const svg = logo.querySelector("svg");
    const logoCenter = document.elementFromPoint(logoBox.left + logoBox.width / 2, logoBox.top + logoBox.height / 2);
    const titleBox = rect(title);
    const gearBox = rect(gear);
    const overlap = !(titleBox.left >= gearBox.right || titleBox.right <= gearBox.left || titleBox.top >= gearBox.bottom || titleBox.bottom <= gearBox.top);
    // The header holds the lockup's row, the title line under it and the dated lines;
    // the Worked, Left or Took facts are the progress bar's row, beside its text.
    const header = logo.parentElement.parentElement.parentElement;
    const markBox = wordmark ? rect(wordmark) : null;
    const viewBox = wordmark ? wordmark.querySelector("svg").getAttribute("viewBox").split(" ").map(Number) : [0, 0, 0, 0];
    // The wordmark's two paths: "fishbone" (faded) first, then the app name.
    const paths = wordmark ? [...wordmark.querySelectorAll("path")] : [];
    const gearHit = document.elementFromPoint(gearBox.left + gearBox.width / 2, gearBox.top + gearBox.height / 2);
    const dateLabels = [...header.querySelectorAll("*")].filter((node) => ["Started", "Finished", "Updated"].includes(node.textContent.trim()) && ![...node.children].some((child) => ["Started", "Finished", "Updated"].includes(child.textContent.trim())));
    const dateRows = dateLabels.map((label) => {
      const value = label.nextElementSibling;
      const labelBox = rect(label);
      return { label: label.textContent.trim(), labelWidth: labelBox.width, labelRight: labelBox.right, valueLeft: value ? rect(value).left : -1 };
    });
    const bar = document.querySelector('[role="progressbar"]:not([aria-valuemax])');
    // The bar sits in its own box, with its hover targets (#237), so the facts row is one level further up.
    const pairBox = bar ? bar.parentElement.parentElement.firstElementChild.lastElementChild : null;
    const pairRows = pairBox ? [...pairBox.children].map((fact) => {
      const box = rect(fact);
      return { label: fact.textContent.trim(), left: box.left, right: box.right, scrollWidth: fact.scrollWidth, clientWidth: fact.clientWidth };
    }) : [];
    const took = [...document.querySelectorAll("*")].filter((node) => node.textContent.trim() === "Took" && ![...node.children].some((child) => child.textContent.trim() === "Took")).length;
    // #255: the rows draw no points chip any more, so any left on the panel (outside a dialog) is a regression; the stat tiles.
    const chips = [...document.querySelectorAll('[data-testid^="points-chip-"]')].filter((chip) => !chip.closest('[role="dialog"]')).map((chip) => ({ id: chip.getAttribute("data-testid") }));
    const tiles = [...document.querySelectorAll('[data-testid^="stat-tile-"]')].map((tile) => {
      const box = rect(tile);
      return { id: tile.getAttribute("data-testid"), left: box.left, right: box.right, scrollWidth: tile.scrollWidth, clientWidth: tile.clientWidth };
    });
    return {
      chips,
      tiles,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      logo: { width: logoBox.width, height: logoBox.height, drawn: Boolean(svg && rect(svg).width > 0 && rect(svg).height > 0), visible: Boolean(logoCenter && logo.contains(logoCenter)), top: logoBox.top, bottom: logoBox.bottom, right: logoBox.right },
      wordmark: markBox
        ? { found: true, top: markBox.top, left: markBox.left, right: markBox.right, height: markBox.height, expectedHeight: (logoBox.height * viewBox[3]) / 100, name: getComputedStyle(paths[1]).fill, faded: getComputedStyle(paths[0]).fill }
        : { found: false, top: 0, left: 0, right: 0, height: 0, expectedHeight: 0, name: "", faded: "" },
      title: { text: (title ? title.textContent : "").trim(), color: title ? getComputedStyle(title).color : "", expected: probe("--orca-foreground"), coversGear: overlap, right: titleBox.right, top: titleBox.top, gearLeft: gearBox.left },
      identity: { text: (identity ? identity.textContent : "").trim(), height: identity ? rect(identity).height : 0, color: identity ? getComputedStyle(identity).color : "", expected: probe("--orca-muted-foreground"), right: identity ? rect(identity).right : 0, panelRight: panel.getBoundingClientRect().right },
      gear: { found: Boolean(gear), left: gearBox.left, right: gearBox.right, top: gearBox.top, bottom: gearBox.bottom, onTop: Boolean(gearHit && gear.contains(gearHit)) },
      dates: dateRows,
      pair: pairRows,
      took,
    };
  })()`);
}

test("the run header holds on the light and dark palettes at 220, 320, 360 and 430px, running and finished", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const shots = process.env.ORCA_HEADER_SHOTS;
  const ran = await withBrowser({ fixture, title: "Progress header checks", signal: t.signal }, async (page) => {
    const origin = await page.evaluate<string>("location.origin");
    for (const state of STATES) {
      // The fragment is read when the fixture loads, so reload the page with it.
      await page.cdp.send("Page.navigate", { url: `${origin}/#state=${state}` });
      await page.waitFor(() => page.evaluate<string>("location.hash"), (hash) => hash === `#state=${state}`, `the ${state} fragment to apply`, { timeout: 8_000 });
      await page.cdp.send("Page.reload", { ignoreCache: true });
      await page.waitFor(() => page.evaluate<boolean>(`document.body.innerText.includes(${JSON.stringify(TITLE)}) && Boolean(document.querySelector('[aria-label="fishbone Progress menu"]'))`), Boolean, `the ${state} header to mount`, 10_000);

      for (const theme of THEMES) {
        await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme === "light" ? "" : theme)}; true`);
        for (const width of WIDTHS) {
          const tag = `${state} ${theme} ${width}px`;
          await page.setViewport(width, 900);
          const m = await page.waitFor(
            () => measure(page),
            (drawn) => drawn.clientWidth === width && drawn.title.text === TITLE && drawn.pair.length >= 1 && drawn.pair.every((fact) => /^(Worked|Took|Left)\b/.test(fact.label)),
            `${tag} to lay out`,
            { timeout: 10_000 },
          );

          assert.ok(m.scrollWidth <= m.clientWidth, `${tag}: nothing overflows the page (${m.scrollWidth} > ${m.clientWidth})`);
          assert.ok(Math.abs(m.logo.width - 37) < 0.5 && Math.abs(m.logo.height - 37) < 0.5, `${tag}: the logo is 37px (${m.logo.width}x${m.logo.height})`);
          assert.ok(m.logo.drawn, `${tag}: the logo's SVG is drawn with a box`);
          assert.ok(m.logo.visible, `${tag}: the logo is what is on top at its centre, not hidden behind another element`);
          // The lockup: the wordmark 10px right of the logo, tops aligned, 37 x (viewBox height / 100) tall,
          // so the name's baseline meets the logo's bottom and only descenders hang below it.
          assert.ok(m.wordmark.found, `${tag}: the wordmark is drawn`);
          assert.ok(Math.abs(m.wordmark.top - m.logo.top) < 0.5, `${tag}: the wordmark's top is the logo's top (${m.wordmark.top} vs ${m.logo.top})`);
          assert.ok(Math.abs(m.wordmark.left - m.logo.right - 10) < 0.5, `${tag}: 10px between the logo and the wordmark (${m.wordmark.left - m.logo.right})`);
          assert.ok(Math.abs(m.wordmark.height - m.wordmark.expectedHeight) < 0.5, `${tag}: the wordmark is 37 x viewBox height / 100 tall (${m.wordmark.height} vs ${m.wordmark.expectedHeight})`);
          assert.equal(m.wordmark.name, m.title.expected, `${tag}: the app name is painted in the palette's foreground`);
          assert.equal(m.wordmark.faded, m.identity.expected, `${tag}: fishbone is painted in the palette's muted foreground`);
          assert.ok(m.gear.found, `${tag}: the gear is drawn`);
          assert.ok(m.gear.left >= m.wordmark.right && m.gear.right <= m.clientWidth, `${tag}: the gear is in view, right of the wordmark (${m.gear.left}..${m.gear.right})`);
          assert.ok(m.gear.onTop, `${tag}: a press at the gear's centre lands on the gear`);
          assert.ok(m.gear.top >= m.logo.top - 0.5 && m.gear.bottom <= m.logo.bottom + 0.5, `${tag}: the gear sits in the lockup's row`);
          assert.equal(m.title.coversGear, false, `${tag}: the title does not cover the gear`);
          assert.ok(m.title.top >= m.logo.bottom, `${tag}: the title is on the line under the lockup, not beside the logo (${m.title.top} < ${m.logo.bottom})`);
          assert.equal(m.title.color, m.title.expected, `${tag}: the title is the light/dark palette's foreground`);
          assert.ok(m.identity.right <= m.identity.panelRight + 1, `${tag}: the long workspace name wraps inside the panel`);
          assert.equal(m.identity.color, m.identity.expected, `${tag}: the workspace name is the palette's faded colour`);
          assert.ok(m.dates.length >= 2, `${tag}: the dated lines are drawn (${m.dates.length})`);
          const lefts = new Set(m.dates.map((row) => Math.round(row.valueLeft)));
          assert.equal(lefts.size, 1, `${tag}: Started, Finished and Updated start their dates at one x (${JSON.stringify(m.dates)})`);
          for (const row of m.dates) assert.ok(Math.abs(row.labelWidth - 60) < 1, `${tag}: the ${row.label} label keeps the 60px column (${row.labelWidth})`);
          assert.ok(m.pair.length >= 1, `${tag}: Worked or Took is drawn`);
          for (const fact of m.pair) {
            assert.ok(fact.left >= -0.5 && fact.right <= m.clientWidth + 0.5, `${tag}: ${fact.label} is inside the page (${fact.left}..${fact.right} of ${m.clientWidth})`);
            assert.ok(fact.scrollWidth <= fact.clientWidth + 1, `${tag}: ${fact.label} is not clipped (${fact.scrollWidth} > ${fact.clientWidth})`);
          }
          const header = m.pair.map((fact) => fact.label.split(" ")[0]);
          const expected = state === "finished" ? ["Took"] : state === "early" ? ["Worked"] : ["Worked", "Left"];
          assert.deepEqual(header, expected, `${tag}: the header's time facts name what the run did (#231: Left only once the forecast exists)`);
          // The Done fold row keeps its Took total on a narrow pane too (#218; browser-done-row.test.ts).
          if (state !== "finished") assert.ok(m.took >= 1, `${tag}: the Done fold row shows Took at every width`);

          // #255: no points chip on any row, nor on the Done fold row.
          assert.deepEqual(m.chips, [], `${tag}: no points chip is drawn on the panel (${JSON.stringify(m.chips)})`);
          // The stat tiles: in the page and unclipped, whether they fit one row or wrap to two.
          assert.deepEqual(m.tiles.map((tile) => tile.id), state === "finished" ? ["stat-tile-done", "stat-tile-took"] : state === "early" ? ["stat-tile-done", "stat-tile-worked"] : ["stat-tile-done", "stat-tile-worked", "stat-tile-left"], `${tag}: the tiles, in order`);
          for (const tile of m.tiles) {
            assert.ok(tile.left >= 11.5 && tile.right <= m.clientWidth - 11.5, `${tag}: ${tile.id} is inside the section's padding (${tile.left}..${tile.right})`);
            assert.ok(tile.scrollWidth <= tile.clientWidth + 1, `${tag}: ${tile.id} is not clipped`);
          }

          if (shots) {
            await mkdir(shots, { recursive: true });
            const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
            await writeFile(join(shots, `${state}-${theme}-${width}.png`), Buffer.from(data, "base64"));
          }
        }
      }
      await page.evaluate(`document.documentElement.dataset.theme = ""; true`);
    }
  });
  if (!ran) t.skip("Chrome/Chromium is not installed; the header's light/dark and narrow-width checks were skipped.");
});
