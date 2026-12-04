// The plugin's marks. The sidebar icon is the Fishbone Progress glyph from
// branding/fishbone/ (the panel's header logo is checked in client/logo.test.ts).
// The site keeps the Tidemark orca until it is rebranded, so its check keeps the
// site's own copies of that mark in agreement with each other.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
// The painted bounds of the site's orca mark in its own units (measured from a render).
const PAINTED = { left: -170.5, top: -207, right: 234.5, bottom: 241.5 };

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

test("the sidebar icon is the Fishbone Progress glyph, one fill path Orca draws in the theme colour", async () => {
  const manifest = JSON.parse(await read("orca-plugin.json"));
  const icon = manifest.contributes.panels[0].icon;
  const brand = JSON.parse(await read("branding/fishbone/sidebar-icon.json"));
  assert.equal(icon.path, brand.path, "the path from branding/fishbone/sidebar-icon.json, unchanged");
  assert.equal(icon.mode, brand.mode);
  assert.equal(icon.viewBox, "0 0 24 24", "the 24 px grid the brand file is drawn on");
  assert.deepEqual(Object.keys(icon).sort(), ["mode", "path", "viewBox"], "an inline path icon, no unknown keys");
  const [vx, vy, w, h] = icon.viewBox.split(" ").map(Number);
  assert.ok(w <= 48 && h <= 48, "a viewBox Orca draws without a warning");
  assert.equal(icon.mode, "fill");
  assert.ok(icon.path.length <= 4096, `at most 4096 characters (${icon.path.length})`);
  assert.match(icon.path, /^M/, "path data starts with M");
  assert.match(icon.path, /^[MLHVCSQTZ0-9. \-]+$/, "path commands and numbers only");
  // Outline curves overshoot the box by a few hundredths of a unit.
  const box = pathBox(icon.path);
  assert.ok(box.minX >= vx - 0.1 && box.minY >= vy - 0.1 && box.maxX <= vx + w + 0.1 && box.maxY <= vy + h + 0.1, "drawn inside the grid");
  // It fills its box: the longer side covers at least 92% of the viewBox.
  const fill = Math.max((box.maxX - box.minX) / w, (box.maxY - box.minY) / h);
  assert.ok(fill >= 0.92, `the longer side fills ${(fill * 100).toFixed(1)}% of the viewBox, at least 92% (a small glyph reads as a stray mark)`);
  assert.match(manifest.engines.orca, />=1\.4\.(27[4-9]|2[89]\d|[3-9]\d\d)/, "path icons need Orca 1.4.274");
});

test("the site draws one mark everywhere: each page's symbol and the README's wordmark agree", async () => {
  const paths = (text: string) => [...text.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
  const wordmark = await read("docs/wordmark.svg");
  let own: string[] | null = null;
  for (const page of ["docs/index.html", "docs/guide.html", "docs/404.html"]) {
    const html = await read(page);
    const symbol = html.match(/<symbol id="orca"[\s\S]*?<\/symbol>/)?.[0];
    assert.ok(symbol, `${page} defines the mark once`);
    own ??= paths(symbol);
    assert.deepEqual(paths(symbol), own, `${page} draws the same paths as the other pages`);
    assert.match(symbol, new RegExp(`viewBox="${PAINTED.left} ${PAINTED.top} ${PAINTED.right - PAINTED.left} ${PAINTED.bottom - PAINTED.top}"`), `${page} crops the mark to the drawing`);
  }
  for (const d of own!) assert.ok(wordmark.includes(`d="${d}"`), "the wordmark carries the same mark");
  assert.doesNotMatch(wordmark, /<text|@font-face|@import|href=/, "the name is outlined: no font to load or ship");
  assert.match(await read("README.md"), /docs\/wordmark\.svg/, "the README header shows the wordmark");
});
