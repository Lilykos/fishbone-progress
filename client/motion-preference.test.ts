// The panel's reduced-motion hook reads the platform's query itself, at call time.
// react-native-web's AccessibilityInfo read it once at import, and resolved "reduced"
// whenever it could not: in Orca's panel that froze every working badge (a sparkle on
// its first frame). A host that cannot answer the query must read as not reduced.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion } from "./motion.tsx";

function Probe() {
  const reduced = useReducedMotion();
  return h("span", { "data-testid": "probe" }, reduced ? "reduced" : "moving");
}

async function render() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(Probe)));
  return {
    text: () => container.querySelector('[data-testid="probe"]')?.textContent,
    unmount: () => act(async () => root.unmount()),
  };
}

// A matchMedia that answers the reduce query with `matches`, and can change its answer.
function withMedia(matches: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const media = {
    matches,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => void listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => void listeners.delete(listener),
    addListener: () => {},
    removeListener: () => {},
  };
  const previous = window.matchMedia;
  window.matchMedia = (() => media) as unknown as typeof window.matchMedia;
  return {
    change(next: boolean) {
      media.matches = next;
      for (const listener of listeners) listener({ matches: next });
    },
    restore() {
      window.matchMedia = previous;
    },
  };
}

test("a host that cannot answer matchMedia reads as not reduced, so the badges keep moving", async () => {
  // As in Orca's panel frame: react-native-web could not read the query at import,
  // so its AccessibilityInfo resolves "reduced" (react-native-web AccessibilityInfo:21).
  const previous = window.matchMedia;
  const previousAsk = AccessibilityInfo.isReduceMotionEnabled;
  (window as { matchMedia?: unknown }).matchMedia = undefined;
  AccessibilityInfo.isReduceMotionEnabled = () => Promise.resolve(true);
  try {
    const view = await render();
    await act(async () => {});
    assert.equal(view.text(), "moving", "an unreadable query is not a request for reduced motion");
    await view.unmount();
  } finally {
    window.matchMedia = previous;
    AccessibilityInfo.isReduceMotionEnabled = previousAsk;
  }
});

test("the query's answer decides, and a change to it is followed", async () => {
  const media = withMedia(true);
  try {
    const view = await render();
    assert.equal(view.text(), "reduced", "reduce=true reads as reduced");
    media.change(false);
    await act(async () => {});
    assert.equal(view.text(), "moving", "the change to not-reduced is followed");
    media.change(true);
    await act(async () => {});
    assert.equal(view.text(), "reduced", "and back to reduced");
    await view.unmount();
  } finally {
    media.restore();
  }
});

test("not reduced when the query says so", async () => {
  const media = withMedia(false);
  try {
    const view = await render();
    assert.equal(view.text(), "moving");
    await view.unmount();
  } finally {
    media.restore();
  }
});
