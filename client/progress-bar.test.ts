import assert from "node:assert/strict";
import test from "node:test";
import { segmentPaint, segmentState } from "./progress-bar.ts";

// The header's bar (owner's design): a segment's state comes from its own ticket,
// and each state paints its own fill. Theme colours are the panel's CSS variables.
const colors = {
  accent: "var(--accent)",
  accentForeground: "var(--accent-foreground)",
  surface0: "var(--background)",
  surface2: "var(--track)",
  statusWarning: "var(--warning)",
  statusDanger: "var(--destructive)",
} as const;

test("a bar segment is done, working, quiet, blocked, waiting or not started, by its own ticket", () => {
  assert.equal(segmentState({ status: "done" }, false), "done");
  assert.equal(segmentState({ status: "working" }, false), "working");
  assert.equal(segmentState({ status: "working" }, true), "quiet", "a working ticket past its reporting gap");
  assert.equal(segmentState({ status: "blocked" }, false), "blocked");
  assert.equal(segmentState({ status: "blocked", waiting: true }, false), "waiting", "blocked on another task is waiting");
  assert.equal(segmentState({ status: "not_started" }, false), "not-started");
  assert.equal(segmentState({ status: "not_started", waiting: true }, false), "waiting");
});

test("a reporting gap only makes a working ticket quiet", () => {
  assert.equal(segmentState({ status: "done" }, true), "done", "a finished task is never quiet");
  assert.equal(segmentState({ status: "blocked" }, true), "blocked", "a blocked task keeps its own state");
});

const live = { reduced: false, running: true };

test("working is a muted accent fill with a sweep; quiet and blocked add amber or red stripes", () => {
  const working = segmentPaint("working", colors, live);
  const muted = "linear-gradient(color-mix(in srgb, var(--accent) 38%, var(--background)), color-mix(in srgb, var(--accent) 38%, var(--background)))";
  assert.equal(working.backgroundImage, muted, "the accent at 38% over the panel, as a gradient layer (react-native-web drops color-mix in a colour)");
  assert.equal(working.backgroundColor, colors.surface0, "the panel's surface beneath it");
  assert.equal(working.sweep, true, "a light sweeps along a working segment");

  const quiet = segmentPaint("quiet", colors, live);
  assert.equal(
    quiet.backgroundImage,
    `repeating-linear-gradient(135deg, color-mix(in srgb, var(--warning) 80%, transparent) 0 1px, transparent 1px 9px), ${muted}`,
    "1px amber lines, 9px apart, at 135 degrees, over the same muted fill",
  );
  assert.equal(quiet.sweep, false, "a quiet task does not sweep");

  const blocked = segmentPaint("blocked", colors, live);
  assert.match(String(blocked.backgroundImage), /var\(--destructive\) 80%.*, linear-gradient/, "red stripes over the muted fill for a blocked task");
  assert.equal(blocked.sweep, false);
});

test("done is the full accent with no stripes or sweep; waiting and not started are the empty track", () => {
  const done = segmentPaint("done", colors, live);
  assert.equal(done.backgroundColor, "var(--accent)");
  assert.equal(done.backgroundImage, undefined);
  assert.equal(done.sweep, false);
  for (const state of ["waiting", "not-started"] as const) {
    const track = segmentPaint(state, colors, live);
    assert.equal(track.backgroundColor, "var(--track)", `${state} is the unfilled track`);
    assert.equal(track.backgroundImage, undefined);
    assert.equal(track.sweep, false);
  }
});

test("the sweep stops under reduced motion and when the run is not running; the muted fill stays", () => {
  const still = segmentPaint("working", colors, { reduced: true, running: true });
  assert.equal(still.sweep, false, "no sweep when motion is reduced");
  assert.equal(still.backgroundImage, segmentPaint("working", colors, live).backgroundImage, "still a muted fill");
  assert.equal(segmentPaint("working", colors, { reduced: false, running: false }).sweep, false, "a stalled run does not sweep");
});
