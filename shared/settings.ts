import { defineSettings } from "@getpaseo/plugin";
import * as z from "zod";
import { DEFAULT_QUESTION_MODE, QUESTION_MODES } from "./question-modes.ts";

export const questionSettings = defineSettings({
  id: "questions",
  scope: "host",
  version: 1,
  schema: z.object({ mode: z.enum(QUESTION_MODES).default(DEFAULT_QUESTION_MODE) }),
});

// Orca (#83, #91): the panel is English only, so there is no display-language
// setting and no language preference any more. A language left in Orca's
// settings is ignored.

// Orca (#57): the panel's own toggle writes Orca's declared `notifications.questions`
// setting, which the worker reads for desktop notifications (src/attention.ts).
export const notificationsSettings = defineSettings({
  id: "notifications",
  scope: "host",
  version: 1,
  schema: z.object({ questions: z.boolean().default(true) }),
});

// Orca (#103): how a working ticket's row draws its agent at work. The panel's
// Settings screen and Orca's own plugin settings both read and write this one
// value; the row only ever draws it while Orca reports the owner working.
// Owner request: the working mark is a badge on the agent's mark, and the choice is
// one dropdown. `pulse` and `dots` keep their names and now draw the badge look;
// `bars`, `orbit` and `pie` are additions. A value saved before, such as `sparkle`,
// still reads and is still listed. #276: `agent` (the agent's own spinner) is gone.
// This list is the only one: orca-plugin.json's enum must equal it
// (shared/settings.test.ts), because Orca refuses any save outside that enum.
export const WORKING_INDICATORS = ["spinner", "sparkle", "braille", "pulse", "dots", "bars", "orbit", "pie"] as const;
export type WorkingIndicatorStyle = (typeof WORKING_INDICATORS)[number];
export const DEFAULT_WORKING_INDICATOR: WorkingIndicatorStyle = "spinner";

export const workingIndicatorSettings = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  // #276: a stored value this build does not offer (`agent`, or anything else) reads as the
  // default instead of making the whole section invalid, so the dropdown still works.
  schema: z.object({ workingIndicator: z.enum(WORKING_INDICATORS).catch(DEFAULT_WORKING_INDICATOR) }),
});
