// #253: the Tidemark mark. An orca whose own black/white waterline is the tide line,
// and that line runs out past its head as the done tick. These checks hold the idea
// in place (so a later edit cannot quietly turn it back into "an orca with a tick"),
// keep it legible on light and dark themes, and keep every copy of it the same.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const ACCENT = "#3d8f7d";
const INK = "#0e1a20";
const WHITE = "#ffffff";

type Point = [number, number];

function points(d: string): Point[] {
  return [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((match) => [Number(match[1]), Number(match[2])]);
}

function shapes(svg: string) {
  const paths = [...svg.matchAll(/<path ([^>]*)\/>/g)].map((match) => {
    const attrs = Object.fromEntries([...match[1].matchAll(/([a-z-]+)="([^"]*)"/g)].map((attr) => [attr[1], attr[2]]));
    return attrs as Record<string, string>;
  });
  const above = paths.find((path) => path.fill === INK);
  const below = paths.find((path) => path.fill === WHITE && path.stroke === INK);
  const line = paths.find((path) => path.stroke === ACCENT);
  assert.ok(above && below && line, "a black orca above the water, a white belly below it and one sea-glass line");
  return { paths, above, below, line };
}

test("the waterline is the orca's own black/white edge, and it runs on past the head into the tick", async () => {
  const { above, below, line } = shapes(await read("icon.svg"));
  const top = points(above.d);
  const belly = points(below.d);
  const [start, nose, valley, end] = points(line.d);
  const waterline = top[0][1];
  // The black shape starts and ends on the waterline (tail stock to nose); the belly hangs below it.
  assert.equal(top[top.length - 1][1], waterline, "the black half closes along the waterline");
  assert.ok(belly.every(([, y]) => y >= waterline), "the white belly is all below the water");
  // The line starts inside the body, on the waterline, and leaves at the nose.
  const noseX = Math.max(...top.map(([x]) => x));
  assert.equal(start[1], waterline);
  assert.equal(nose[1], waterline, "the line stays level through the body");
  assert.ok(start[0] > top[0][0] && start[0] < noseX, "it begins inside the body, not as a separate stripe");
  assert.ok(nose[0] > noseX, "it leaves the body at the head");
  // Then it is a tick: a short stroke down, a longer one up, ending above the water.
  assert.ok(valley[1] > waterline && valley[0] > nose[0], "the short stroke dips below the water");
  const short = Math.hypot(valley[0] - nose[0], valley[1] - nose[1]);
  const long = Math.hypot(end[0] - valley[0], end[1] - valley[1]);
  assert.ok(long > short * 2, `the rising stroke is the long one (${long.toFixed(1)} against ${short.toFixed(1)})`);
  assert.ok(end[1] < waterline, "the tick ends above the waterline: the level the work reached");
});

test("it reads as an orca, not a shark: a fin that curves back, a pectoral fin, the eye patch and a mark up the flank", async () => {
  const { paths, above, line } = shapes(await read("icon.svg"));
  const top = points(above.d);
  const waterline = top[0][1];
  // The outline's anchors (the end point of each segment): the fin's tip is the highest.
  const anchors = [...above.d.matchAll(/[MLC]((?: ?-?\d+(?:\.\d+)?)+)/g)].map((match) => match[1].trim().split(" ").map(Number).slice(-2) as Point);
  const tip = anchors.reduce((best, p, i) => (p[1] < anchors[best][1] ? i : best), 0);
  const fin = anchors[tip];
  // A falcate fin: its tip leans back (toward the tail) behind both ends of its base.
  assert.ok(fin[0] < Math.min(anchors[tip - 1][0], anchors[tip + 1][0]), "the dorsal fin's tip curves back past its base");
  // A black pectoral fin hangs below the water, over the white belly.
  const pectoral = paths.filter((path) => path.fill === INK && path !== above);
  assert.equal(pectoral.length, 1, "one pectoral fin");
  assert.ok(points(pectoral[0].d).every(([, y]) => y > waterline), "the pectoral fin is under the water");
  // White markings above the water: the eye patch by the head and a lobe up the flank toward the tail.
  const marks = paths.filter((path) => path.fill === WHITE && !path.stroke).map((path) => points(path.d));
  const nose = Math.max(...top.map(([x]) => x));
  assert.ok(marks.some((m) => m.every(([x, y]) => y < waterline && x > nose - 12)), "an eye patch on the head");
  assert.ok(marks.some((m) => m.some(([, y]) => y < waterline - 4) && Math.min(...m.map(([x]) => x)) < points(line.d)[0][0]), "a white lobe up the flank, behind where the line starts");
  // Compact enough to fill a small slot: no wider than 3:2 including the tick.
  const all = [...top, ...points(line.d)];
  const width = Math.max(...all.map(([x]) => x)) - Math.min(...all.map(([x]) => x));
  const height = Math.max(...points(paths[0].d).map(([, y]) => y), ...points(pectoral[0].d).map(([, y]) => y)) - fin[1];
  assert.ok(width / height <= 1.5, `close to 4:3 (${(width / height).toFixed(2)})`);
});

test("the mark holds on light and dark themes: keylines, no gradients, one accent", async () => {
  const svg = await read("icon.svg");
  const { above, below } = shapes(svg);
  assert.equal(above.stroke, WHITE, "the black half has a white keyline, so it shows on a dark theme");
  assert.equal(below.stroke, INK, "the white belly has an ink keyline, so it shows on a light theme");
  assert.doesNotMatch(svg, /Gradient|<rect|<image|<script|href=/, "flat colour, no tile, nothing that loads");
  const colours = new Set([...svg.matchAll(/#[0-9a-f]{6}/gi)].map((match) => match[0].toLowerCase()));
  assert.deepEqual([...colours].sort(), [ACCENT, INK, WHITE].sort(), "black, white and one sea-glass accent");
  assert.match(svg, /<title>Tidemark<\/title>/);
});

test("the sidebar icon is one path of the same idea, drawn by Orca in the theme colour", async () => {
  const manifest = JSON.parse(await read("orca-plugin.json"));
  const icon = manifest.contributes.panels[0].icon;
  assert.deepEqual(Object.keys(icon).sort(), ["mode", "path", "viewBox"], "an inline path icon, no unknown keys");
  assert.equal(icon.viewBox, "0 0 24 24");
  assert.equal(icon.mode, "fill");
  assert.ok(icon.path.length <= 4096, `at most 4096 characters (${icon.path.length})`);
  assert.match(icon.path, /^M/, "path data starts with M");
  assert.match(icon.path, /^[MLCAZ0-9. ]+$/, "commands and numbers separated only by spaces");
  const numbers = [...icon.path.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  assert.ok(numbers.every((n) => n >= 0 && n <= 24), "drawn inside the 24 grid");
  // Five pieces: the orca above the water, its eye patch cut out of it, the belly and
  // the pectoral fin below, and the tick; the waterline is the gap between the halves.
  assert.equal(icon.path.match(/M/g)?.length, 5);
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
  }
  const wordmark = await read("docs/wordmark.svg");
  for (const d of own) assert.ok(wordmark.includes(`d="${d}"`), "the wordmark carries the same mark");
  assert.doesNotMatch(wordmark, /<text|@font-face|@import|href=/, "the name is outlined: no font to load or ship");
  assert.match(await read("README.md"), /docs\/wordmark\.svg/, "the README header shows the wordmark");
});
