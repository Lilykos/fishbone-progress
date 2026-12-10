import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

// Reduced motion (#59): one hook reads the system setting, and every animation
// in the panel gives way to it instead of playing anyway.
const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
type Element = { type: unknown; props: Record<string, any> };

// Runs the panel the way Paseo's web app would, one function call per render,
// with hooks stubbed so a test can settle the async reduced-motion read and
// render again, and so every animation is recorded rather than played.
function harness(reduced: boolean) {
  const timings: Array<{ toValue: number; duration?: number }> = [];
  const loops: Array<{ started: number; stopped: number }> = [];
  let slots: unknown[] = [];
  let cursor = 0;
  let effects: Array<() => void | (() => void)> = [];
  // On web the hook reads the platform's query itself (matchMedia, not AccessibilityInfo),
  // so this harness answers that query with the setting under test.
  const media = { matches: reduced, addEventListener() {}, removeEventListener() {} };
  (globalThis as { window?: unknown }).window = { matchMedia: () => media };
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [slots[slot], (value: unknown) => void (slots[slot] = typeof value === "function" ? (value as (current: unknown) => unknown)(slots[slot]) : value)];
      },
      useRef(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: initial };
        return slots[slot];
      },
      useEffect(effect: () => void | (() => void)) {
        effects.push(effect);
      },
      useLayoutEffect(effect: () => void | (() => void)) {
        effects.push(effect);
      },
      useCallback(callback: unknown) {
        return callback;
      },
      useMemo(factory: () => unknown) {
        return factory();
      },
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
      ActivityIndicator: "ActivityIndicator",
      Easing: { out: (easing: unknown) => easing, ease: {}, inOut: (easing: unknown) => easing, bezier: () => ({}) },
      AccessibilityInfo: {
        isReduceMotionEnabled: async () => reduced,
        addEventListener: () => ({ remove() {} }),
      },
      Animated: {
        Value: class {
          value: number;
          constructor(value: number) {
            this.value = value;
          }
          setValue(value: number) {
            this.value = value;
          }
          interpolate() {
            return 0;
          }
        },
        View: "AnimatedView",
        timing(_value: unknown, config: { toValue: number }) {
          timings.push(config);
          return { start(done?: (result: { finished: boolean }) => void) { done?.({ finished: true }); }, stop() {} };
        },
        loop() {
          const state = { started: 0, stopped: 0 };
          loops.push(state);
          return { start: () => void state.started++, stop: () => void state.stopped++ };
        },
        sequence(...steps: unknown[]) {
          return steps;
        },
        add: () => 0,
        multiply: () => 0,
      },
    },
    "@getpaseo/plugin/client/ui": { Icon: "Icon" },
    "@getpaseo/plugin/client": {},
  });
  const messages = h.load("client/i18n.ts").messages;
  return {
    h,
    messages,
    timings,
    loops,
    // One render pass: start the hook slots over, as React starts a component.
    render<T>(component: () => T): T {
      cursor = 0;
      return component();
    },
    // Let the reduced-motion promise settle, then run the effects it queued.
    async settle() {
      await h.flush();
      const queued = effects;
      effects = [];
      for (const effect of queued) effect();
      await h.flush();
    },
    // New hook slots, as a fresh mount after the setting changes.
    remount() {
      slots = [];
      cursor = 0;
      effects = [];
    },
  };
}

test("press scaling follows reduced motion: it grows back at once and never scales", async () => {
  const h = harness(true);
  const { PressScale } = h.h.load("client/motion.tsx");
  const children: React.ReactNode = "Press";
  h.render(() => PressScale({ children, style: {}, onPressIn() {} }));
  await h.settle();
  const element: Element = h.render(() => PressScale({ children, style: {}, onPressIn() {} }));
  element.props.onPressIn({});
  element.props.onPressOut({});
  assert.deepEqual(h.timings, [], "no scale animation runs when motion is reduced");

  const moving = harness(false);
  const { PressScale: Moving } = moving.h.load("client/motion.tsx");
  moving.render(() => Moving({ children, style: {} }));
  await moving.settle();
  const full: Element = moving.render(() => Moving({ children, style: {} }));
  full.props.onPressIn({});
  assert.deepEqual(moving.timings.map((timing) => timing.toValue), [0.96], "without the setting, a press still scales");
});

