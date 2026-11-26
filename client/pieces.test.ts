import assert from "node:assert/strict";
import test from "node:test";
import { FileChangedError, loadPieces } from "./pieces.ts";

const base64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");

test("loadPieces rejects a changed byte count as FileChangedError", async () => {
  await assert.rejects(
    loadPieces({ bytes: 4, mimeType: "video/mp4", readPiece: async () => ({ data: base64([1, 2, 3, 4]), bytes: 5 }), onProgress() {} }),
    FileChangedError,
  );
});

test("loadPieces rejects empty and truncated pieces as FileChangedError", async () => {
  await assert.rejects(
    loadPieces({ bytes: 4, mimeType: "video/mp4", readPiece: async () => ({ data: "", bytes: 4 }), onProgress() {} }),
    FileChangedError,
    "an empty piece before the advertised end is a changed file",
  );

  let reads = 0;
  await assert.rejects(
    loadPieces({
      bytes: 4,
      mimeType: "video/mp4",
      readPiece: async () => (reads++ === 0 ? { data: base64([1, 2]), bytes: 4 } : { data: "", bytes: 4 }),
      onProgress() {},
    }),
    FileChangedError,
    "a truncated sequence ending before the advertised byte count is rejected",
  );
});
