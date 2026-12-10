// `npm run catalog-images` (#258): the cover and three screenshots Orca's plugin catalog
// shows for fishbone Progress, named in orca-plugin.json: the panel with its tasks, a
// question and a task's story. Each is a 1600x1000 poster composed from the real panel
// shots in docs/screenshots/ (run `npm run screenshots` first when the panel changes)
// on the site's backdrop: a pale sky over ink water, cut by a wave in the logo's tile
// green (#2a7f6b), with the panel rising out of it. The cover and each poster's
// signature are docs/wordmark.svg and docs/wordmark-dark.svg. The posters are HTML,
// rendered by the same headless Chrome harness the browser checks use, and encoded to
// WebP by `cwebp`. Fonts come from Google Fonts, so this needs the network. Not part of
// `npm run verify`: it only regenerates docs/catalog/.
// Needs Chrome or Chromium (CHROME_PATH) and `cwebp` (CWEBP_PATH).
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, withBrowser } from "../test-support/browser.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const fixture = join(ROOT, "scripts/screenshots-fixture.tsx");
const SHOTS = join(ROOT, "docs/screenshots");
const OUT = join(ROOT, "docs/catalog");
export const W = 1600;
export const H = 1000;
// Orca's limits (stablyai/orca docs/reference/plugin-manifest.md) and the repo's own budget.
export const COVER_MAX = 1024 * 1024;
export const SHOT_MAX = 1536 * 1024;
export const DIR_BUDGET = 2.5 * 1024 * 1024;

export type Box = { x: number; y: number; width: number; height: number };

// ---- The posters.

// A shot, cropped to a box of its own pixels and drawn `width` CSS pixels wide.
// `sourceWidth` is the source image's own width (the panel shots are 1000 px); `fill` and
// `height` extend a shot past its crop in the panel's own background, so the water can
// cut through blank panel instead of through a card.
export type Shot = { src: string; crop: Box; left: number; top: number; width: number; z?: number; radius?: number; sourceWidth?: number; fill?: string; height?: number };

