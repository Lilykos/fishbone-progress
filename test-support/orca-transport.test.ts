import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import { MAX_PREVIEW_BYTES, PIECE_BYTES } from "../server/open.ts";
import { ORCA_REPLY_BYTES, assertPlainJson, orcaReply } from "./orca-transport.ts";

const encodedBytes = (value: unknown) => Buffer.byteLength(JSON.stringify({ output: value }), "utf8");

test("fake Orca replies round-trip JSON and include the output envelope in the 1 MiB budget", () => {
  const value = { text: "héllo", list: [1, null, true, { ok: "yes" }] };
  assert.deepEqual(orcaReply(value), value);
  assert.throws(() => orcaReply({ data: "x".repeat(ORCA_REPLY_BYTES) }), /1 MiB/);
});

test("the budget counts the output envelope and UTF-8 bytes, not JavaScript string length", () => {
  const overhead = encodedBytes("");
  const exact = "a".repeat(ORCA_REPLY_BYTES - overhead);
  assert.equal(encodedBytes(exact), ORCA_REPLY_BYTES, "the boundary payload fills the budget exactly");
  assert.equal(orcaReply(exact), exact);
  assert.throws(() => orcaReply(exact + "a"), /1 MiB/);

  // Escaping-heavy HTML: 400k characters, but 1.2 MiB once UTF-8 encoded.
  const html = `<p>${"字".repeat(400_000)}</p>`;
  assert.ok(html.length < ORCA_REPLY_BYTES, "a .length check would accept it");
  assert.throws(() => orcaReply(html), /1 MiB/, "the UTF-8 byte budget refuses it");
  assert.throws(() => orcaReply({ html }), /1 MiB/, "the envelope is counted too");
});

test("realistic #41 and #46 replies fit the encoded transport budget", () => {
  // #41: a binary preview piece is base64, one old piece at a time.
  const piece = { mimeType: "video/mp4", bytes: PIECE_BYTES, data: Buffer.alloc(PIECE_BYTES, 0x5a).toString("base64") };
  assert.deepEqual(orcaReply(piece), piece);
  assert.ok(encodedBytes(orcaReply(piece)) <= ORCA_REPLY_BYTES, `${encodedBytes(orcaReply(piece))} bytes`);

  // #41: a full 720 KiB inline image, base64 + JSON overhead.
  const image = { mimeType: "image/png", data: Buffer.alloc(MAX_PREVIEW_BYTES, 1).toString("base64") };
  assert.ok(encodedBytes(orcaReply(image)) <= ORCA_REPLY_BYTES, `${encodedBytes(orcaReply(image))} bytes`);

  // #46: an HTML page just under its 900 KiB UTF-8 payload budget.
  const page = { name: "report.html", html: `<p>${"字".repeat(300_000)}</p>` };
  assert.ok(Buffer.byteLength(JSON.stringify(page), "utf8") <= 900 * 1024, "the #46 budget still fits");
  assert.deepEqual(orcaReply(page), page);
});

test("the transport rejects anything that is not plain JSON", () => {
  const cases: [string, unknown][] = [
    ["BigInt", 1n],
    ["Date", new Date("2026-11-26T00:00:00Z")],
    ["Map", new Map([["a", 1]])],
    ["Set", new Set([1])],
    ["function", () => {}],
    ["undefined", undefined],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["undefined property", { ok: undefined }],
    ["nested Date", { when: new Date() }],
  ];
  for (const [label, value] of cases) assert.throws(() => orcaReply(value), /plain JSON/, label);
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => orcaReply(circular), /plain JSON/);
  assert.throws(() => orcaReply({ [Symbol("hidden")]: 1 }), /plain JSON/);
  assert.doesNotThrow(() => assertPlainJson({ text: "ok", list: [1, true, null], nested: { deep: "yes" } }));
});

test("an over-budget reply fails and the same request succeeds once bounded", () => {
  let data = "x".repeat(ORCA_REPLY_BYTES);
  assert.throws(() => orcaReply({ data }), /1 MiB/);
  data = "x".repeat(PIECE_BYTES);
  assert.deepEqual(orcaReply({ data }), { data });
});
