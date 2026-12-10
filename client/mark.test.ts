// The plugin's marks. The sidebar icon is the fishbone Progress glyph from
// branding/fishbone/ (the panel's header logo is checked in client/logo.test.ts).
// The Pages site and the README's wordmarks draw the same logo, branding/fishbone/logo.svg;
// the README's are the full fishbone lockups from branding/fishbone/.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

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
    if (/[A-Za-z]/.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
    else if (cmd === "M") cmd = "L";
    if (cmd === "Z") {
      x = start[0]!;
      y = start[1]!;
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

test("the sidebar icon is the fishbone Progress glyph, one fill path Orca draws in the theme colour", async () => {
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

test("the site draws one mark everywhere: each page's symbol and the README's wordmarks are the fishbone Progress logo", async () => {
  // The logo's own elements (its tile, glow and paths), in order: what every copy must draw.
  const elements = (text: string) => [...text.matchAll(/<(?:rect|circle|path)\b[^>]*\/>/g)].map((match) => match[0]);
  const logo = elements(await read("branding/fishbone/logo.svg"));
  assert.ok(logo.length >= 3 && logo[0]!.startsWith("<rect"), "branding/fishbone/logo.svg is a tile with the drawing on it");
  for (const page of ["docs/index.html", "docs/guide.html", "docs/404.html"]) {
    const html = await read(page);
    assert.doesNotMatch(html, /<symbol id="orca"|href="#orca"/, `${page} draws no orca symbol`);
    const symbols = html.match(/<symbol id="logo"[\s\S]*?<\/symbol>/g) ?? [];
    assert.equal(symbols.length, 1, `${page} defines the logo once`);
    assert.deepEqual(elements(symbols[0]), logo, `${page} draws branding/fishbone/logo.svg, element for element`);
    assert.match(symbols[0], /viewBox="0 0 512 512"/, `${page} keeps the logo's own 512 grid, the tile's full extent`);
    const uses = [...html.matchAll(/<use href="#([^"]+)"/g)].map((match) => match[1]);
    assert.ok(uses.length >= 2, `${page} shows the logo in its header and footer`);
    assert.deepEqual([...new Set(uses)], ["logo"], `${page} uses only the logo symbol`);
  }
  // The full lockups (branding/fishbone/wordmark-full*.svg, src/wordmark.py): the logo, then
  // "fishbone" faded above the name, both outlined Antonio.
  for (const [file, source] of [["docs/wordmark.svg", "branding/fishbone/wordmark-full.svg"], ["docs/wordmark-dark.svg", "branding/fishbone/wordmark-full-dark.svg"]] as Array<[string, string]>) {
    const wordmark = await read(file);
    assert.equal(wordmark, await read(source), `${file} is ${source}, byte for byte`);
    const drawn = elements(wordmark);
    assert.deepEqual(drawn.slice(0, logo.length), logo, `${file} draws the logo first, unchanged`);
    assert.equal(drawn.length, logo.length + 2, `${file} adds two paths: fishbone and the name`);
    assert.match(wordmark, /<title>fishbone Progress<\/title>/, `${file} is titled with the name`);
    assert.doesNotMatch(wordmark, /<text|@font-face|@import|href=|font-family/, `${file}: the name is outlined, no font to load or ship`);
  }
  const inks = (file: string) => read(file).then((text) => [...text.matchAll(/<path fill="(#[0-9a-f]{6})" d=/g)].map((match) => match[1]));
  assert.deepEqual(await inks("docs/wordmark.svg"), ["#6b7680", "#0e1a20"], "dark ink on light pages, fishbone faded");
  assert.deepEqual(await inks("docs/wordmark-dark.svg"), ["#a1a1aa", "#f4f4f5"], "light ink on dark pages, fishbone faded");
  assert.match(await read("README.md"), /docs\/wordmark\.svg/, "the README header shows the wordmark");
});
