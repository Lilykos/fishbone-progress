// #208: the panel's small uppercase labels (RUNNING, UPDATED, TOOK, DONE, WORKED,
// ESTIMATED) are 9.5px in the muted foreground. Text this small gets no large-text
// exception, so each label must reach 4.5:1 on every surface it can sit on. The
// palettes are read from the browser fixture, the one the browser checks paint with,
// so the numbers here are the numbers those checks see.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { orcaTheme } from "@getpaseo/plugin/client";
import { contrastRatio, mixHex } from "../test-support/contrast.ts";
import { INK_SHARE, TINT_SHARE, WASH_SHARE } from "./surfaces.ts";
import { labelColor, LABEL_INK } from "./ticket-colors.ts";
import { FACT_LABEL_SIZE } from "./type-sizes.ts";

const fixture = readFileSync(fileURLToPath(new URL("../test-support/browser-hierarchy-fixture.tsx", import.meta.url)), "utf8");

// The `--orca-*` colours of one palette block: the light `:root` or the dark one.
function palette(selector: string): Record<string, string> {
  const block = fixture.slice(fixture.indexOf(selector));
  const body = block.slice(block.indexOf("{") + 1, block.indexOf("}"));
  return Object.fromEntries([...body.matchAll(/--orca-([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));
}

const light = palette("  :root {");
const dark = palette(':root[data-theme="dark"] {');

// The labels RUNNING, UPDATED, TOOK, DONE, WORKED and ESTIMATED all draw in the one
// muted colour, on the surfaces a fact can sit on: the panel's background, and a
// working row's card (the row's own surface1, which is --orca-card).

for (const [name, colors] of [["light", light], ["dark", dark]] as const) {
  test(`the ${name} palette's fact labels reach 4.5:1 on the panel background and on a working row's card`, () => {
    assert.equal(FACT_LABEL_SIZE, 9.5, "the label size these pairs are checked at");
    assert.ok(colors.background && colors.card && colors["muted-foreground"], `the ${name} palette has its colours`);
    for (const surface of ["background", "card"] as const) {
      const ratio = contrastRatio(colors["muted-foreground"], colors[surface]);
      assert.ok(
        ratio >= 4.5,
        `the ${FACT_LABEL_SIZE}px fact labels (${name}) are ${ratio.toFixed(2)}:1 on --orca-${surface} (${colors[surface]}); need 4.5:1`,
      );
    }
  });
}

// #245: the livelier panel's marks. A stage pill and a stat tile draw their
// state's ink (the hue mixed with the foreground) on a tint of that hue over the surface
// they rest on; the tint is a colour over a surface, so the pair checked is the composite.
// Every hue the marks use, on every surface a row can paint (the panel, a working row's
// card, a hovered row's muted), in the light and dark fixture palettes and the owner's own
// Orca theme. The status hues are the adapter's fallbacks, which no fixture overrides.

const headerFixture = readFileSync(fileURLToPath(new URL("../test-support/browser-header-fixture.tsx", import.meta.url)), "utf8");
function headerPalette(selector: string): Record<string, string> {
  const block = headerFixture.slice(headerFixture.indexOf(selector));
  const body = block.slice(block.indexOf("{") + 1, block.indexOf("}"));
  return Object.fromEntries([...body.matchAll(/--orca-([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));
}
const fallback = (token: string) => /#[0-9a-f]{6}/i.exec(token)![0];
const status = { success: fallback(orcaTheme.colors.statusSuccess), warning: fallback(orcaTheme.colors.statusWarning), danger: fallback(orcaTheme.colors.statusDanger) };
const palettes = [
  ["light", headerPalette("  :root {")],
  ["dark", headerPalette(':root[data-theme="dark"] {')],
  ["Orca dark", headerPalette(':root[data-theme="orca"] {')],
  ["hierarchy light", light],
  ["hierarchy dark", dark],
] as const;

for (const [name, colors] of palettes) {
  test(`the ${name} palette's chips, stage pills and stat tiles keep their ink at 4.5:1 on their own tint, on every row surface`, () => {
    assert.ok(colors.background && colors.card && colors.foreground && colors.primary && colors["muted-foreground"], `the ${name} palette has its colours`);
    const hues = { accent: colors.primary, ...status, muted: colors["muted-foreground"] };
    const surfaces = { background: colors.background, card: colors.card, muted: colors.muted ?? colors.card };
    for (const [hueName, hue] of Object.entries(hues)) {
      const ink = mixHex(hue, colors.foreground, INK_SHARE);
      for (const [surfaceName, surface] of Object.entries(surfaces)) {
        const ratio = contrastRatio(ink, mixHex(hue, surface, TINT_SHARE));
        assert.ok(ratio >= 4.5, `${name}: ${hueName} ink ${ink} on its tint over --orca-${surfaceName} is ${ratio.toFixed(2)}:1; need 4.5:1`);
      }
    }
  });

  test(`the ${name} palette's header text keeps 4.5:1 on the accent wash`, () => {
    const washed = mixHex(colors.primary, colors.background, WASH_SHARE);
    for (const token of ["foreground", "muted-foreground"] as const) {
      const ratio = contrastRatio(colors[token], washed);
      assert.ok(ratio >= 4.5, `${name}: --orca-${token} on the header's wash (${washed}) is ${ratio.toFixed(2)}:1; need 4.5:1`);
    }
  });
}

// #255: QUIET (amber) and FINISHED (green) are small text. On a light panel the theme's own
// amber and green measured 2.20:1 and 3.16:1, so a light panel takes the deeper shades in
// labelColor, which clear 4.5:1 on every surface a label can sit on: the panel, a card and a
// hovered row. The light fixtures' surfaces are the ones the browser checks paint with.
const lightSurfaces = [
  ["hierarchy light", light],
  ["header light", headerPalette("  :root {")],
] as const;

for (const [name, colors] of lightSurfaces) {
  test(`the ${name} palette's QUIET and FINISHED labels reach 4.5:1 on the panel, a card and a hovered row`, () => {
    for (const ink of [LABEL_INK.finished, LABEL_INK.waiting]) {
      for (const surface of ["background", "card", "muted"] as const) {
        const ratio = contrastRatio(ink, colors[surface]!);
        assert.ok(ratio >= 4.5, `${name}: the label ${ink} on --orca-${surface} (${colors[surface]}) is ${ratio.toFixed(2)}:1; need 4.5:1`);
      }
    }
  });
}

test("a light panel draws QUIET and FINISHED in the deeper shades, and a dark panel keeps the theme's own colours", () => {
  const themed = { surface0: "#ffffff", surface1: "#f6f6f6", surface2: "#ececec", border: "#d4d4d4", foreground: "#18181b", foregroundMuted: "#666666", accent: "#2563eb", accentForeground: "#ffffff", statusSuccess: "#30a46c", statusWarning: "#e2a336", statusDanger: "#e5484d" };
  assert.equal(labelColor(themed, "finished", null), LABEL_INK.finished);
  assert.equal(labelColor(themed, "waiting", null), LABEL_INK.waiting);
  const dark = { ...themed, surface0: "#111113", surface1: "#1b1b1f", surface2: "#26262b", foreground: "#f4f4f5", foregroundMuted: "#a1a1aa" };
  assert.equal(labelColor(dark, "finished", null), themed.statusSuccess, "the dark panel keeps the green");
  assert.equal(labelColor(dark, "waiting", null), themed.statusWarning, "the dark panel keeps the amber");
});
