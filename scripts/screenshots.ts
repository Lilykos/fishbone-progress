// `npm run screenshots` (#247): photographs the real panel client in headless Chrome
// for the README and the Pages site. It mounts scripts/screenshots-fixture.tsx (the
// whole panel, a generic run folded by the real reducer) through the same harness the
// browser checks use, so no Orca window is touched, and writes three views, light and
// dark, to docs/screenshots/: the panel with its tasks (the hero), a question, and a
// task's story. Then the Open Graph card, og.png, from the light hero. The shots are
// lossless WebP (#256), encoded by libwebp's `cwebp`; the card stays PNG, which every
// link preview reads. Needs Chrome or Chromium (CHROME_PATH overrides where to find it),
// `cwebp` (CWEBP_PATH overrides it; `brew install webp`) and the network for the card's fonts.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, withBrowser, type BrowserPage } from "../test-support/browser.ts";

const fixture = fileURLToPath(new URL("./screenshots-fixture.tsx", import.meta.url));
const OUT = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
// Wide enough that the Tasks card keeps its filter tabs (All to Done) on one line;
// 2x keeps the text crisp on a retina README.
export const WIDTH = 500;
export const SCALE = 2;

export type Box = { x: number; y: number; width: number; height: number };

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

// The encoder this script runs: `CWEBP_PATH` names it, or libwebp's `cwebp` on PATH.
export function cwebpCommand(env: NodeJS.ProcessEnv = process.env): string {
  return env.CWEBP_PATH || "cwebp";
}

// Lossless and exact, as the shots are encoded: the arguments, built in one
// place so a check can pin them without encoding anything.
export function webpArgs(source: string, out: string): string[] {
  return ["-quiet", "-lossless", "-exact", "-z", "9", "-metadata", "none", source, "-o", out];
}

// Lossless and exact: the WebP decodes to the very pixels Chrome captured.
async function writeWebp(png: Buffer, path: string) {
  const work = await mkdtemp(join(tmpdir(), "fishbone-progress-shot-"));
  try {
    const source = join(work, "shot.png");
    await writeFile(source, png);
    execFileSync(cwebpCommand(), webpArgs(source, path), { stdio: "inherit" });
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

export const byText = (text: string) => `() => [...document.querySelectorAll("*")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim() === ${JSON.stringify(text)}))`;

// The clip a dialog is photographed in: the panel's width, from just above the
// dialog to just below it, never above the page.
export function dialogClip(dialog: Box): Box {
  return { x: 0, y: Math.max(0, Math.floor(dialog.y) - 2), width: WIDTH, height: Math.ceil(dialog.height) + 12 };
}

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
  await shoot(page, name, dialogClip(dialog));
  await closeDialog(page);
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

    // The hero: a healthy run, the Tasks card right under the header.
    await shoot(page, `panel-${theme}.webp`, { x: 0, y: 0, width: WIDTH, height: (await panelHeight(page)) + 12 });
    // A task's story: the one building, with its activity and agent.
    await shootDialog(page, byText("Task 05: Shipping options and dates"), `ticket-dialog-${theme}.webp`);

    // A question's own dialog, with its lettered options and the recommendation.
    await openScene(page, theme, "question");
    await settle(page);
    await shootDialog(page, byText("When a carrier gives no delivery date, what should the shipping step show?"), `question-${theme}.webp`);
  });
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
}

// The wave the Open Graph card's sea is cut by, across its width at a baseline.
export function ogWave(w: number, y: number): string {
  return `M0 ${y} C ${w * 0.14} ${y - 22}, ${w * 0.26} ${y - 18}, ${w * 0.4} ${y + 4} S ${w * 0.62} ${y + 22}, ${w * 0.76} ${y + 2} S ${w * 0.93} ${y - 18}, ${w} ${y - 6}`;
}

// The Open Graph card, 1200x630: the fishbone lockup and the light hero rising out of
// the sea, as on the catalog cover. The page loads its fonts from Google Fonts.
async function shootOgCard() {
  const ROOT = fileURLToPath(new URL("../", import.meta.url));
  const work = await mkdtemp(join(tmpdir(), "fishbone-progress-og-"));
  try {
    const html = join(work, "og.html");
    await writeFile(
      html,
      `<!doctype html><html><head><meta charset="utf-8">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800&display=swap">
      <style>
        * { box-sizing: border-box; margin: 0; }
        html, body { width: 1200px; height: 630px; overflow: hidden; background: #eef3f2; -webkit-font-smoothing: antialiased; }
        .sig { position: absolute; left: 68px; top: 92px; height: 96px; }
        .frame { position: absolute; left: 700px; top: 52px; width: 430px; height: 600px; overflow: hidden; border-radius: 18px; background: #fff;
          box-shadow: 0 0 0 1px rgba(17, 19, 28, .08), 0 30px 80px rgba(17, 19, 28, .22); }
        .frame img { display: block; width: 430px; }
        .sea { position: absolute; left: 0; bottom: 0; width: 1200px; height: 230px; z-index: 2; }
        .line { position: absolute; z-index: 3; left: 72px; bottom: 56px; width: 640px; color: #f3f7f6;
          font-family: "Bricolage Grotesque", sans-serif; font-variation-settings: "opsz" 72; font-weight: 700; font-size: 46px; line-height: 1.06; letter-spacing: -0.015em; }
      </style></head><body>
      <img class="sig" src="file://${join(ROOT, "docs/wordmark.svg")}" alt="">
      <div class="frame"><img src="file://${join(OUT, "panel-light.webp")}" alt=""></div>
      <svg class="sea" viewBox="0 0 1200 230" aria-hidden="true"><path d="${ogWave(1200, 34)} V 230 H 0 Z" fill="#0e1a20"/><path d="${ogWave(1200, 34)}" fill="none" stroke="#2a7f6b" stroke-width="16"/></svg>
      <p class="line">A live progress dashboard<br>for every worktree</p>
      </body></html>`,
    );
    const ran = await withBrowser({ fixture, title: "fishbone Progress screenshots" }, async (browser) => {
      await browser.setViewport(1200, 630, 1);
      const loaded = browser.cdp.once("Page.loadEventFired");
      await browser.cdp.send("Page.navigate", { url: `file://${html}` });
      await loaded;
      const fonts = await browser.evaluate<boolean>(`document.fonts.load('700 46px "Bricolage Grotesque"').then(() => document.fonts.ready)
        .then(() => Promise.all([...document.images].map((img) => img.decode()))).then(() => document.fonts.check('700 46px "Bricolage Grotesque"'))`);
      if (!fonts) throw new Error("og.png: the fonts did not load (this step needs the network)");
      await sleep(400);
      await shoot(browser, "og.png", { x: 0, y: 0, width: 1200, height: 630 });
    });
    if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// Run as a script it shoots; imported by a check it only lends its pure pieces
// (#307), as scripts/verify.mjs and server/cli.ts guard their own entries.
function isMain(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  await mkdir(OUT, { recursive: true });
  for (const theme of ["dark", "light"] as const) await shootTheme(theme);
  await shootOgCard();
}
