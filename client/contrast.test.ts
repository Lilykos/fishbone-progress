// #208: the panel's small uppercase labels (RUNNING, UPDATED, TOOK, DONE, WORKED,
// ESTIMATED) are 9.5px in the muted foreground. Text this small gets no large-text
// exception, so each label must reach 4.5:1 on every surface it can sit on. The
// palettes are read from the browser fixture, the one the browser checks paint with,
// so the numbers here are the numbers those checks see.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { contrastRatio } from "../test-support/contrast.ts";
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
