// #276: the working indicator styles live in one list (`WORKING_INDICATORS`). Orca
// refuses a save whose value is not in the manifest's enum, so the manifest must
// offer exactly that list, in the same order, with the same default.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_WORKING_INDICATOR, WORKING_INDICATORS, workingIndicatorSettings } from "./settings.ts";

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../orca-plugin.json", import.meta.url)), "utf8")) as {
  contributes: { settings: Array<{ key: string; enum?: unknown[]; default?: unknown }> };
};

test("the manifest offers exactly the styles the panel offers, in the same order (#276)", () => {
  const setting = manifest.contributes.settings.find((entry) => entry.key === "display.workingIndicator");
  assert.ok(setting, "the manifest declares display.workingIndicator");
  assert.deepEqual(setting.enum, [...WORKING_INDICATORS], "Orca accepts every style the Settings dropdown offers");
  assert.equal(setting.default, DEFAULT_WORKING_INDICATOR, "the manifest default is the panel's default");
  assert.ok(WORKING_INDICATORS.includes(DEFAULT_WORKING_INDICATOR), "and the default is one of the styles");
});

test("the panel's schema offers the same list and the same default as the manifest (#276)", () => {
  const values = workingIndicatorSettings.schema.parse({});
  assert.equal(values.workingIndicator, DEFAULT_WORKING_INDICATOR);
  for (const style of WORKING_INDICATORS) {
    assert.equal(workingIndicatorSettings.schema.parse({ workingIndicator: style }).workingIndicator, style, `${style} parses`);
  }
});

// #276: a value saved by an earlier build (`agent`) or one this build never offered reads as
// the spinner, so the Settings section still loads and the row still draws.
test("a stored working indicator this build no longer offers reads as the spinner (#276)", () => {
  for (const stored of ["agent", "mystery", 42, null]) {
    assert.equal(workingIndicatorSettings.schema.parse({ workingIndicator: stored }).workingIndicator, "spinner", `${JSON.stringify(stored)} reads as the spinner`);
  }
});
