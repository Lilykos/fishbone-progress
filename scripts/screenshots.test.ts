// #307: the screenshots driver's pure pieces. The browser work itself (the
// shots in docs/screenshots/) is exercised by running `npm run screenshots`;
// importing the driver here must start nothing, which these checks rely on.
import assert from "node:assert/strict";
import test from "node:test";
import { byText, cwebpCommand, dialogClip, ogWave, SCALE, webpArgs, WIDTH } from "./screenshots.ts";

test("the panel is shot 500 px wide at twice the scale", () => {
  assert.equal(WIDTH, 500);
  assert.equal(SCALE, 2);
});

test("webpArgs builds the lossless, exact cwebp call, output last", () => {
  assert.deepEqual(webpArgs("/tmp/shot.png", "/out/panel-dark.webp"), [
    "-quiet",
    "-lossless",
    "-exact",
    "-z",
    "9",
    "-metadata",
    "none",
    "/tmp/shot.png",
    "-o",
    "/out/panel-dark.webp",
  ]);
});

test("cwebpCommand honours CWEBP_PATH and falls back to cwebp on PATH", () => {
  assert.equal(cwebpCommand({}), "cwebp");
  assert.equal(cwebpCommand({ CWEBP_PATH: "" }), "cwebp", "an empty override is no override");
  assert.equal(cwebpCommand({ CWEBP_PATH: "/opt/homebrew/bin/cwebp" }), "/opt/homebrew/bin/cwebp");
});

test("byText finds an element by its own text, with the text safely quoted", () => {
  assert.equal(
    byText("Tasks"),
    `() => [...document.querySelectorAll("*")].find((node) => [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim() === "Tasks"))`,
  );
  const quoted = byText(`Say "hi"ethyl`);
  assert.ok(quoted.includes(String.raw`"Say \"hi\"ethyl"`), "a quote in the text is escaped, not script");
  assert.ok(!byText("line\nbreak").includes("\n"), "a newline in the text stays inside the string literal");
});

test("ogWave draws the sea's wave across the card at its baseline", () => {
  // 1200 * 0.14 is 168.00000000000003 in floating point, and the path carries
  // it verbatim — browsers read it the same, so it is pinned as drawn.
  assert.equal(ogWave(1200, 34), "M0 34 C 168.00000000000003 12, 312 16, 480 38 S 744 56, 912 36 S 1116 16, 1200 28");
  assert.equal(ogWave(0, 10), "M0 10 C 0 -12, 0 -8, 0 14 S 0 32, 0 12 S 0 -8, 0 4", "a zero width still draws at the baseline");
});

test("dialogClip frames the dialog at the panel width, padded, never above the page", () => {
  assert.deepEqual(dialogClip({ x: 40, y: 100.7, width: 300, height: 200.2 }), { x: 0, y: 98, width: 500, height: 213 });
  assert.deepEqual(dialogClip({ x: 0, y: -5, width: 10, height: 10 }), { x: 0, y: 0, width: 500, height: 22 });
  assert.deepEqual(dialogClip({ x: 0, y: 2, width: 10, height: 0 }), { x: 0, y: 0, width: 500, height: 12 });
});
