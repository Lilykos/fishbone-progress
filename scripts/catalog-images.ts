// `npm run catalog-images` (#258): the cover and six screenshots Orca's plugin catalog
// shows for fishbone Progress, named in orca-plugin.json. Each is a 1600x1000 poster composed
// from the real panel shots in docs/screenshots/ (run `npm run screenshots` first when
// the panel changes) on the site's backdrop: a pale sky over ink water, cut by a
// wave in the logo's tile green (#2a7f6b), with the panel rising out of it. The cover
// and each poster's signature are docs/wordmark.svg and docs/wordmark-dark.svg.
// The one view docs/screenshots/ lacks, a ticket's deliverables with both review
// states, is photographed here from the screenshot fixture's `reviews` scene (fake
// data only). The posters are HTML, rendered by the same headless Chrome harness the
// browser checks use (temp profile, mock keychain), and encoded to WebP by `cwebp`.
// Fonts come from the Google Fonts stylesheet the Pages site uses, so this needs the
// network. Not part of `npm run verify`: it only regenerates docs/catalog/.
// Needs Chrome or Chromium (CHROME_PATH) and `cwebp` (CWEBP_PATH).
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, withBrowser, type BrowserPage } from "../test-support/browser.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const fixture = join(ROOT, "scripts/screenshots-fixture.tsx");
const SHOTS = join(ROOT, "docs/screenshots");
const OUT = join(ROOT, "docs/catalog");
const W = 1600;
const H = 1000;
// Orca's limits (stablyai/orca docs/reference/plugin-manifest.md) and the repo's own budget.
const COVER_MAX = 1024 * 1024;
const SHOT_MAX = 1536 * 1024;
const DIR_BUDGET = 2.5 * 1024 * 1024;

type Box = { x: number; y: number; width: number; height: number };

// ---- The one extra view: Task 03's Deliverables tab, reviewed and changes requested.

const byText = (text: string) =>
  `() => [...document.querySelectorAll("*")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim() === ${JSON.stringify(text)}))`;

async function box(page: BrowserPage, find: string) {
  return page.evaluate<Box | null>(`(() => {
    const node = (${find})();
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  })()`);
}

async function clickOn(page: BrowserPage, find: string, label: string) {
  const target = await box(page, find);
  if (!target) throw new Error(`Nothing to click for ${label}`);
  await page.click(target.x + Math.min(40, target.width / 2), target.y + target.height / 2);
}

// The bar's real tooltip over Task 04, photographed on its own: its card and the bar
// under it. The tooltip floats over the header's lines, so anything of the panel that
// overlaps its box (and would show at its rounded corners) is hidden for this one
// photograph; the tooltip, the bar and their place in the panel are untouched.
// The panel's own section borders stay.
async function captureTooltip(page: BrowserPage, work: string) {
  // Still frames: the working segments' moving light and the agent marks would differ per run.
  await page.emulateReducedMotion(true);
  await page.setViewport(500, 1400, 2);
  await page.cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await page.evaluate(`location.hash = "theme=light"`);
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(${byText("Tasks")}())`), Boolean, "the Tasks card", 15_000);
  await sleep(1500);
  const seg = await box(page, `() => document.querySelector("[data-testid^='progress-segment-T04-']")`);
  if (!seg) throw new Error("No bar segment for T04");
  await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: seg.x + seg.width / 2, y: seg.y + seg.height / 2 });
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[data-testid='bar-tooltip']"))`), Boolean, "the bar tooltip");
  await sleep(400);
  const clip = await page.evaluate<Box>(`(() => {
    const tip = document.querySelector("[data-testid='bar-tooltip']");
    const t = tip.getBoundingClientRect();
    let barBottom = 0;
    for (const node of document.querySelectorAll("[data-testid^='progress-segment-']")) barBottom = Math.max(barBottom, node.getBoundingClientRect().bottom);
    // A margin round the card, so it sits inside the frame with the bar running under it.
    const c = { left: t.left - 14, right: t.right + 14, top: t.top - 12, bottom: barBottom + 8 };
    const bar = "[data-testid^='progress-segment-']";
    for (const node of document.querySelectorAll("#root *")) {
      if (tip.contains(node) || node.contains(tip) || node.closest(bar) || node.querySelector(bar)) continue;
      const r = node.getBoundingClientRect();
      // Only what starts above the card's bottom: the bar's own hover targets sit below it,
      // and hiding the one under the pointer would close the tooltip.
      if (r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < t.bottom) node.style.visibility = "hidden";
    }
    return { x: c.left + scrollX, y: c.top + scrollY, width: c.right - c.left, height: c.bottom - c.top };
  })()`);
  const result = (await page.cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clip, scale: 1 } })) as { data: string };
  const path = join(work, "tooltip-light.png");
  await writeFile(path, Buffer.from(result.data, "base64"));
  await page.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 496, y: 1390 });
  return { path, x: Math.round(clip.x * 2), width: Math.round(clip.width * 2), height: Math.round(clip.height * 2) };
}

