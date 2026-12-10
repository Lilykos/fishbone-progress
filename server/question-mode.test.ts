// #297 characterization: the question-mode mirror before it moved onto the
// shared JSON-state helpers. A missing, damaged or off-schema mirror reads as
// the default, a stored mode round-trips, and the file is one JSON line.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { DEFAULT_QUESTION_MODE, type QuestionMode } from "../shared/question-modes.ts";
import { stateRoot } from "./store.ts";
import { questionModePath, readQuestionMode, writeQuestionMode } from "./question-mode.ts";

async function fakeHome(t: TestContext): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-question-mode-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

async function writeRaw(home: string, text: string): Promise<void> {
  await mkdir(dirname(questionModePath(home)), { recursive: true });
  await writeFile(questionModePath(home), text);
}

test("no mirror yet reads as the default mode", async (t) => {
  const home = await fakeHome(t);
  assert.equal(await readQuestionMode(home), DEFAULT_QUESTION_MODE);
  assert.equal(stateRoot(home), join(home, ".local", "state", "fishbone-progress"));
});

test("a written mode round-trips, as one JSON line ending in a newline", async (t) => {
  const home = await fakeHome(t);
  for (const mode of ["stop", "work-around", "keep-building"] as QuestionMode[]) {
    await writeQuestionMode(mode, home);
    assert.equal(await readQuestionMode(home), mode, mode);
    const raw = await readFile(questionModePath(home), "utf8");
    assert.ok(raw.endsWith("\n"), `${mode}: newline-terminated (#297)`);
    assert.deepEqual(JSON.parse(raw), { questionMode: mode });
  }
});

test("a damaged or off-schema mirror reads as the default mode", async (t) => {
  const home = await fakeHome(t);
  for (const text of [
    "{ not json",
    "",
    JSON.stringify({ questionMode: "bogus" }),
    JSON.stringify({ questionMode: 42 }),
    JSON.stringify({}),
    JSON.stringify("stop"),
    JSON.stringify(42),
    JSON.stringify(null),
    JSON.stringify(["stop"]),
  ]) {
    await writeRaw(home, text);
    assert.equal(await readQuestionMode(home), DEFAULT_QUESTION_MODE, text);
  }
  await writeRaw(home, JSON.stringify({ questionMode: "stop", extra: true }));
  assert.equal(await readQuestionMode(home), "stop", "unknown fields don't matter");
});
