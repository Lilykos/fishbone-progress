// The header's progress bar (owner's design): one segment per task, as wide as its
// estimate, and each segment shows its own ticket's state. The fill no longer follows
// the percent done. Pure, so the states and their paint can be checked without a DOM.

import type { ProgressSegment } from "../shared/dashboard";

export type SegmentState = "done" | "working" | "quiet" | "blocked" | "waiting" | "not-started";

// The panel's theme colours, as CSS variables on the web.
export type BarColors = {
  accent: string;
  accentForeground: string;
  surface0: string;
  surface2: string;
  statusWarning: string;
  statusDanger: string;
};

// A segment's state: waiting on another task is "waiting" whatever its status, and a
// working ticket past its reporting gap is "quiet" (its owner has gone silent).
export function segmentState(segment: Pick<ProgressSegment, "status" | "waiting">, quiet: boolean): SegmentState {
  if (segment.status === "done") return "done";
  if (segment.waiting) return "waiting";
  if (segment.status === "working") return quiet ? "quiet" : "working";
  if (segment.status === "blocked") return "blocked";
  return "not-started";
}

// The paint of a segment. `sweep` is the light that moves along a working segment; it
// stops under reduced motion, and when the run is not running (a stalled run).
//
// The muted fill is a one-colour gradient layer, not a background colour: react-native-web
// drops a background colour that is a color-mix(), but it keeps a background image. The
// stripes are a layer above it.
export function segmentPaint(
  state: SegmentState,
  colors: BarColors,
  options: { reduced: boolean; running: boolean },
): { backgroundColor: string; backgroundImage?: string; sweep: boolean } {
  const muted = `color-mix(in srgb, ${colors.accent} 38%, ${colors.surface0})`;
  const fill = `linear-gradient(${muted}, ${muted})`;
  switch (state) {
    case "done":
      return { backgroundColor: colors.accent, sweep: false };
    case "working":
      return { backgroundColor: colors.surface0, backgroundImage: fill, sweep: !options.reduced && options.running };
    case "quiet":
      return { backgroundColor: colors.surface0, backgroundImage: `${stripes(colors.statusWarning)}, ${fill}`, sweep: false };
    case "blocked":
      return { backgroundColor: colors.surface0, backgroundImage: `${stripes(colors.statusDanger)}, ${fill}`, sweep: false };
    case "waiting":
    case "not-started":
      return { backgroundColor: colors.surface2, sweep: false };
  }
}

// Thin diagonal lines: 1px at 80% of the state's colour, 9px apart.
function stripes(color: string): string {
  return `repeating-linear-gradient(135deg, color-mix(in srgb, ${color} 80%, transparent) 0 1px, transparent 1px 9px)`;
}