async function captureDeliverables(page: BrowserPage, work: string) {
  const width = 500;
  await page.setViewport(width, 1400, 2);
  await page.cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await page.evaluate(`sessionStorage.setItem("scene", "reviews")`);
  await page.reload();
  await page.evaluate(`location.hash = "theme=light"`);
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(${byText("Tasks")}())`), Boolean, "the Tasks card", 15_000);
  await sleep(1500);
  await clickOn(page, `() => document.querySelector("[role='tab'][aria-label^='Done'], [role='tab'][id$='-done']") ?? (${byText("Done")})()`, "the Done tab");
  await sleep(500);
  await clickOn(page, byText("Task 03: Address form with postcode lookup"), "Task 03");
  await page.waitFor(() => page.evaluate<boolean>(`Boolean(document.querySelector("[role='dialog']"))`), Boolean, "Task 03's dialog");
  await sleep(700);
  await clickOn(page, `() => [...document.querySelectorAll("[role='dialog'] [role='tab']")].find((tab) => /Deliverables/.test(tab.textContent))`, "the Deliverables tab");
  await sleep(900);
  const dialog = await page.evaluate<Box>(`(() => {
    const node = document.querySelector("[role='dialog']");
    let top = Infinity, bottom = 0;
    for (const child of node.querySelectorAll("*")) { const r = child.getBoundingClientRect(); if (r.width > 200 && r.height) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); } }
    return { x: 0, y: top + scrollY, width: innerWidth, height: bottom - top };
  })()`);
  const result = (await page.cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: Math.max(0, Math.floor(dialog.y) - 2), width, height: Math.ceil(dialog.height) + 12, scale: 1 },
  })) as { data: string };
  const path = join(work, "deliverables-light.png");
  await writeFile(path, Buffer.from(result.data, "base64"));
  return path;
}

// ---- The posters.

// A shot, cropped to a box of its own pixels and drawn `width` CSS pixels wide.
// `sourceWidth` is the source image's own width (the panel shots are 1000 px); `fill` and
// `height` extend a shot past its crop in the panel's own background, so the water can
// cut through blank panel instead of through a card.
type Shot = { src: string; crop: Box; left: number; top: number; width: number; z?: number; radius?: number; sourceWidth?: number; fill?: string; height?: number };

function shotHtml(shot: Shot) {
  const scale = shot.width / shot.crop.width;
  const height = Math.max(Math.round(shot.crop.height * scale), shot.height ?? 0);
  // The crop's own height, so a filled shot shows nothing of the source below its crop.
  const cropped = Math.round(shot.crop.height * scale);
  return `<div class="shot" style="left:${shot.left}px;top:${shot.top}px;width:${shot.width}px;height:${height}px;z-index:${shot.z ?? 1};border-radius:${shot.radius ?? 18}px${shot.fill ? `;background:${shot.fill}` : ""}">
    <div style="position:absolute;left:0;top:0;width:100%;height:${cropped}px;overflow:hidden">
    <img src="${shot.src}" style="width:${Math.round((shot.sourceWidth ?? 1000) * scale)}px;left:${-Math.round(shot.crop.x * scale)}px;top:${-Math.round(shot.crop.y * scale)}px" alt=""></div>
  </div>`;
}

// The wave, repeated across the poster: the water line every shot rises out of.
function wavePath(baseline: number) {
  const step = 200;
  let d = `M-40 ${baseline}`;
  for (let x = -40, up = true; x < W + 40; x += step, up = !up) {
    const dy = up ? -12 : 12;
    d += ` C${x + step * 0.3} ${baseline + dy} ${x + step * 0.7} ${baseline + dy} ${x + step} ${baseline}`;
  }
  return d;
}

function water(baseline: number) {
  const line = wavePath(baseline);
  return `<svg class="water" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <path d="${line} L${W + 40} ${H + 40} L-40 ${H + 40} Z" fill="var(--sea)"/>
    <path d="${line}" fill="none" stroke="var(--glass)" stroke-width="16" stroke-linecap="round"/>
  </svg>`;
}

type Poster = { name: string; kind: "cover" | "screenshot"; headline: string; html: string; waterline: number };

const FONTS = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800&family=Schibsted+Grotesk:ital,wght@0,400..700;1,400&display=swap";

function page(poster: Poster, wordmark: string, wordmarkDark: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${poster.name}</title>
  <link rel="stylesheet" href="${FONTS}">
  <style>
    :root { --sky: #eef3f2; --ink: #0e1a20; --ink-2: #44565c; --sea: #0e1a20; --glass: #2a7f6b; --foam: #8fd3c1; }
    * { box-sizing: border-box; }
    html, body { margin: 0; }
    body { width: ${W}px; height: ${H}px; overflow: hidden; position: relative; background: var(--sky); color: var(--ink);
      font-family: "Schibsted Grotesk", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
    .shot { position: absolute; overflow: hidden; border-radius: 18px;
      box-shadow: 0 44px 80px -36px rgba(14, 26, 32, 0.55), 0 3px 10px rgba(14, 26, 32, 0.12); }
    .shot img { position: absolute; display: block; max-width: none; }
    .water { position: absolute; inset: 0; z-index: 5; }
    h1 { position: absolute; z-index: 6; margin: 0; left: 96px; top: 112px; width: 600px;
      font-family: "Bricolage Grotesque", sans-serif; font-variation-settings: "opsz" 96, "wdth" 100; font-weight: 760;
      font-size: 92px; line-height: 1; letter-spacing: -0.012em; text-wrap: balance; }
    .sign { position: absolute; z-index: 6; left: 96px; bottom: 46px; height: 40px; }
    /* The cover */
    .lockup { position: absolute; z-index: 6; left: 92px; top: 246px; width: 720px; }
    .line { position: absolute; z-index: 6; margin: 0; left: 96px; top: 766px; width: 780px; color: #f3f7f6;
      font-family: "Bricolage Grotesque", sans-serif; font-variation-settings: "opsz" 72, "wdth" 100; font-weight: 640;
      font-size: 62px; line-height: 1.04; letter-spacing: -0.01em; text-wrap: balance; }
  </style></head><body>
  ${poster.kind === "cover" ? `<img class="lockup" src="${wordmark}" alt="">` : `<h1>${poster.headline}</h1><img class="sign" src="${wordmarkDark}" alt="">`}
  ${poster.html}
  ${water(poster.waterline)}
  ${poster.kind === "cover" ? `<p class="line">${poster.headline}</p>` : ""}
  </body></html>`;
}

