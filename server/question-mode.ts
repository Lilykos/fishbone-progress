// The question mode lives in Orca's plugin settings, which only the worker can
// read. It mirrors the mode into a file the fishbone-progress command can read on its
// own.
import { homedir } from "node:os";
import { join } from "node:path";
import * as z from "zod";
import type { PluginSettings } from "@getpaseo/plugin/server";
import { DEFAULT_QUESTION_MODE, QUESTION_MODES, type QuestionMode } from "../shared/question-modes.ts";
import type { questionSettings } from "../shared/settings.ts";
import { readJsonState, writeJsonState } from "./json-state.ts";
import { stateRoot } from "./store.ts";
import { removeIn } from "./system.ts";

const mirrorSchema = z.object({ questionMode: z.enum(QUESTION_MODES) });

const SETTINGS_NAME = "settings.json";

// Exported for tests.
export function questionModePath(home = homedir()): string {
  return join(stateRoot(home), SETTINGS_NAME);
}

// The default unless the mirror says otherwise, so a missing or damaged file
// never lets an agent build ahead of the user.
export async function readQuestionMode(home = homedir()): Promise<QuestionMode> {
  return (await readJsonState(questionModePath(home), mirrorSchema, { questionMode: DEFAULT_QUESTION_MODE })).questionMode;
}

// Exported for tests.
export async function writeQuestionMode(mode: QuestionMode, home = homedir()): Promise<void> {
  await writeJsonState(stateRoot(home), SETTINGS_NAME, { questionMode: mode });
}

type Settings = Pick<PluginSettings<(typeof questionSettings)["schema"]>, "read" | "subscribe">;
type State = Awaited<ReturnType<Settings["read"]>>;

// Writes the mode now and on every change. Stopping deletes the mirror, so
// agents fall back to the default while the plugin is off.
export function mirrorQuestionMode(settings: Settings, home = homedir()): { stop(): Promise<void>; settled: Promise<void> } {
  let writes = Promise.resolve();
  let changed = false;
  const write = (state: State | null) => {
    const mode = state?.status === "ready" ? state.values.mode : DEFAULT_QUESTION_MODE;
    writes = writes.then(() => writeQuestionMode(mode, home)).catch(() => {});
    return writes;
  };
  const unsubscribe = settings.subscribe((state) => {
    changed = true;
    return write(state);
  });
  // A change heard while the first read is in flight is newer than that read.
  const settled = settings
    .read()
    .catch(() => null)
    .then((state) => (changed ? writes : write(state)));
  return {
    settled,
    async stop() {
      await unsubscribe();
      await settled;
      await writes;
      await removeIn(stateRoot(home), SETTINGS_NAME);
    },
  };
}