test("the stalled pulse holds still when motion is reduced", async () => {
  const h = harness(true);
  const { StalledPulse } = h.h.load("client/spinner.tsx");
  h.render(() => StalledPulse({ color: "#b45309" }));
  await h.settle();
  h.loops.length = 0;
  const element: Element = h.render(() => StalledPulse({ color: "#b45309" }));
  await h.settle();
  assert.equal(element.props.accessibilityLabel, "Possibly stalled");
  assert.deepEqual(h.loops, []);
});

test("an agent's working mark stops spinning, but stays its own mark, for reduced motion", async () => {
  const h = harness(true);
  const { Spinner } = h.h.load("client/spinner.tsx");
  h.render(() => Spinner({ color: "#2563eb" }));
  await h.settle();
  const element: Element = h.render(() => Spinner({ color: "#2563eb" }));
  assert.notEqual(element.type, "ActivityIndicator", "a spinning indicator is motion");
  // #302: the reduced mark is the one StillDot; expanded here as the browser would.
  assert.equal(element.props.label, "Working", "still named Working");
  const dot = (element.type as (props: Record<string, unknown>) => Element)(element.props);
  assert.equal(dot.props.accessibilityLabel, "Working");
  assert.equal(dot.props.children?.type, "View", "a filled dot still marks the agent as working");

  const moving = harness(false);
  moving.render(() => moving.h.load("client/spinner.tsx").Spinner({ color: "#2563eb" }));
  await moving.settle();
  const spinning: Element = moving.render(() => moving.h.load("client/spinner.tsx").Spinner({ color: "#2563eb" }));
  assert.equal(spinning.props.children?.type, "ActivityIndicator");
});

// #302: the reduced spinner is the one StillDot (motion.tsx), with LoadingMark's
// progressbar semantics, instead of its own roleless dot variant.
test("the reduced spinner is the one still dot: a named progressbar (#302)", async () => {
  const h = harness(true);
  const { Spinner } = h.h.load("client/spinner.tsx");
  h.render(() => Spinner({ color: "#2563eb" }));
  await h.settle();
  const element: Element = h.render(() => Spinner({ color: "#2563eb" }));
  assert.equal(typeof element.type, "function", "the spinner hands reduced motion to StillDot");
  assert.equal(element.props.label, "Working", "still named Working");
  const dot = (element.type as (props: Record<string, unknown>) => Element)(element.props);
  assert.equal(dot.type, "View", "a filled dot, not a spinner");
  assert.equal(dot.props.accessibilityRole, "progressbar", "the one still dot's role");
  assert.equal(dot.props.accessibilityLabel, "Working");
});

// The panel's four raw loading spinners join the same reduced-motion rule.
test("a loading mark keeps its named progress role with and without reduced motion", async () => {
  const h = harness(true);
  const { LoadingMark } = h.h.load("client/motion.tsx");
  h.render(() => LoadingMark({ color: "#71717a", label: "Loading preview" }));
  await h.settle();
  const element: Element = h.render(() => LoadingMark({ color: "#71717a", label: "Loading preview" }));
  assert.notEqual(element.type, "ActivityIndicator", "a still mark instead of a spinner");
  // #302: the still branch is the one StillDot; expanded here as the browser would.
  assert.equal(element.props.label, "Loading preview", "and keeps the name");
  const dot = (element.type as (props: Record<string, unknown>) => Element)(element.props);
  assert.equal(dot.type, "View", "a still mark instead of a spinner");
  assert.equal(dot.props.accessibilityRole, "progressbar", "the still dot still has the role");
  assert.equal(dot.props.accessibilityLabel, "Loading preview", "and keeps the name");

  const moving = harness(false);
  moving.render(() => moving.h.load("client/motion.tsx").LoadingMark({ color: "#71717a", label: "Loading preview" }));
  await moving.settle();
  const spinner: Element = moving.render(() => moving.h.load("client/motion.tsx").LoadingMark({ color: "#71717a", label: "Loading preview" }));
  assert.equal(spinner.type, "ActivityIndicator", "the normal spinner is its own named progressbar");
  assert.equal(spinner.props.accessibilityLabel, "Loading preview", "the name is back on the indicator, not a roleless wrapper");
});
