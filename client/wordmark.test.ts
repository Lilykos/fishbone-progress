// The fishbone wordmark beside the 37px logo in every header: one image named fishbone
// Progress, drawn inline at 37 x (viewBox height / 100) px so its top meets the logo's top and
// the name's baseline the logo's bottom, the name in the theme's foreground and "fishbone" in
// its muted colour.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { orcaTheme } from "@getpaseo/plugin/client";
import { WORDMARK_SVG } from "./wordmark-svg.ts";
import { BrandLockup, LOCKUP_GAP, LOGO_SIZE, Wordmark, wordmarkSize } from "./wordmark.tsx";

const colors = orcaTheme.colors;

async function render(element: React.ReactElement) {
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  return { container, stop: () => act(async () => root.unmount()) };
}

test("the panel's wordmark is branding/fishbone/wordmark.svg, byte for byte", async () => {
  assert.equal(WORDMARK_SVG, (await readFile(new URL("../branding/fishbone/wordmark.svg", import.meta.url), "utf8")).trim());
});

test("the logo is 37px, 15% smaller than the 48px it was, with the wordmark 10px to its right", () => {
  assert.equal(LOGO_SIZE, 37);
  assert.equal(LOCKUP_GAP, 10);
  const [, width, height] = WORDMARK_SVG.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!.map(Number);
  const size = wordmarkSize();
  assert.ok(Math.abs(size.height - (37 * height) / 100) < 0.01, `drawn at 37 x viewBox height / 100 (${size.height})`);
  assert.ok(Math.abs(size.width - (37 * width) / 100) < 0.01, `in proportion (${size.width})`);
  assert.ok(size.height > 37, "taller than the logo: the descenders hang below its bottom");
});

test("the wordmark is one image named fishbone Progress, no tab stop, coloured by the theme", async () => {
  const { container, stop } = await render(h(Wordmark, { colors }));
  try {
    const image = container.querySelector("[role='img']") as HTMLElement;
    assert.equal(image.getAttribute("aria-label"), "fishbone Progress");
    assert.equal(container.querySelectorAll("[role='img']").length, 1, "the svg inside is not a second image");
    assert.equal(image.hasAttribute("tabindex"), false);
    assert.equal(container.querySelector("svg")?.getAttribute("aria-hidden"), "true");
    assert.equal(container.querySelector("title"), null, "no <title>: it would show as a tooltip");
    assert.doesNotMatch(image.innerHTML, /<script|<image|<text|href=|\sid="|font-family/, "nothing that loads, runs or needs a font, and no id to clash with the page's");
    assert.equal(image.style.color, colors.foreground, "the name is the theme's foreground (currentColor)");
    assert.equal(image.style.getPropertyValue("--fb-wm-faded"), colors.foregroundMuted, "fishbone is the muted foreground");
    const { width, height } = wordmarkSize();
    assert.equal(image.style.height, `${height}px`);
    assert.equal(image.style.width, `${width}px`);
    assert.equal(container.querySelector("svg")?.getAttribute("height"), String(height));
  } finally {
    await stop();
  }
});

test("the lockup puts the logo, the wordmark and the gear in one row; as a heading it is named fishbone Progress", async () => {
  const gear = h("button", { "aria-label": "gear" }, "⚙");
  const { container, stop } = await render(h(BrandLockup, { colors, gear, heading: true }));
  try {
    // #302: in the lockup the logo is decorative (aria-hidden, no second announcement);
    // find it by its svg's viewBox, the wrapper that carries its 37px box.
    const logo = [...container.querySelectorAll("svg")].find((svg) => svg.getAttribute("viewBox") === "0 0 512 512")?.parentElement as HTMLElement;
    assert.ok(logo, "the logo is drawn");
    assert.equal(logo.getAttribute("aria-hidden"), "true", "decorative beside the wordmark: one brand announcement (#302)");
    assert.equal(logo.style.width, "37px");
    const heading = container.querySelector("[role='heading'], h1, h2") as HTMLElement;
    assert.ok(heading, "the wordmark is the heading when no run title is drawn");
    assert.equal(heading.querySelector("[role='img']")?.getAttribute("aria-label"), "fishbone Progress");
    const row = logo.parentElement!;
    assert.ok(row.contains(heading) && row.contains(container.querySelector("button")), "logo, wordmark and gear share the row");
  } finally {
    await stop();
  }
  const plain = await render(h(BrandLockup, { colors }));
  try {
    assert.equal(plain.container.querySelector("[role='heading'], h1, h2"), null, "with a run title below, the wordmark is not a heading");
  } finally {
    await plain.stop();
  }
});