export function shotHtml(shot: Shot) {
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
export function wavePath(baseline: number) {
  const step = 200;
  let d = `M-40 ${baseline}`;
  for (let x = -40, up = true; x < W + 40; x += step, up = !up) {
    const dy = up ? -12 : 12;
    d += ` C${x + step * 0.3} ${baseline + dy} ${x + step * 0.7} ${baseline + dy} ${x + step} ${baseline}`;
  }
  return d;
}

export function water(baseline: number) {
  const line = wavePath(baseline);
  return `<svg class="water" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <path d="${line} L${W + 40} ${H + 40} L-40 ${H + 40} Z" fill="var(--sea)"/>
    <path d="${line}" fill="none" stroke="var(--glass)" stroke-width="16" stroke-linecap="round"/>
  </svg>`;
}

export type Poster = { name: string; kind: "cover" | "screenshot"; headline: string; html: string; waterline: number };

const FONTS = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800&family=Schibsted+Grotesk:ital,wght@0,400..700;1,400&display=swap";

export function page(poster: Poster, wordmark: string, wordmarkDark: string) {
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

// Where things sit in the 1000 px wide shots, in their own pixels: Task 05's row and the
// recommended option of the question.
const TASK_05 = { x: 26, y: 898, width: 949, height: 149 };
const OPTION_A = { x: 72, y: 290, width: 856, height: 150 };
// Down to the end of Task 06's row: below it the shot is blank panel, so the wave crosses no text.
const PANEL = { x: 0, y: 0, width: 1000, height: 1565 };

// Each screenshot pairs a larger view rising out of the water with a detail under the headline.
export function posters(): Poster[] {
  const s = (name: string) => `file://${join(SHOTS, name)}`;
  return [
    {
      name: "cover",
      kind: "cover",
      headline: "A live progress dashboard for every worktree",
      waterline: 660,
      // The header, the numbers and the first task rows; the wave cuts through the list.
      // From the progress bar down: the lockup beside it already names the plugin, so the list gets the room.
      html: shotHtml({ src: s("panel-light.webp"), crop: { x: 0, y: 356, width: 1000, height: 1209 }, left: 940, top: 96, width: 540, fill: "#ffffff", height: 700 }),
    },
    {
      name: "1-tasks",
      kind: "screenshot",
      headline: "Every task at a glance",
      waterline: 862,
      html:
        shotHtml({ src: s("panel-light.webp"), crop: PANEL, left: 860, top: 96, width: 540, z: 1, fill: "#ffffff", height: 940 }),
    },
    {
      name: "2-question",
      kind: "screenshot",
      headline: "Agents ask. You answer.",
      waterline: 862,
      html:
        shotHtml({ src: s("question-dark.webp"), crop: { x: 26, y: 6, width: 948, height: 1038 }, left: 760, top: 72, width: 680, z: 1 }) +
        shotHtml({ src: s("question-light.webp"), crop: OPTION_A, left: 96, top: 470, width: 600, z: 2, radius: 14 }),
    },
    {
      name: "3-story",
      kind: "screenshot",
      headline: "Every task keeps its story",
      waterline: 862,
      html:
        shotHtml({ src: s("ticket-dialog-dark.webp"), crop: { x: 26, y: 5, width: 948, height: 650 }, left: 740, top: 160, width: 760, z: 1 }) +
        shotHtml({ src: s("panel-light.webp"), crop: TASK_05, left: 96, top: 480, width: 580, z: 2, radius: 14 }),
    },
  ];
}

// ---- Encoding and the size table.

export function webpSize(bytes: Buffer) {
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

// The encoder this script runs: `CWEBP_PATH` names it, or libwebp's `cwebp` on PATH.
export function cwebpCommand(env: NodeJS.ProcessEnv = process.env): string {
  return env.CWEBP_PATH || "cwebp";
}

// Lossless and exact, as the panel shots are: the posters are flat colour and
// text. The arguments, built in one place so a check can pin them.
export function webpArgs(source: string, out: string): string[] {
  return ["-quiet", "-lossless", "-exact", "-z", "9", "-metadata", "none", source, "-o", out];
}

function encode(png: string, out: string) {
  execFileSync(cwebpCommand(), webpArgs(png, out), { stdio: "inherit" });
}

// One line of the closing size table: a poster's pixels and bytes against
// Orca's limits (the cover's is the tighter one), and whether it is within them.
export function catalogRow(file: string, width: number, height: number, bytes: number): { ok: boolean; text: string } {
  const cover = file.startsWith("cover");
  const max = cover ? COVER_MAX : SHOT_MAX;
  const ok = width === W && height === H && bytes <= max;
  const text = `${file.padEnd(22)} ${`${width}x${height}`.padEnd(10)} ${(bytes / 1024).toFixed(0).padStart(5)} KB  limit ${max / 1024} KB  ${ok ? "ok" : "OVER"}`;
  return { ok, text };
}

// Run as a script it renders the posters; imported by a check it only lends
// its pure pieces (#307), as scripts/verify.mjs and server/cli.ts guard theirs.
function isMain(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function main() {
  const work = await mkdtemp(join(tmpdir(), "fishbone-progress-catalog-"));
  try {
    await mkdir(OUT, { recursive: true });
    const wordmark = `file://${join(ROOT, "docs/wordmark.svg")}`;
    const wordmarkDark = `file://${join(ROOT, "docs/wordmark-dark.svg")}`;
    const ran = await withBrowser({ fixture, title: "fishbone Progress catalog" }, async (browser) => {
      await browser.setViewport(W, H, 1);
      await browser.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      for (const poster of posters()) {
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
    for (const file of (await readdir(OUT)).filter((name) => name.endsWith(".webp")).sort()) {
      const bytes = await readFile(join(OUT, file));
      const { width, height } = webpSize(bytes);
      const row = catalogRow(file, width, height, bytes.length);
      failed ||= !row.ok;
      total += (await stat(join(OUT, file))).size;
      rows.push(row.text);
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
}

if (isMain()) await main();