// Where things sit in the 1000 px wide panel shots, in their own pixels: the run's
// numbers and bar, the Questions card and Task 05's row.
const NUMBERS = { x: 0, y: 370, width: 1000, height: 126 };
const QUESTIONS = { x: 20, y: 526, width: 960, height: 242 };
const TASK_05 = { x: 26, y: 1396, width: 949, height: 146 };
const PANEL = { x: 0, y: 0, width: 1000, height: 2116 };

// Each screenshot pairs the panel element you see with what it opens or explains:
// the element sits under the headline, the larger view rises out of the water.
function posters(deliverables: string, tooltip: { path: string; x: number; width: number; height: number }): Poster[] {
  const s = (name: string) => `file://${join(SHOTS, name)}`;
  // Dialog shots carry a sliver of the panel behind them; each crop keeps the dialog alone.
  return [
    {
      name: "cover",
      kind: "cover",
      headline: "A live progress dashboard for every worktree",
      waterline: 660,
      // Cut between the Stuck card (ends at 996) and the Tasks card (starts at 1020), then
      // white: the wave crosses blank panel, never a card's edge.
      html: shotHtml({ src: s("panel-light.webp"), crop: { x: 0, y: 0, width: 1000, height: 1012 }, left: 940, top: 96, width: 560, fill: "#ffffff", height: 700 }),
    },
    {
      name: "1-dashboard",
      kind: "screenshot",
      headline: "The whole run at a glance",
      waterline: 862,
      html:
        shotHtml({ src: s("panel-light.webp"), crop: PANEL, left: 820, top: 143, width: 620, z: 1 }) +
        shotHtml({ src: s("panel-dark.webp"), crop: NUMBERS, left: 96, top: 540, width: 640, z: 2, radius: 14 }),
    },
    {
      name: "2-questions",
      kind: "screenshot",
      headline: "Agents ask. You answer.",
      waterline: 862,
      html:
        shotHtml({ src: s("question-dark.webp"), crop: { x: 26, y: 6, width: 948, height: 1038 }, left: 740, top: 72, width: 700, z: 1 }) +
        shotHtml({ src: s("panel-light.webp"), crop: QUESTIONS, left: 96, top: 470, width: 660, z: 2, radius: 14 }),
    },
    {
      name: "3-points",
      kind: "screenshot",
      headline: "Sized in points. Timed in minutes.",
      waterline: 862,
      html:
        // The header whole, and under it, at the same scale and right under where it opens,
        // the real tooltip over Task 04's segment.
        shotHtml({ src: s("panel-light.webp"), crop: { x: 0, y: 0, width: 1000, height: 494 }, left: 760, top: 96, width: 760, z: 2 }) +
        shotHtml({ src: `file://${tooltip.path}`, crop: { x: 0, y: 0, width: tooltip.width, height: tooltip.height }, sourceWidth: tooltip.width, left: Math.round(760 + tooltip.x * 0.76), top: 476, width: Math.round(tooltip.width * 0.76), z: 2, radius: 14 }) +
        shotHtml({ src: s("rows-light.webp"), crop: { x: 26, y: 156, width: 948, height: 511 }, left: 96, top: 470, width: 664, z: 1 }) +
        shotHtml({ src: s("ticket-dialog-light.webp"), crop: { x: 26, y: 128, width: 948, height: 216 }, left: 860, top: 700, width: 560, z: 1, radius: 14 }),
    },
    {
      name: "4-story",
      kind: "screenshot",
      headline: "Every ticket keeps its story",
      waterline: 862,
      html:
        shotHtml({ src: s("ticket-dialog-dark.webp"), crop: { x: 26, y: 5, width: 948, height: 742 }, left: 740, top: 200, width: 760, z: 1 }) +
        shotHtml({ src: s("panel-light.webp"), crop: TASK_05, left: 96, top: 480, width: 580, z: 2, radius: 14 }),
    },
    {
      name: "5-deliverables",
      kind: "screenshot",
      headline: "Finished work, previewed and reviewed",
      waterline: 862,
      html:
        shotHtml({ src: `file://${deliverables}`, crop: { x: 26, y: 6, width: 948, height: 760 }, left: 720, top: 96, width: 780, z: 1 }) +
        shotHtml({ src: s("preview-dark.webp"), crop: { x: 26, y: 2, width: 948, height: 918 }, left: 96, top: 430, width: 520, z: 2 }),
    },
    {
      name: "6-themes-runs",
      kind: "screenshot",
      headline: "Light or dark. Every run kept.",
      waterline: 862,
      html:
        // Side by side and whole, both clear of the water.
        shotHtml({ src: s("panel-light.webp"), crop: PANEL, left: 740, top: 56, width: 372, z: 1 }) +
        shotHtml({ src: s("panel-dark.webp"), crop: PANEL, left: 1160, top: 56, width: 372, z: 1 }) +
        shotHtml({ src: s("runs-dark.webp"), crop: { x: 26, y: 6, width: 948, height: 682 }, left: 96, top: 404, width: 600, z: 3 }),
    },
  ];
}

