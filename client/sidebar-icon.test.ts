// #253 follow-up (T18): the sidebar icon is the owner's option 3, a bolder, bigger
// glyph that fills its 24-unit box. These checks read the panel icon from
// orca-plugin.json and keep it a single fill path that uses the box well.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

type Icon = { path: unknown; viewBox: unknown; mode: unknown };

const manifest = JSON.parse(
  await readFile(new URL("../orca-plugin.json", import.meta.url), "utf8"),
) as { contributes: { panels: Array<{ id: string; icon: unknown }> } };
const panel = manifest.contributes.panels[0];
const icon = panel.icon as Icon;

// Tokenize SVG path data into command letters and numbers.
function tokenize(d: string): string[] {
  return d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
}

// Bounding box of a path made of M L H V C S Q T Z (absolute or relative).
// Curves are sampled, so the box is the drawn extent rather than the control hull.
function bbox(d: string): { minX: number; minY: number; maxX: number; maxY: number } {
  const t = tokenize(d);
  let i = 0;
  let cmd = "";
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: [number, number] | null = null;
  let lastQCtrl: [number, number] | null = null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (px: number, py: number) => {
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
  };
  const num = () => {
    const v = t[i++];
    if (v === undefined || /[A-Za-z]/.test(v)) throw new Error(`expected number at token ${i}`);
    return Number(v);
  };
  const isCmd = () => i < t.length && /[A-Za-z]/.test(t[i]);
  const STEPS = 32;
  while (i < t.length) {
    if (isCmd()) cmd = t[i++];
    else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (up === "Z") {
      x = sx;
      y = sy;
      add(x, y);
      lastCtrl = lastQCtrl = null;
      continue;
    }
    if (up === "M") {
      x = ox + num();
      y = oy + num();
      sx = x;
      sy = y;
      add(x, y);
      lastCtrl = lastQCtrl = null;
    } else if (up === "L") {
      x = ox + num();
      y = oy + num();
      add(x, y);
      lastCtrl = lastQCtrl = null;
    } else if (up === "H") {
      x = (rel ? x : 0) + num();
      add(x, y);
      lastCtrl = lastQCtrl = null;
    } else if (up === "V") {
      y = (rel ? y : 0) + num();
      add(x, y);
      lastCtrl = lastQCtrl = null;
    } else if (up === "C" || up === "S") {
      let c1x: number;
      let c1y: number;
      if (up === "C") {
        c1x = ox + num();
        c1y = oy + num();
      } else {
        c1x = lastCtrl ? 2 * x - lastCtrl[0] : x;
        c1y = lastCtrl ? 2 * y - lastCtrl[1] : y;
      }
      const c2x = ox + num();
      const c2y = oy + num();
      const ex = ox + num();
      const ey = oy + num();
      for (let s = 1; s <= STEPS; s++) {
        const u = s / STEPS;
        const v = 1 - u;
        add(
          v ** 3 * x + 3 * v * v * u * c1x + 3 * v * u * u * c2x + u ** 3 * ex,
          v ** 3 * y + 3 * v * v * u * c1y + 3 * v * u * u * c2y + u ** 3 * ey,
        );
      }
      lastCtrl = [c2x, c2y];
      lastQCtrl = null;
      x = ex;
      y = ey;
    } else if (up === "Q" || up === "T") {
      let qx: number;
      let qy: number;
      if (up === "Q") {
        qx = ox + num();
        qy = oy + num();
      } else {
        qx = lastQCtrl ? 2 * x - lastQCtrl[0] : x;
        qy = lastQCtrl ? 2 * y - lastQCtrl[1] : y;
      }
      const ex = ox + num();
      const ey = oy + num();
      for (let s = 1; s <= STEPS; s++) {
        const u = s / STEPS;
        const v = 1 - u;
        add(v * v * x + 2 * v * u * qx + u * u * ex, v * v * y + 2 * v * u * qy + u * u * ey);
      }
      lastQCtrl = [qx, qy];
      lastCtrl = null;
      x = ex;
      y = ey;
    } else {
      throw new Error(`unsupported path command ${cmd}`);
    }
  }
  return { minX, minY, maxX, maxY };
}

test("the sidebar icon is an object with one fill path, a viewBox and mode fill", () => {
  assert.equal(typeof icon, "object", "panel icon must be an object, not a file name");
  assert.deepEqual(Object.keys(icon).sort(), ["mode", "path", "viewBox"]);
  assert.equal(icon.mode, "fill");
  assert.equal(typeof icon.path, "string", "one path string, not a list");
  assert.equal(typeof icon.viewBox, "string");
});

test("the sidebar icon path is one bounded M-started path of plain path data", () => {
  const d = icon.path as string;
  assert.ok(d.length <= 4096, `path is ${d.length} characters, limit 4096`);
  assert.match(d, /^M/, "path data starts with M");
  assert.match(d, /^[MLHVCSQTAZmlhvcsqtazEe0-9 ,.\-]+$/, "only path commands, digits, separators");
});

test("the sidebar icon viewBox is square-ish and at most 48 units a side", () => {
  const [, , w, h] = (icon.viewBox as string).trim().split(/\s+/).map(Number);
  assert.ok(w > 0 && h > 0, "viewBox has a positive width and height");
  assert.ok(w <= 48 && h <= 48, `viewBox ${w}x${h} exceeds 48 a side`);
});

test("the sidebar icon fills at least 92% of its viewBox in the longer direction", () => {
  const [vx, vy, w, h] = (icon.viewBox as string).trim().split(/\s+/).map(Number);
  const b = bbox(icon.path as string);
  const fillX = (b.maxX - b.minX) / w;
  const fillY = (b.maxY - b.minY) / h;
  const fill = Math.max(fillX, fillY);
  assert.ok(
    fill >= 0.92,
    `longer side fills ${(fill * 100).toFixed(1)}% of the viewBox (x ${(fillX * 100).toFixed(1)}%, y ${(fillY * 100).toFixed(1)}%), need 92%`,
  );
  assert.ok(b.minX >= vx - 0.5 && b.minY >= vy - 0.5, "the glyph does not start outside its box");
  assert.ok(b.maxX <= vx + w + 0.5 && b.maxY <= vy + h + 0.5, "the glyph does not run outside its box");
});
