// #253: the Tidemark mark (the owner's pick, C3-1): an orca rising out of the water
// (a spyhop), its two fins a matched pair, the white eye patch, the done tick on its
// throat and a sea-glass wave band for the tide. These checks keep that drawing, keep
// it legible on light and dark themes, and keep every copy of it the same.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const ACCENT = "#3d8f7d";
const INK = "#0e1a20";
const WHITE = "#ffffff";
// The painted bounds of the drawing in its own units (measured from a render).
const PAINTED = { left: -170.5, top: -207, right: 234.5, bottom: 241.5 };

type Attrs = Record<string, string>;

function elements(svg: string): Attrs[] {
  return [...svg.matchAll(/<path ([^>]*?)\/?>/g)].map((match) => Object.fromEntries([...match[1].matchAll(/([a-z-]+)="([^"]*)"/g)].map((attr) => [attr[1], attr[2]])));
}

// The ink layer: the group filled with ink, and the paths inside it.
function inkLayer(svg: string) {
  const group = svg.match(/<g fill="#0e1a20">([\s\S]*?)<\/g>/)?.[1];
  assert.ok(group, "an ink layer");
  return elements(group);
}

test("the drawing: one body, two matched fins, the eye patch, a tick on the throat and a wave band", async () => {
  const svg = await read("icon.svg");
  const ink = inkLayer(svg);
  assert.equal(ink.length, 3, "the body and two fins");
  const [body, fin, small] = ink;
  assert.ok(!body.transform && !fin.transform, "the body and the top fin are drawn as they are");
  // The small fin is the top fin's own outline, scaled down and turned onto the belly.
  assert.ok(small.d.startsWith(fin.d.replace(/ Z$/, "")), "the lower fin is a copy of the top fin");
  const scale = small.transform?.match(/scale\((-?[\d.]+) (-?[\d.]+)\)/);
  assert.ok(scale && Math.abs(Number(scale[1])) < 1 && Math.abs(Number(scale[1])) > 0.4, `a smaller copy (${scale?.[1]})`);
  // Every ink shape has the white keyline under it, in the same order.
  const keyline = svg.match(/<g fill="#ffffff" stroke="#ffffff" stroke-width="(\d+)"[^>]*>([\s\S]*?)<\/g>/);
  assert.ok(keyline, "a white keyline layer");
  assert.deepEqual(elements(keyline[2]).map((path) => [path.d, path.transform]), ink.map((path) => [path.d, path.transform]), "the keyline traces the same shapes");
  const all = elements(svg);
  // The eye patch: a white shape with no stroke on the head.
  assert.ok(all.some((path) => path.fill === WHITE && !path.stroke && /A/.test(path.d)), "the white eye patch");
  // The tick: a white open stroke, scaled down to sit inside the throat.
  const tick = all.find((path) => path.fill === "none" && path.stroke === WHITE);
  assert.ok(tick, "the white tick");
  const tickScale = Number(tick.transform?.match(/scale\(([\d.]+)\)/)?.[1]);
  assert.ok(tickScale < 1, `the tick is drawn smaller than its first size (${tickScale})`);
  const tickPoints = [...tick.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const bodyPoints = [...body.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const span = (ps: number[][], i: number) => Math.max(...ps.map((p) => p[i])) - Math.min(...ps.map((p) => p[i]));
  assert.ok(span(tickPoints, 0) * tickScale < span(bodyPoints, 0) * 0.6, "the tick is well inside the body's width");
  // The wave band: a sea-glass stroke over a wider white one along the same curve, and the
  // orca is clipped at that curve, so it rises out of the water.
  const waves = all.filter((path) => path.fill === "none" && (path.stroke === ACCENT || (path.stroke === WHITE && !path.transform)));
  assert.equal(waves.length, 2, "the band and its keyline");
  assert.equal(waves[0].d, waves[1].d, "on the same curve");
  assert.ok(Number(waves.find((path) => path.stroke === WHITE)!["stroke-width"]) > Number(waves.find((path) => path.stroke === ACCENT)!["stroke-width"]), "the keyline is wider than the band");
  assert.match(svg, /<clipPath id="tidemark-water"><path d="[^"]*"\/><\/clipPath>/, "the orca is clipped at the water");
  assert.match(svg, /clip-path="url\(#tidemark-water\)"/);
});

test("a clean, transparent, square file cropped to the drawing", async () => {
  const svg = await read("icon.svg");
  assert.match(svg, /<title>Tidemark<\/title>/);
  assert.doesNotMatch(svg, /Gradient|<rect|<image|<script|<text|<ellipse|<circle|href=|id="mark"|inkscape|sodipodi/, "flat colour, no tile, nothing that loads, only paths");
  const colours = new Set([...svg.matchAll(/#[0-9a-f]{6}/gi)].map((match) => match[0].toLowerCase()));
  assert.deepEqual([...colours].sort(), [ACCENT, INK, WHITE].sort(), "black, white and one sea-glass accent");
  const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number);
  assert.equal(w, h, "square, for the 512 px icon and the panel's square slot");
  assert.equal(y, PAINTED.top, "no space above the fin");
  assert.equal(y + h, PAINTED.bottom, "no space below the wave");
  assert.ok(Math.abs((x + w / 2) - (PAINTED.left + PAINTED.right) / 2) < 0.01, "centred across");
  assert.match(svg, /width="512" height="512"/);
});

test("the sidebar icon is one path of the same orca, drawn by Orca in the theme colour", async () => {
  const manifest = JSON.parse(await read("orca-plugin.json"));
  const icon = manifest.contributes.panels[0].icon;
  assert.deepEqual(Object.keys(icon).sort(), ["mode", "path", "viewBox"], "an inline path icon, no unknown keys");
  const [, , w, h] = icon.viewBox.split(" ").map(Number);
  assert.ok(w <= 48 && h <= 48, "a viewBox Orca draws without a warning");
  assert.equal(icon.mode, "fill");
  assert.ok(icon.path.length <= 4096, `at most 4096 characters (${icon.path.length})`);
  assert.match(icon.path, /^M/, "path data starts with M");
  assert.match(icon.path, /^[MLCZ0-9. ]+$/, "commands and numbers separated only by spaces");
  const numbers = [...icon.path.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  assert.ok(numbers.every((n) => n >= 0 && n <= w), "drawn inside the grid");
  // The orca with its fins, the wave apart from it, and holes for the eye patch and the tick.
  assert.ok((icon.path.match(/M/g)?.length ?? 0) >= 4, "the orca, the wave and the cut-out marks");
  assert.match(manifest.engines.orca, />=1\.4\.(27[4-9]|2[89]\d|[3-9]\d\d)/, "path icons need Orca 1.4.274");
});

test("the site, the panel and the plugin draw the same mark", async () => {
  const icon = await read("icon.svg");
  const paths = (text: string) => [...text.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
  const own = paths(icon);
  for (const page of ["docs/index.html", "docs/guide.html", "docs/404.html"]) {
    const html = await read(page);
    const symbol = html.match(/<symbol id="orca"[\s\S]*?<\/symbol>/)?.[0];
    assert.ok(symbol, `${page} defines the mark once`);
    assert.deepEqual(paths(symbol), own, `${page} draws icon.svg's paths`);
    assert.match(symbol, new RegExp(`viewBox="${PAINTED.left} ${PAINTED.top} ${PAINTED.right - PAINTED.left} ${PAINTED.bottom - PAINTED.top}"`), `${page} crops the mark to the drawing`);
  }
  const wordmark = await read("docs/wordmark.svg");
  for (const d of own) assert.ok(wordmark.includes(`d="${d}"`), "the wordmark carries the same mark");
  assert.doesNotMatch(wordmark, /<text|@font-face|@import|href=/, "the name is outlined: no font to load or ship");
  assert.match(await read("README.md"), /docs\/wordmark\.svg/, "the README header shows the wordmark");
});
