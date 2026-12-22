// #307: the catalog-images driver's pure pieces — the poster composition
// maths, the WebP dimension reading and encoding call, and the closing size
// table. Rendering the posters needs Chrome, the network and cwebp, and is
// what `npm run catalog-images` is for; importing the driver starts none of it.
import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogRow,
  COVER_MAX,
  cwebpCommand,
  DIR_BUDGET,
  H,
  page,
  posters,
  SHOT_MAX,
  shotHtml,
  W,
  water,
  wavePath,
  webpArgs,
  webpSize,
  type Poster,
} from "./catalog-images.ts";

test("the posters are 1600x1000 within Orca's byte limits and the repo's total budget", () => {
  assert.equal(W, 1600);
  assert.equal(H, 1000);
  assert.equal(COVER_MAX, 1024 * 1024, "Orca's cover limit is 1 MiB");
  assert.equal(SHOT_MAX, 1536 * 1024, "Orca's screenshot limit is 1.5 MiB");
  assert.equal(DIR_BUDGET, 2.5 * 1024 * 1024);
});

test("webpArgs builds the lossless, exact cwebp call, output last", () => {
  assert.deepEqual(webpArgs("/tmp/cover.png", "/out/cover.webp"), [
    "-quiet",
    "-lossless",
    "-exact",
    "-z",
    "9",
    "-metadata",
    "none",
    "/tmp/cover.png",
    "-o",
    "/out/cover.webp",
  ]);
});

test("cwebpCommand honours CWEBP_PATH and falls back to cwebp on PATH", () => {
  assert.equal(cwebpCommand({}), "cwebp");
  assert.equal(cwebpCommand({ CWEBP_PATH: "" }), "cwebp", "an empty override is no override");
  assert.equal(cwebpCommand({ CWEBP_PATH: "/usr/local/bin/cwebp" }), "/usr/local/bin/cwebp");
});

// A minimal WebP header per chunk kind, holding only the fields webpSize
// reads: the fourcc, then each format's own dimension words.
function header(kind: "VP8X" | "VP8L" | "VP8 ", width: number, height: number): Buffer {
  const bytes = Buffer.alloc(32);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  bytes.write(kind, 12, "ascii");
  if (kind === "VP8X") {
    // Canvas width/height minus one, 24 bits each, after the chunk size and flags.
    bytes.writeUIntLE(width - 1, 12 + 12, 3);
    bytes.writeUIntLE(height - 1, 12 + 15, 3);
  } else if (kind === "VP8L") {
    bytes[12 + 8] = 0x2f;
    bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 12 + 9);
  } else {
    // Frame tag, start code, then width and height with their 2 scale bits above.
    bytes.writeUInt16LE(width, 12 + 14);
    bytes.writeUInt16LE(height, 12 + 16);
  }
  return bytes;
}

test("webpSize reads the pixel size out of each WebP chunk kind", () => {
  assert.deepEqual(webpSize(header("VP8X", 1600, 1000)), { width: 1600, height: 1000 });
  assert.deepEqual(webpSize(header("VP8L", 1600, 1000)), { width: 1600, height: 1000 });
  assert.deepEqual(webpSize(header("VP8 ", 1600, 1000)), { width: 1600, height: 1000 });
  assert.deepEqual(webpSize(header("VP8X", 1, 1)), { width: 1, height: 1 });
  assert.deepEqual(webpSize(header("VP8L", 3, 5)), { width: 3, height: 5 });
  assert.throws(() => webpSize(Buffer.from("RIFF\0\0\0\0WEBPgarbage")), /no supported VP8 chunk/);
  for (const kind of ["VP8X", "VP8L", "VP8 "]) {
    assert.throws(() => webpSize(Buffer.from("RIFF\0\0\0\0WEBP" + kind)), /truncated VP8.*header/);
  }
});

test("shotHtml scales a shot's crop to its drawn width, with the defaults a plain shot takes", () => {
  const html = shotHtml({ src: "file:///shots/panel.webp", crop: { x: 10, y: 20, width: 100, height: 50 }, left: 5, top: 6, width: 200 });
  assert.equal(
    html,
    `<div class="shot" style="left:5px;top:6px;width:200px;height:100px;z-index:1;border-radius:18px">
    <div style="position:absolute;left:0;top:0;width:100%;height:100px;overflow:hidden">
    <img src="file:///shots/panel.webp" style="width:2000px;left:-20px;top:-40px" alt=""></div>
  </div>`,
  );
});

test("shotHtml extends a filled shot past its crop and honours its z, radius and source width", () => {
  const html = shotHtml({
    src: "file:///shots/panel.webp",
    crop: { x: 0, y: 356, width: 1000, height: 1209 },
    left: 940,
    top: 96,
    width: 540,
    z: 3,
    radius: 14,
    sourceWidth: 500,
    fill: "#ffffff",
    height: 700,
  });
  // Drawn at 0.54x the crop is 653 px tall, so the filled 700 px stands.
  assert.ok(html.includes("height:700px;z-index:3;border-radius:14px;background:#ffffff"), html);
  assert.ok(html.includes("height:653px;overflow:hidden"), "only the crop's own height shows the source");
  assert.ok(html.includes("width:270px;left:0px;top:-192px"), html);
});

