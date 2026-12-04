// `npm run screenshots` (#247): photographs the real panel client in headless Chrome
// for the README and the Pages site. It mounts scripts/screenshots-fixture.tsx (the
// whole panel, a generic run folded by the real reducer) through the same harness the
// browser checks use, so no Orca window is touched, and writes them to docs/screenshots/,
// then the Pages site's Open Graph card from docs/index.html. The shots are lossless
// WebP (#256: a third of the PNG bytes, the same pixels), encoded by libwebp's `cwebp`;
// the card stays PNG, which every link preview reads. #249 adds the guide's
// shots: the gear menu, Browse runs, the rows close up, a deliverable preview, the
// search, the setup card and the composer pill.
// Needs Chrome or Chromium (CHROME_PATH overrides where to find it) and `cwebp`
// (CWEBP_PATH overrides it; `brew install webp` or `apt install webp`).
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
  const png = Buffer.from(result.data, "base64");
  if (name.endsWith(".webp")) await writeWebp(png, path);
  else await writeFile(path, png);
  console.log(`wrote ${path}`);
}

// Lossless and exact: the WebP decodes to the very pixels Chrome captured.
async function writeWebp(png: Buffer, path: string) {
  const work = await mkdtemp(join(tmpdir(), "fishbone-progress-shot-"));
  try {
    const source = join(work, "shot.png");
    await writeFile(source, png);
    execFileSync(process.env.CWEBP_PATH || "cwebp", ["-quiet", "-lossless", "-exact", "-z", "9", "-metadata", "none", source, "-o", path], { stdio: "inherit" });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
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

// The first element whose own text starts with this, for labels that carry a count.
const byTextStart = (text: string) => `() => [...document.querySelectorAll("*")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim().startsWith(${JSON.stringify(text)})))`;

async function clickOn(page: BrowserPage, find: string, label: string) {
  const target = await box(page, find);
  if (!target) throw new Error(`Nothing to click for ${label}`);
  await page.click(target.x + Math.min(40, target.width / 2), target.y + target.height / 2);
}

// The bottom edge of everything drawn inside a node, in page coordinates.
function bottomOf(page: BrowserPage, find: string) {
  return page.evaluate<number>(`(() => {
    const node = (${find})();
    let bottom = 0;
    for (const child of [node, ...node.querySelectorAll("*")]) { const r = child.getBoundingClientRect(); if (r.width && r.height) bottom = Math.max(bottom, r.bottom + scrollY); }
    return Math.ceil(bottom);
  })()`);
}

// The topmost dialog's own box: a preview stacks over the ticket's dialog.
function topDialog(page: BrowserPage) {
  return page.evaluate<Box>(`(() => {
    const nodes = [...document.querySelectorAll("[role='dialog']")];
    const node = nodes[nodes.length - 1];
    let top = Infinity, bottom = 0;
    for (const child of node.querySelectorAll("*")) { const r = child.getBoundingClientRect(); if (r.width > 200 && r.height) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); } }
    return { x: 0, y: top + scrollY, width: innerWidth, height: bottom - top };
  })()`);
}

// #249: the shots the guide needs beyond the panel and its dialogs.
async function shootGuide(page: BrowserPage, theme: "dark" | "light") {
  // The gear menu, open over the header.
  await clickOn(page, `() => document.querySelector("[aria-label='fishbone Progress menu']")`, "the gear");
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[role='menu']"))`), Boolean, "the gear menu");
  await sleep(500);
  const menuBottom = await bottomOf(page, `() => document.querySelector("[role='menu']")`);
  await shoot(page, `gear-${theme}.webp`, { x: 0, y: 0, width: WIDTH, height: menuBottom + 16 });
  // Browse runs, from the same menu: the list of this worktree's runs.
  await shootDialog(page, byText("Browse runs"), `runs-${theme}.webp`);

  // A close-up of the ticket rows: the done fold, the review, the build, Quiet and Blocked.
  const tasks = await box(page, byText("Tasks"));
  // Down to the line above Task 08: the rows from the done fold to the blocked one.
  const next = await box(page, byText("Task 08: Order confirmation email"));
  if (!tasks || !next) throw new Error("No Tasks card to photograph");
  const rowsTop = Math.floor(tasks.y) - 10;
  const rowsBottom = Math.floor(next.y) - 13;
  await shoot(page, `rows-${theme}.webp`, { x: 0, y: rowsTop, width: WIDTH, height: rowsBottom - rowsTop });

  // A finished ticket's report, previewed: the Done tab, Task 01, its Deliverables, D1.
  await clickOn(page, `() => document.querySelector("[role='tab'][aria-label^='Done'], [role='tab'][id$='-done']") ?? (${byText("Done")})()`, "the Done tab");
  await sleep(500);
  await clickOn(page, byText("Task 01: Audit the current checkout flow"), "Task 01");
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[role='dialog']"))`), Boolean, "Task 01's dialog");
  await sleep(700);
  await clickOn(page, `() => [...document.querySelectorAll("[role='dialog'] [role='tab']")].find((tab) => /Deliverables/.test(tab.textContent))`, "the Deliverables tab");
  await sleep(500);
  await clickOn(page, `() => [...document.querySelectorAll("[role='dialog'] *")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim().startsWith("Checkout audit")))`, "D1");
  await page.waitFor(() => page.evaluate<boolean>(`document.querySelectorAll("[role='dialog']").length > 1 || Boolean([...document.querySelectorAll("[role='dialog'] h1, [role='dialog'] table")].length)`), Boolean, "the preview");
  await sleep(1200);
  const preview = await topDialog(page);
  // From the dialog's own top edge: above it is the ticket's dialog it stacks over.
  await shoot(page, `preview-${theme}.webp`, { x: 0, y: Math.floor(preview.y), width: WIDTH, height: Math.ceil(preview.height) + 10 });
  await page.reload();
  await page.evaluate(`location.hash = "theme=${theme}"`);
  await settle(page);

  // The search narrowing the list: "pay" finds the payment step and the wallet buttons.
  const search = await box(page, `() => document.querySelector("input[placeholder='Search…']")`);
  if (!search) throw new Error("No search field");
  await page.click(search.x + search.width / 2, search.y + search.height / 2);
  await page.cdp.send("Input.insertText", { text: "pay" });
  await sleep(700);
  const card = await box(page, byText("Tasks"));
  const listBottom = await panelHeight(page);
  await shoot(page, `filters-${theme}.webp`, { x: 0, y: Math.floor(card!.y) - 10, width: WIDTH, height: listBottom - Math.floor(card!.y) + 22 });
}

// #249: a scene is a different worker answer, read once at load, so it reloads the
// page. A reload drops the fragment, so the theme is set again after it.
async function openScene(page: BrowserPage, theme: "dark" | "light", scene: string) {
  await page.evaluate(`sessionStorage.setItem("scene", "${scene}")`);
  await page.reload();
  await page.evaluate(`location.hash = "theme=${theme}"`);
}

async function shootTheme(theme: "dark" | "light") {
  const ran = await withBrowser({ fixture, title: "fishbone Progress screenshots", width: WIDTH, height: 1400 }, async (page) => {
    await page.setViewport(WIDTH, 1400, SCALE);
    // A fixed zone, so the fixture's fixed clock reads the same times on every machine.
    await page.cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    await page.evaluate(`location.hash = "theme=${theme}"`);
    await settle(page);
    const height = await panelHeight(page);
    const panel = { x: 0, y: 0, width: WIDTH, height: height + 12 };

    // The panel mid-run, and once more with the bar's tooltip open over the task in review.
    await shoot(page, `panel-${theme}.webp`, panel);
    await hoverSegment(page, "T04");
    await shoot(page, `panel-tooltip-${theme}.webp`, panel);
    await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: WIDTH - 4, y: height + 6 });
    await sleep(300);

    // The question's own dialog, with its lettered options and the recommendation.
    await shootDialog(page, byText("When a carrier gives no delivery date, what should the shipping step show?"), `question-${theme}.webp`);
    // A ticket's dialog: the one building, with its question, activity and agent.
    await shootDialog(page, byText("Task 05: Shipping options and dates"), `ticket-dialog-${theme}.webp`);
    await shootGuide(page, theme);

    // A worktree with no run yet, and the setup card with its Install buttons.
    await openScene(page, theme, "setup");
    await page.waitFor(() => page.evaluate<boolean>(`Boolean(${byText("Install skill")}())`), Boolean, "the setup card", 15_000);
    await sleep(1200);
    await shoot(page, `setup-${theme}.webp`, { x: 0, y: 0, width: WIDTH, height: (await panelHeight(page)) + 12 });

    // The composer pill strip above the panel, and its popover once pressed.
    await openScene(page, theme, "pill");
    await settle(page);
    const pill = await box(page, byTextStart("1Q"));
    if (!pill) throw new Error("No composer pill");
    // The strip and the run's title under it, so the pill reads as part of the panel.
    await shoot(page, `pill-${theme}.webp`, { x: 0, y: 0, width: WIDTH, height: Math.ceil(pill.y + pill.height) + 120 });
    await clickOn(page, byTextStart("1Q"), "the pill");
    await page.waitFor(() => page.evaluate<boolean>(`Boolean(${byText("fishbone Progress needs you")}())`), Boolean, "the pill's popover");
    await sleep(900);
    // The popover's card, from its title to its Open fishbone Progress button.
    const title = await box(page, byText("fishbone Progress needs you"));
    const open = await box(page, `() => [...document.querySelectorAll("[role='dialog'] *")].reverse().find((node) => node.textContent.trim() === "Open fishbone Progress" && node.getBoundingClientRect().height > 30)`);
    if (!title || !open) throw new Error("No popover to photograph");
    const top = Math.floor(title.y) - 30;
    await shoot(page, `pill-popover-${theme}.webp`, { x: 0, y: top, width: WIDTH, height: Math.ceil(open.y + open.height) + 22 - top });
  });
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
}

// The Open Graph card for the Pages site: docs/index.html's hero, dark, at 1200x630.
// The page loads its fonts from Google Fonts, so this step needs the network.
async function shootOgCard() {
  const page = fileURLToPath(new URL("../docs/index.html", import.meta.url));
  const ran = await withBrowser({ fixture, title: "fishbone Progress screenshots" }, async (browser) => {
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
      style.textContent = ".site-head, .skip, .lede, .hero-actions, .run-head, .legend { display: none !important; }" +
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
