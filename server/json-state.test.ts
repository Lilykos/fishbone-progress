// #297: one read/write pair for the worker's small JSON state files. The
// question-mode mirror, the What's-new seen version and the last-save status
// all read with a schema or a fallback and write one JSON line atomically;
// these pin that shared behaviour, including the trailing newline every
// writer now ends with.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as z from "zod";
import { readJsonState, writeJsonState } from "./json-state.ts";

const schema = z.object({ seen: z.string() });

async function scratch(t: test.TestContext): Promise<string> {
  const folder = realpathSync(await mkdtemp(join(tmpdir(), "fishbone-progress-json-state-")));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test("a missing, damaged or off-schema file reads as the fallback", async (t) => {
  const folder = await scratch(t);
  const path = join(folder, "state.json");
  assert.deepEqual(await readJsonState(path, schema, { seen: "fallback" }), { seen: "fallback" }, "missing");
  await mkdir(folder, { recursive: true });
  await writeFile(path, "{ not json");
  assert.deepEqual(await readJsonState(path, schema, { seen: "fallback" }), { seen: "fallback" }, "damaged");
  await writeFile(path, JSON.stringify({ seen: 42 }));
  assert.deepEqual(await readJsonState(path, schema, { seen: "fallback" }), { seen: "fallback" }, "off-schema");
  await writeFile(path, JSON.stringify("just a string"));
  assert.deepEqual(await readJsonState(path, schema, { seen: "fallback" }), { seen: "fallback" }, "not an object");
  assert.equal(await readJsonState(join(folder, "absent.json"), schema, null), null, "a null fallback stays null");
});

test("a stored value reads back, with unknown fields left out", async (t) => {
  const folder = await scratch(t);
  const path = join(folder, "state.json");
  await writeFile(path, JSON.stringify({ seen: "1.2.3", extra: true }));
  assert.deepEqual(await readJsonState(path, schema, null), { seen: "1.2.3" });
});

test("writing stores one JSON line ending in a newline, and reading it round-trips", async (t) => {
  const folder = await scratch(t);
  await writeJsonState(folder, "deep/state.json", { seen: "1.2.3" });
  const raw = await readFile(join(folder, "deep", "state.json"), "utf8");
  assert.ok(raw.endsWith("\n"), "every JSON state file ends with a newline (#297)");
  assert.deepEqual(JSON.parse(raw), { seen: "1.2.3" });
  assert.deepEqual(await readJsonState(join(folder, "deep", "state.json"), schema, null), { seen: "1.2.3" });
});

test("writing stays inside its folder, and a mode is honoured when given", async (t) => {
  const folder = await scratch(t);
  await assert.rejects(writeJsonState(folder, "../escaped.json", { seen: "1.2.3" }), /not a name inside/);
  if (process.platform === "win32") return;
  await writeJsonState(folder, "private.json", { seen: "1.2.3" }, { mode: 0o600 });
  assert.equal((await stat(join(folder, "private.json"))).mode & 0o777, 0o600);
});
