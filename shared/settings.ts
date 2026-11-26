import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { DEFAULT_QUESTION_MODE, QUESTION_MODES } from "./question-modes.ts";

export const questionSettings = defineSettings({
  id: "questions",
  scope: "host",
  version: 1,
  schema: z.object({ mode: z.enum(QUESTION_MODES).default(DEFAULT_QUESTION_MODE) }),
});

// Orca (#83): the panel is English only, so there is no display-language
// setting any more. The values stay typed for client/i18n.ts, which other
// work in flight still reads; a language left in Orca's settings is ignored.
export const LANGUAGE_PREFERENCES = ["system", "en", "zh-CN"] as const;
export type LanguagePreference = (typeof LANGUAGE_PREFERENCES)[number];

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
export const WORKING_INDICATORS = ["spinner", "sparkle", "braille", "pulse", "dots", "agent"] as const;
export type WorkingIndicatorStyle = (typeof WORKING_INDICATORS)[number];
export const DEFAULT_WORKING_INDICATOR: Exclude<WorkingIndicatorStyle, "agent"> = "spinner";

export const workingIndicatorSettings = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  schema: z.object({ workingIndicator: z.enum(WORKING_INDICATORS).default(DEFAULT_WORKING_INDICATOR) }),
});
