import assert from "node:assert/strict";
import test from "node:test";
import { formatBytes, oneLine } from "./format.ts";

// F6 (fix round 2): a comment reaches an agent's terminal through `show` and the
// recap, so it must carry nothing a terminal would take as a key. One definition,
// shared with the answer delivery (#47).
test("oneLine drops C0, DEL and C1 controls, turns line breaks into spaces and trims", () => {
  assert.equal(oneLine("Fix \u001b[31mthe header\u001b[0m"), "Fix [31mthe header[0m", "ESC itself goes; the printable part of the sequence is text");
  assert.equal(oneLine("a\u009b2Jb"), "a2Jb", "the 8-bit CSI (U+009B) is a control character, not text");
  assert.equal(oneLine("one\r\ntwo"), "one two", "a bare CR could overwrite a terminal line");
  assert.equal(oneLine("  many   spaces  "), "many spaces", "runs of spaces collapse and the ends are trimmed");
  assert.equal(oneLine("tab\there"), "tab here");
  assert.equal(oneLine("bell\u0007del\u007f"), "belldel");
  assert.equal(oneLine("plain words and emoji ✓"), "plain words and emoji ✓", "ordinary text keeps its characters");
  assert.equal(oneLine("\u0000\u0007\r\n"), "", "a comment of nothing but controls has nothing left");
});

// #298: one byte formatter for the panel's messages and the command's. KiB
// rounds up (a partly-used KiB is still shown as one), MiB to one decimal —
// exactly what open.ts showed, and what cli.ts's mib() showed for the sizes
// it is only ever called with (past a 32 MiB limit).
test("formatBytes shows KiB rounded up below a MiB and MiB to one decimal at and above it", () => {
  assert.equal(formatBytes(0), "0 KiB");
  assert.equal(formatBytes(1), "1 KiB");
  assert.equal(formatBytes(1023), "1 KiB");
  assert.equal(formatBytes(1024), "1 KiB");
  assert.equal(formatBytes(1025), "2 KiB");
  assert.equal(formatBytes(720 * 1024), "720 KiB");
  assert.equal(formatBytes(1024 * 1024 - 1), "1024 KiB");
  assert.equal(formatBytes(1024 * 1024), "1.0 MiB");
  assert.equal(formatBytes(32 * 1024 * 1024), "32.0 MiB", "the snapshot limit reads as mib() read it");
  assert.equal(formatBytes(32 * 1024 * 1024 + 1), "32.0 MiB", "one byte past it still reads the same, as mib() did");
});
