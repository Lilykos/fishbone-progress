// The panel and the PDF editor run in Orca's browser frames, where Node's `global`
// doesn't exist. React Native's Animated reads `global.cancelAnimationFrame` when an
// animation stops, which blanked the panel after pressing Copy. jsdom tests can't see
// this, because Node defines `global`, so check the committed bundles themselves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const bundle of ["panel/app.js", "editor/app.js"]) {
  test(`${bundle} never reads Node's global`, () => {
    const code = readFileSync(new URL(`../${bundle}`, import.meta.url), "utf8");
    const uses = code.match(/(?<![\w$.])global\s*[.[]/g) ?? [];
    assert.deepEqual(uses, [], `${bundle} reads global ${uses.length} times`);
  });
}
