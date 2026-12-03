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

// A 2D affine matrix [a b c d e f] (x' = a x + c y + e, y' = b x + d y + f) and the
// SVG transform list it stands for (translate, rotate, scale), applied left to right.
type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
function matrix(transform = ""): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, args] of transform.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)) {
    const v = args.trim().split(/[\s,]+/).map(Number);
    if (name === "translate") m = multiply(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    if (name === "scale") m = multiply(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    if (name === "rotate") {
      const r = (v[0] * Math.PI) / 180, [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = multiply(m, [1, 0, 0, 1, cx, cy]);
      m = multiply(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
      m = multiply(m, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}
const apply = (m: Matrix, [x, y]: number[]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const pairs = (d: string) => [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const centroid = (ps: number[][]) => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
// Distance from a point to the segment a-b.
function toSegment(p: number[], a: number[], b: number[]) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

test("the eye patch sits on the head clear of the tick, and the small fin is below, outward and smaller", async () => {
  // Everything here is in the orca's own frame (inside its rotate(-60) group), where the
  // body lies along x with the head at the right and the top fin on the negative-y side.
  const svg = await read("icon.svg");
  const [body, fin, small] = inkLayer(svg);
  const all = elements(svg);
  const eye = all.find((path) => path.fill === WHITE && !path.stroke && /A/.test(path.d))!;
  const tick = all.find((path) => path.fill === "none" && path.stroke === WHITE)!;
  // The eye patch: an ellipse drawn as two arcs; its centre is between the arcs' ends.
  const [rx, ry] = eye.d.match(/A(-?[\d.]+) (-?[\d.]+)/)!.slice(1).map(Number);
  const [p0, p1] = pairs(eye.d.replace(/A-?[\d.]+ -?[\d.]+ [\d.]+ [01] [01] /g, "L"));
  const local: number[] = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  const eyeMatrix = matrix(eye.transform);
  const centre = apply(eyeMatrix, local);
  // The head: the front of the body, as the chosen design draws it (body x from -240 to 214).
  assert.ok(centre[0] > 120 && centre[0] < 170 && centre[1] > -60 && centre[1] < -20, `the eye patch is on the head (centre ${centre.map((v) => v.toFixed(1))})`);
  const bodyPoints = pairs(body.d);
  assert.ok(centre[0] > Math.max(...bodyPoints.map((p) => p[0])) - 90, "towards the front of the body");
  // Clear of the tick: every point of the eye patch's outline is farther from the tick's
  // centre line than half the tick's stroke.
  const tickMatrix = matrix(tick.transform);
  const tickPoints = pairs(tick.d).map((p) => apply(tickMatrix, p));
  const half = (Number(tick["stroke-width"]) / 2) * Math.hypot(tickMatrix[0], tickMatrix[1]);
  const outline = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return apply(eyeMatrix, [local[0] + rx * Math.cos(a), local[1] + ry * Math.sin(a)]);
  });
  const gap = Math.min(...outline.map((p) => Math.min(toSegment(p, tickPoints[0], tickPoints[1]), toSegment(p, tickPoints[1], tickPoints[2])))) - half;
  assert.ok(gap > 8, `the eye patch stays clear of the tick (gap ${gap.toFixed(1)})`);
  // The fins: the top fin on the back (negative y), the small one on the belly (positive y),
  // its tip pointing outward past its own base, and smaller.
  const topPoints = pairs(fin.d);
  const smallMatrix = matrix(small.transform);
  const smallPoints = pairs(small.d).map((p) => apply(smallMatrix, p));
  assert.ok(centroid(topPoints)[1] < -60, "the big fin is on the back");
  assert.ok(centroid(smallPoints)[1] > 40, "the small fin is on the belly, below the body's line");
  const [base1, base2, tip] = [[112, -78], [24, -80], [4, -150]].map((p) => apply(smallMatrix, p));
  assert.ok(tip[1] > Math.max(base1[1], base2[1]) + 20, "the small fin points outward, away from the body");
  const length = (a: number[], b: number[], c: number[]) => Math.hypot(c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2);
  const ratio = length(base1, base2, tip) / length([112, -78], [24, -80], [4, -150]);
  assert.ok(ratio > 0.5 && ratio < 0.8, `the small fin is about two thirds of the big one (${ratio.toFixed(2)})`);
});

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

// Bounding box of a path made of M L H V C S Q T Z (absolute or relative). Curves are
// sampled, so the box is the drawn extent rather than the control points.
function pathBox(d: string): { minX: number; minY: number; maxX: number; maxY: number } {
  const tokens = d.match(/[MLHVCSQTZ]|-?(?:\d+\.?\d*|\.\d+)/gi) ?? [];
  let i = 0;
  let cmd = "";
  let x = 0;
  let y = 0;
  let start = [0, 0];
  let ctrl: [number, number] | null = null;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (px: number, py: number) => {
    box.minX = Math.min(box.minX, px);
    box.minY = Math.min(box.minY, py);
    box.maxX = Math.max(box.maxX, px);
    box.maxY = Math.max(box.maxY, py);
  };
  const next = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    else if (cmd === "M") cmd = "L";
    if (cmd === "Z") {
      x = start[0];
      y = start[1];
      add(x, y);
      ctrl = null;
      continue;
    }
    if (cmd === "M" || cmd === "L") {
      x = next();
      y = next();
      if (cmd === "M") start = [x, y];
      add(x, y);
      ctrl = null;
    } else if (cmd === "H") {
      x = next();
      add(x, y);
    } else if (cmd === "V") {
      y = next();
      add(x, y);
    } else if (cmd === "C" || cmd === "S") {
      const c1: [number, number] = cmd === "C" ? [next(), next()] : ctrl ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : [x, y];
      const c2: [number, number] = [next(), next()];
      const e: [number, number] = [next(), next()];
      for (let s = 1; s <= 32; s++) {
        const u = s / 32;
        const v = 1 - u;
        add(v ** 3 * x + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u ** 3 * e[0], v ** 3 * y + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u ** 3 * e[1]);
      }
      ctrl = c2;
      [x, y] = e;
    } else if (cmd === "Q" || cmd === "T") {
      const c: [number, number] = cmd === "Q" ? [next(), next()] : ctrl ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : [x, y];
      const e: [number, number] = [next(), next()];
      for (let s = 1; s <= 32; s++) {
        const u = s / 32;
        const v = 1 - u;
        add(v * v * x + 2 * v * u * c[0] + u * u * e[0], v * v * y + 2 * v * u * c[1] + u * u * e[1]);
      }
      ctrl = c;
      [x, y] = e;
    } else {
      throw new Error(`unsupported path command ${cmd}`);
    }
  }
  return box;
}

test("the sidebar icon is one fill path of the orca alone, drawn by Orca in the theme colour", async () => {
  const manifest = JSON.parse(await read("orca-plugin.json"));
  const icon = manifest.contributes.panels[0].icon;
  assert.deepEqual(Object.keys(icon).sort(), ["mode", "path", "viewBox"], "an inline path icon, no unknown keys");
  const [vx, vy, w, h] = icon.viewBox.split(" ").map(Number);
  assert.ok(w <= 48 && h <= 48, "a viewBox Orca draws without a warning");
  assert.equal(icon.mode, "fill");
  assert.ok(icon.path.length <= 4096, `at most 4096 characters (${icon.path.length})`);
  assert.match(icon.path, /^M/, "path data starts with M");
  assert.match(icon.path, /^[MLHVCSQTZ0-9. \-]+$/, "path commands and numbers only");
  // Three subpaths, in this order: the orca's body with its fins, the done tick cut out of
  // its throat and the eye patch cut out of its head. There is no wave: the sidebar icon is
  // the orca alone, so a fourth subpath would be a stray mark.
  assert.equal(icon.path.match(/M/g)?.length ?? 0, 3, "the body, the tick cut-out and the eye-patch cut-out");
  // Outline curves overshoot the box by a few hundredths of a unit (the tail tip is at -0.08).
  const box = pathBox(icon.path);
  assert.ok(box.minX >= vx - 0.1 && box.minY >= vy - 0.1 && box.maxX <= vx + w + 0.1 && box.maxY <= vy + h + 0.1, "drawn inside the grid");
  // It fills its box: the longer side covers at least 92% of the viewBox.
  const fill = Math.max((box.maxX - box.minX) / w, (box.maxY - box.minY) / h);
  assert.ok(fill >= 0.92, `the longer side fills ${(fill * 100).toFixed(1)}% of the viewBox, at least 92% (a small glyph reads as a stray mark)`);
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
