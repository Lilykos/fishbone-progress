// The Tidemark mark, drawn at the left of the run header, with the title and the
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
  assert.equal(drawn.props["aria-label"], "Tidemark logo");
  const svg = drawn.props.dangerouslySetInnerHTML.__html as string;
  assert.match(svg, /^<svg[^>]*viewBox="-192.25 -207 448.5 448.5"/, "a real svg document");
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
