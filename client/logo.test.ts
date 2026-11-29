// The Progress mark, drawn at the left of the run header, with the title and the
// workspace's name beside it (owner request).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

test("the logo is the plugin's own mark, drawn from an inline SVG so the panel needs no network", () => {
  const h = clientHarness(directory, { react: React, "react-native": { Image: "Image", Text: "Text", View: "View", Platform: { OS: "web" } } });
  const { Logo } = h.load("client/logo");
  const drawn = Logo({ size: 40 }) as { type: string; props: Record<string, any> };
  assert.equal(drawn.type, "Image");
  assert.equal(drawn.props.accessibilityLabel, "Progress logo");
  assert.match(drawn.props.source.uri, /^data:image\/svg\+xml/);
  const svg = decodeURIComponent(drawn.props.source.uri.replace(/^data:image\/svg\+xml;utf8,/, ""));
  assert.match(svg, /^<svg[^>]*viewBox/, "a real svg document");
  assert.doesNotMatch(svg, /<rect[^>]*fill="[^"]*"[^>]*width="512"/, "no tile behind the mark: it floats on the panel");
  assert.equal(drawn.props.style.width, 40);
  assert.equal(drawn.props.style.height, 40);
});

test("the panel's mark is the plugin's icon.svg, byte for byte", async () => {
  const { readFile } = await import("node:fs/promises");
  const { LOGO_SVG } = await import("./logo-svg.ts");
  assert.equal(LOGO_SVG, (await readFile(new URL("../icon.svg", import.meta.url), "utf8")).trim());
});
