// `npm run screenshots` (#247): photographs the real panel client in headless Chrome
// for the README and the Pages site. It mounts scripts/screenshots-fixture.tsx (the
// whole panel, a generic run folded by the real reducer) through the same harness the
// browser checks use, so no Orca window is touched, and writes PNGs to docs/screenshots/,
// then the Pages site's Open Graph card from docs/index.html.
// Needs Chrome or Chromium (CHROME_PATH overrides where to find it).
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, withBrowser, type BrowserPage } from "../test-support/browser.ts";

const fixture = fileURLToPath(new URL("./screenshots-fixture.tsx", import.meta.url));
const OUT = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
// Wide enough that the Tasks card keeps its filter tabs (All to Done) on one line;
// 2x keeps the text crisp on a retina README.
const WIDTH = 500;
const SCALE = 2;

type Box = { x: number; y: number; width: number; height: number };

async function shoot(page: BrowserPage, name: string, clip: Box) {
  const result = (await page.cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { ...clip, scale: 1 },
  })) as { data: string };
  const path = join(OUT, name);
  await writeFile(path, Buffer.from(result.data, "base64"));
  console.log(`wrote ${path}`);
}

// The box of the first element a script finds, in page coordinates.
function box(page: BrowserPage, find: string) {
  return page.evaluate<Box | null>(`(() => {
    const node = (${find})();
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  })()`);
}

const byText = (text: string) => `() => [...document.querySelectorAll("*")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim() === ${JSON.stringify(text)}))`;

// The panel's own height: the bottom of the last thing drawn inside #root.
async function panelHeight(page: BrowserPage) {
  return page.evaluate<number>(`(() => {
    let bottom = 0;
    for (const node of document.querySelectorAll("#root *")) {
      const r = node.getBoundingClientRect();
      if (r.width && r.height) bottom = Math.max(bottom, r.bottom + scrollY);
    }
    return Math.ceil(bottom);
  })()`);
}

async function settle(page: BrowserPage) {
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(${byText("Tasks")}())`), Boolean, "the Tasks card", 15_000);
  // Agent marks and icons arrive over a second poll; let them land.
  await sleep(1500);
}

async function hoverSegment(page: BrowserPage, id: string) {
  const seg = await box(page, `() => document.querySelector("[data-testid^='progress-segment-${id}-']")`);
  if (!seg) throw new Error(`No bar segment for ${id}`);
  await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: seg.x + seg.width / 2, y: seg.y + seg.height / 2 });
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[data-testid='bar-tooltip']"))`), Boolean, "the bar tooltip");
  await sleep(300);
}

async function closeDialog(page: BrowserPage) {
  // The dialog's own close button: Escape would do too, but a click is what a person makes.
  const close = await box(page, `() => document.querySelector("[role='dialog'] [aria-label='Close']")`);
  if (close) await page.click(close.x + close.width / 2, close.y + close.height / 2);
  else await page.press("Escape");
  await page.waitFor(() => page.evaluate<boolean>(`!document.querySelector("[role='dialog']")`), Boolean, "the dialog to close");
  await sleep(300);
}

// Opens a dialog by clicking the element a script finds, and photographs the panel with it open.
async function shootDialog(page: BrowserPage, find: string, name: string) {
  const target = await box(page, find);
  if (!target) throw new Error(`Nothing to click for ${name}`);
  await page.click(target.x + Math.min(40, target.width / 2), target.y + target.height / 2);
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[role='dialog']"))`), Boolean, `the dialog for ${name}`);
  await sleep(900);
  // The dialog alone: it rises from the bottom of the panel, so crop to its own box.
  const dialog = await page.evaluate<Box>(`(() => {
    const node = document.querySelector("[role='dialog']");
    let top = Infinity, bottom = 0;
    for (const child of node.querySelectorAll("*")) { const r = child.getBoundingClientRect(); if (r.width > 200 && r.height) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); } }
    return { x: 0, y: top, width: innerWidth, height: bottom - top };
  })()`);
  await shoot(page, name, { x: 0, y: Math.max(0, Math.floor(dialog.y) - 2), width: WIDTH, height: Math.ceil(dialog.height) + 12 });
  await closeDialog(page);
}

async function shootTheme(theme: "dark" | "light") {
  const ran = await withBrowser({ fixture, title: "Progress screenshots", width: WIDTH, height: 1400 }, async (page) => {
    await page.setViewport(WIDTH, 1400, SCALE);
    // A fixed zone, so the fixture's fixed clock reads the same times on every machine.
    await page.cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    await page.evaluate(`location.hash = "theme=${theme}"`);
    await settle(page);
    const height = await panelHeight(page);
    const panel = { x: 0, y: 0, width: WIDTH, height: height + 12 };

    // The panel mid-run, and once more with the bar's tooltip open over the task in review.
    await shoot(page, `panel-${theme}.png`, panel);
    await hoverSegment(page, "T04");
    await shoot(page, `panel-tooltip-${theme}.png`, panel);
    await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: WIDTH - 4, y: height + 6 });
    await sleep(300);

    // The question's own dialog, with its lettered options and the recommendation.
    await shootDialog(page, byText("When a carrier gives no delivery date, what should the shipping step show?"), `question-${theme}.png`);
    // A ticket's dialog: the one building, with its question, activity and agent.
    await shootDialog(page, byText("Task 05: Shipping options and dates"), `ticket-dialog-${theme}.png`);
  });
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
}

// The Open Graph card for the Pages site: docs/index.html's hero, dark, at 1200x630.
// The page loads its fonts from Google Fonts, so this step needs the network.
async function shootOgCard() {
  const page = fileURLToPath(new URL("../docs/index.html", import.meta.url));
  const ran = await withBrowser({ fixture, title: "Progress screenshots" }, async (browser) => {
    await browser.setViewport(1200, 630, 1);
    await browser.cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "reduce" }],
    });
    const loaded = browser.cdp.once("Page.loadEventFired");
    await browser.cdp.send("Page.navigate", { url: `file://${page}` });
    await loaded;
    // The card is the hero alone: no navigation, no button, the mark beside the headline.
    await browser.evaluate(`(() => {
      const style = document.createElement("style");
      style.textContent = ".top, .lede, .hero-actions, .run-head, .legend { display: none !important; }" +
        " .hero { grid-template-columns: 1fr auto !important; align-items: center !important; padding-top: 64px !important; column-gap: 40px !important; }" +
        " .hero-mark { grid-column: 2 !important; grid-row: 1 !important; width: 300px !important; margin: 0 !important; }" +
        " .hero-copy { grid-column: 1 !important; grid-row: 1 !important; }" +
        " .hero h1 { font-size: 84px !important; max-width: 13ch !important; }" +
        " .run { margin-top: 48px !important; }";
      document.head.append(style);
      return true;
    })()`);
    await browser.evaluate("document.fonts.ready.then(() => true)");
    await sleep(800);
    await shoot(browser, "og.png", { x: 0, y: 0, width: 1200, height: 630 });
  });
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
}

await mkdir(OUT, { recursive: true });
for (const theme of ["dark", "light"] as const) await shootTheme(theme);
await shootOgCard();