test("wavePath repeats across the poster width and past both edges", () => {
  const d = wavePath(660);
  assert.ok(d.startsWith("M-40 660 C"), d);
  assert.ok(d.endsWith("1760 660"), "the last segment lands past the 1600 px right edge, as the first starts past the left");
  assert.equal(d.match(/ C/g)?.length, 9, "200 px steps from -40 to past 1600");
  const controls = [...d.matchAll(/C\d+ (\d+) \d+ (\d+) \d+ (\d+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  assert.deepEqual(controls[0], [648, 648, 660], "the first rise is 12 px above the baseline");
  assert.deepEqual(controls[1], [672, 672, 660], "the next falls 12 px below it");
});

test("water fills below its wave in the sea colour and strokes the line in glass green", () => {
  const svg = water(862);
  assert.ok(svg.includes(`<svg class="water" viewBox="0 0 1600 1000" width="1600" height="1000" aria-hidden="true">`), svg);
  assert.ok(svg.includes(`fill="var(--sea)"`), svg);
  assert.ok(svg.includes(`stroke="var(--glass)" stroke-width="16"`), svg);
  assert.ok(svg.includes("Z\" fill=\"var(--sea)\""), "the filled path closes down past the poster's bottom");
  assert.ok(svg.endsWith("\n  </svg>"), svg);
});

test("page gives the cover its lockup and line, and a screenshot its headline and signature", () => {
  const cover: Poster = { name: "cover", kind: "cover", headline: "A live progress dashboard", html: "<b>shots</b>", waterline: 660 };
  const coverPage = page(cover, "file:///wordmark.svg", "file:///wordmark-dark.svg");
  assert.ok(coverPage.includes(`<img class="lockup" src="file:///wordmark.svg" alt="">`), coverPage);
  assert.ok(coverPage.includes(`<p class="line">A live progress dashboard</p>`), coverPage);
  assert.ok(!coverPage.includes("<h1>"), "the cover carries no headline heading");
  assert.ok(!coverPage.includes("wordmark-dark"), "the cover signs with the light wordmark only");
  assert.ok(coverPage.includes("<b>shots</b>"), "the poster's own shots are in the body");

  const shot: Poster = { name: "1-tasks", kind: "screenshot", headline: "Every task at a glance", html: "<b>shots</b>", waterline: 862 };
  const shotPage = page(shot, "file:///wordmark.svg", "file:///wordmark-dark.svg");
  assert.ok(shotPage.includes(`<h1>Every task at a glance</h1>`), shotPage);
  assert.ok(shotPage.includes(`<img class="sign" src="file:///wordmark-dark.svg" alt="">`), shotPage);
  assert.ok(!shotPage.includes(`class="lockup"`), "a screenshot carries no lockup (the style still defines the class)");
  assert.ok(!shotPage.includes(`<p class="line">`), "and no cover line under the water");
});

test("posters are the cover and the three catalog screenshots, over their stated waterlines", () => {
  const all = posters();
  assert.deepEqual(
    all.map((poster) => [poster.name, poster.kind, poster.headline, poster.waterline]),
    [
      ["cover", "cover", "A live progress dashboard for every worktree", 660],
      ["1-tasks", "screenshot", "Every task at a glance", 862],
      ["2-question", "screenshot", "Agents ask. You answer.", 862],
      ["3-story", "screenshot", "Every task keeps its story", 862],
    ],
  );
  const srcs = (poster: Poster) => [...poster.html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs(all[0]!), [expectPath("panel-light.webp")]);
  assert.deepEqual(srcs(all[1]!), [expectPath("panel-light.webp")]);
  assert.deepEqual(srcs(all[2]!), [expectPath("question-dark.webp"), expectPath("question-light.webp")]);
  assert.deepEqual(srcs(all[3]!), [expectPath("ticket-dialog-dark.webp"), expectPath("panel-light.webp")]);
});

function expectPath(name: string): string {
  return posters()[0]!.html.match(/src="([^"]+)"/)![1]!.replace("panel-light.webp", name);
}

test("catalogRow judges a poster against Orca's limits for its kind", () => {
  assert.equal(catalogRow("cover.webp", 1600, 1000, COVER_MAX).ok, true, "the cover at its limit passes");
  assert.equal(catalogRow("cover.webp", 1600, 1000, COVER_MAX + 1).ok, false, "one byte over the cover limit fails");
  assert.equal(catalogRow("1-tasks.webp", 1600, 1000, SHOT_MAX).ok, true, "a screenshot at its larger limit passes");
  assert.equal(catalogRow("1-tasks.webp", 1600, 1000, COVER_MAX + 1).ok, true, "past the cover limit is still within a screenshot's");
  assert.equal(catalogRow("1-tasks.webp", 1599, 1000, 10).ok, false, "wrong pixels fail at any size");
  assert.equal(catalogRow("cover-notes.webp", 1600, 1000, COVER_MAX + 1).ok, false, "a name starting with `cover` takes the cover limit");
});

test("catalogRow prints the table line: name, pixels, KB, limit and verdict", () => {
  const { ok, text } = catalogRow("cover.webp", 1600, 1000, COVER_MAX);
  assert.equal(ok, true);
  assert.equal(text, `${"cover.webp"}${" ".repeat(13)}1600x1000${" ".repeat(3)}1024 KB  limit 1024 KB  ok`);
  assert.ok(catalogRow("3-story.webp", 800, 500, 2048).text.endsWith("limit 1536 KB  OVER"));
});
