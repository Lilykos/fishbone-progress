// The Progress mark, drawn at the left of the run header, with the title and the
// workspace's name beside it (owner request).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

test("the logo is the plugin's own mark, drawn as an inline SVG (an image from a data URI never painted in Orca)", () => {
  const h = clientHarness(directory, { react: React, "react-native": { Image: "Image", Text: "Text", View: "View", Platform: { OS: "web" } } });
  const { Logo } = h.load("client/logo");
  const drawn = Logo({ size: 40 }) as { type: string; props: Record<string, any> };
  assert.equal(drawn.type, "div", "a plain element holding the svg, as the agent marks are");
  assert.equal(drawn.props.role, "img");
  assert.equal(drawn.props["aria-label"], "Progress logo");
  const svg = drawn.props.dangerouslySetInnerHTML.__html as string;
  assert.match(svg, /^<svg[^>]*viewBox="-1 40 460 460"/, "a real svg document");
  assert.match(svg, /width="40" height="40"/, "drawn at the asked size");
  assert.doesNotMatch(svg, /<script|<image|href=/, "nothing that loads or runs");
  assert.doesNotMatch(svg, /<rect/, "no tile behind the mark: it floats on the panel");
  assert.equal(drawn.props.style.width, 40);
  assert.equal(drawn.props.style.height, 40);
});

test("the panel's mark is the plugin's icon.svg, byte for byte", async () => {
  const { readFile } = await import("node:fs/promises");
  const { LOGO_SVG } = await import("./logo-svg.ts");
  assert.equal(LOGO_SVG, (await readFile(new URL("../icon.svg", import.meta.url), "utf8")).trim());
});

test("the tick sits well inside the orca, clear of its outline, so it does not read as part of the whale (owner request)", async () => {
  const { readFile } = await import("node:fs/promises");
  const svg = await readFile(new URL("../icon.svg", import.meta.url), "utf8");
  const tick = svg.match(/<path fill="none" stroke="#ffffff" stroke-width="(\d+)"[^>]*d="([^"]+)"/);
  assert.ok(tick, "the tick is the one white open stroke");
  const width = Number(tick[1]);
  const points = [...tick[2].matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((match) => [Number(match[1]), Number(match[2])]);
  assert.equal(points.length, 3, "a tick has three points");
  assert.ok(width <= 36, `a slimmer stroke than the first 50 (was ${width})`);
  const right = Math.max(...points.map(([x]) => x)) + width / 2;
  // The body ends at x = 242, and its white outline is 17 further in on each side: the tick stops at 200.
  assert.ok(right <= 200, `the tick ends well short of the body's edge and outline (reaches ${right})`);
  const top = Math.min(...points.map(([, y]) => y)) - width / 2;
  assert.ok(top >= -52, `and clear of the body's top edge and the eye patch (reaches ${top})`);
});
