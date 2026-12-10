// The fishbone Progress logo, drawn at the left of every header, with the fishbone wordmark
// beside it (client/wordmark.tsx).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

test("the logo is the fishbone Progress logo, drawn as an inline SVG (an image from a data URI never painted in Orca)", () => {
  const h = clientHarness(directory, { react: React, "react-native": { Image: "Image", Text: "Text", View: "View", Platform: { OS: "web" } } });
  const { Logo } = h.load("client/logo");
  const drawn = Logo({ size: 40 }) as { type: string; props: Record<string, unknown> };
  assert.equal(drawn.type, "div", "a plain element holding the svg, as the agent marks are");
  assert.equal(drawn.props.role, "img");
  assert.equal(drawn.props["aria-label"], "fishbone Progress logo");
  assert.equal(drawn.props.tabIndex, undefined, "an image, never a tab stop");
  const svg = (drawn.props.dangerouslySetInnerHTML as { __html: string }).__html;
  assert.match(svg, /^<svg[^>]*viewBox="0 0 512 512"/, "a real svg document");
  assert.match(svg, /width="40" height="40"/, "drawn at the asked size");
  assert.match(svg, /aria-hidden="true" focusable="false"/, "the svg inside is hidden from assistive tech (#302)");
  assert.doesNotMatch(svg, /<title>|<script|<image|href=|\sid="/, "no title tooltip, nothing that loads or runs, and no id to clash with the page's");
  assert.equal((drawn.props.style as { width: unknown }).width, 40);
  assert.equal((drawn.props.style as { height: unknown }).height, 40);
});

test("beside the wordmark the logo is decorative: hidden from assistive tech, announced by the wordmark alone (#302)", () => {
  const h = clientHarness(directory, { react: React, "react-native": { Image: "Image", Text: "Text", View: "View", Platform: { OS: "web" } } });
  const { Logo } = h.load("client/logo");
  const drawn = Logo({ size: 37, decorative: true }) as { type: string; props: Record<string, unknown> };
  assert.equal(drawn.props["aria-hidden"], "true", "the wrapper hides the logo from assistive tech");
  assert.equal(drawn.props.role, undefined, "no second image role beside the wordmark");
  assert.equal(drawn.props["aria-label"], undefined, "and no second brand name");
  const svg = (drawn.props.dangerouslySetInnerHTML as { __html: string }).__html;
  assert.match(svg, /width="37" height="37"/, "drawn at the lockup size");
});

test("the panel's logo is branding/fishbone/logo.svg, byte for byte", async () => {
  const { readFile } = await import("node:fs/promises");
  const { LOGO_SVG } = await import("./logo-svg.ts");
  assert.equal(LOGO_SVG, (await readFile(new URL("../branding/fishbone/logo.svg", import.meta.url), "utf8")).trim());
});