// ---- Encoding and the size table.

function webpSize(bytes: Buffer) {
  const at = bytes.indexOf("VP8X");
  if (at > 0) return { width: bytes.readUIntLE(at + 12, 3) + 1, height: bytes.readUIntLE(at + 15, 3) + 1 };
  const lossless = bytes.indexOf("VP8L");
  if (lossless > 0) {
    const bits = bytes.readUInt32LE(lossless + 9);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  const lossy = bytes.indexOf("VP8 ");
  return { width: bytes.readUInt16LE(lossy + 14) & 0x3fff, height: bytes.readUInt16LE(lossy + 16) & 0x3fff };
}

// Lossless and exact, as the panel shots are: the posters are flat colour and text,
// so all seven come to well under 1 MB together.
function encode(png: string, out: string) {
  execFileSync(process.env.CWEBP_PATH || "cwebp", ["-quiet", "-lossless", "-exact", "-z", "9", "-metadata", "none", png, "-o", out], { stdio: "inherit" });
}

const work = await mkdtemp(join(tmpdir(), "fishbone-progress-catalog-"));
try {
  await mkdir(OUT, { recursive: true });
  const wordmark = `file://${join(ROOT, "docs/wordmark.svg")}`;
  const wordmarkDark = `file://${join(ROOT, "docs/wordmark-dark.svg")}`;
  const ran = await withBrowser({ fixture, title: "fishbone Progress catalog" }, async (browser) => {
    const tooltip = await captureTooltip(browser, work);
    const deliverables = await captureDeliverables(browser, work);
    await browser.setViewport(W, H, 1);
    await browser.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    for (const poster of posters(deliverables, tooltip)) {
      const html = join(work, `${poster.name}.html`);
      await writeFile(html, page(poster, wordmark, wordmarkDark));
      const loaded = browser.cdp.once("Page.loadEventFired");
      await browser.cdp.send("Page.navigate", { url: `file://${html}` });
      await loaded;
      // Load the faces outright: a check alone fails for a face nothing has asked for yet.
      const fonts = await browser.evaluate<boolean>(`Promise.all([document.fonts.load('760 92px "Bricolage Grotesque"'), document.fonts.load('640 62px "Bricolage Grotesque"')])
        .then(() => document.fonts.ready).then(() => Promise.all([...document.images].map((img) => img.decode())))
        .then(() => document.fonts.check('760 92px "Bricolage Grotesque"') && document.fonts.check('640 62px "Bricolage Grotesque"'))`);
      if (!fonts) throw new Error(`${poster.name}: the fonts did not load (this script needs the network)`);
      await sleep(400);
      const shot = (await browser.cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } })) as { data: string };
      const png = join(work, `${poster.name}.png`);
      await writeFile(png, Buffer.from(shot.data, "base64"));
      encode(png, join(OUT, `${poster.name}.webp`));
    }
  });
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");

  // Every file, its pixels and bytes against Orca's limits.
  const rows: string[] = [];
  let total = 0;
  let failed = false;
  for (const file of (await readdir(OUT)).sort()) {
    const bytes = await readFile(join(OUT, file));
    const { width, height } = webpSize(bytes);
    const cover = file.startsWith("cover");
    const max = cover ? COVER_MAX : SHOT_MAX;
    const ok = width === W && height === H && bytes.length <= max;
    failed ||= !ok;
    total += (await stat(join(OUT, file))).size;
    rows.push(`${file.padEnd(22)} ${`${width}x${height}`.padEnd(10)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB  limit ${max / 1024} KB  ${ok ? "ok" : "OVER"}`);
  }
  console.log(rows.join("\n"));
  console.log(`docs/catalog/ total ${(total / 1024).toFixed(0)} KB (budget ${DIR_BUDGET / 1024} KB, Orca's 8192 KB for all images)`);
  if (failed || total > DIR_BUDGET) {
    process.exitCode = 1;
    console.error("Some image is outside the limits above.");
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
