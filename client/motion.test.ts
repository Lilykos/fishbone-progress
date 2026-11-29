import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

// Reduced motion (#59): one hook reads the system setting, and every animation
// in the panel gives way to it instead of playing anyway.
const directory = fileURLToPath(new URL("..", import.meta.url));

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

test("the progress shimmer is still when motion is reduced", async () => {
  const h = harness(true);
  const { ProgressShimmer } = h.h.load("client/motion.tsx");
  h.render(() => ProgressShimmer({}));
  await h.settle();
  // The setting has arrived; a fresh render must choose the still version.
  h.loops.length = 0;
  h.render(() => ProgressShimmer({}));
  await h.settle();
  assert.deepEqual(h.loops, [], "no glow loop when motion is reduced");

  const moving = harness(false);
  moving.render(() => moving.h.load("client/motion.tsx").ProgressShimmer({}));
  await moving.settle();
  moving.render(() => moving.h.load("client/motion.tsx").ProgressShimmer({}));
  assert.equal(moving.loops.length, 1);
  assert.equal(moving.loops[0].started, 1);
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
  assert.equal(element.props.accessibilityLabel, "Working");
  assert.notEqual(element.type, "ActivityIndicator", "a spinning indicator is motion");
  assert.equal(element.props.children?.type, "View", "a filled dot still marks the agent as working");

  const moving = harness(false);
  moving.render(() => moving.h.load("client/spinner.tsx").Spinner({ color: "#2563eb" }));
  await moving.settle();
  const spinning: Element = moving.render(() => moving.h.load("client/spinner.tsx").Spinner({ color: "#2563eb" }));
  assert.equal(spinning.props.children?.type, "ActivityIndicator");
});

// The panel's four raw loading spinners join the same reduced-motion rule.
test("a loading mark keeps its named progress role with and without reduced motion", async () => {
  const h = harness(true);
  const { LoadingMark } = h.h.load("client/motion.tsx");
  h.render(() => LoadingMark({ color: "#71717a", label: "Loading preview" }));
  await h.settle();
  const element: Element = h.render(() => LoadingMark({ color: "#71717a", label: "Loading preview" }));
  assert.equal(element.type, "View", "a still mark instead of a spinner");
  assert.equal(element.props.accessibilityRole, "progressbar", "the still dot still has the role");
  assert.equal(element.props.accessibilityLabel, "Loading preview", "and keeps the name");

  const moving = harness(false);
  moving.render(() => moving.h.load("client/motion.tsx").LoadingMark({ color: "#71717a", label: "Loading preview" }));
  await moving.settle();
  const spinner: Element = moving.render(() => moving.h.load("client/motion.tsx").LoadingMark({ color: "#71717a", label: "Loading preview" }));
  assert.equal(spinner.type, "ActivityIndicator", "the normal spinner is its own named progressbar");
  assert.equal(spinner.props.accessibilityLabel, "Loading preview", "the name is back on the indicator, not a roleless wrapper");
});

// #84: the activity drawer restores its remembered height without replaying the
// opening animation, animates only on a user toggle, and is instant under
// reduced motion.
test("the activity drawer restores its remembered height and animates only on a user toggle", async () => {
  const h = harness(false);
  const { Drawer } = h.h.load("client/motion.tsx");
  let element: Element = h.render(() => Drawer({ open: false, children: "body" }));
  await h.settle();
  assert.equal(element.props.inert, true, "a closed drawer is inert on the first paint");
  assert.equal(element.props["aria-hidden"], true, "a closed drawer is hidden from the accessibility tree");
  assert.equal(h.timings.length, 0, "mounting closed does not animate");
  assert.equal(element.props.style[0].height.value, 0, "a closed drawer rests at zero height");

  // Measuring the closed drawer does not open or animate it.
  element = h.render(() => Drawer({ open: false, children: "body" }));
  element.props.children.props.onLayout({ nativeEvent: { layout: { height: 120 } } });
  element = h.render(() => Drawer({ open: false, children: "body" }));
  await h.settle();
  assert.equal(h.timings.length, 0, "measuring a closed drawer does not animate");

  // A user opens it: one animation to the measured height.
  element = h.render(() => Drawer({ open: true, children: "body" }));
  await h.settle();
  assert.equal(element.props.inert, false, "an open drawer leaves the tab order alone");
  assert.equal(element.props["aria-hidden"], false, "an open drawer is exposed");
  assert.deepEqual(h.timings.map((timing) => timing.toValue), [120], "opening eases to the measured height");
  assert.ok((h.timings[0]?.duration ?? 0) > 0, "the height change is animated");

  // A poll with the same open state restores the height without replaying it.
  h.timings.length = 0;
  element = h.render(() => Drawer({ open: true, children: "body" }));
  await h.settle();
  assert.equal(h.timings.length, 0, "a poll restores the open height without animating");

  // A user closes it: one animation to zero.
  h.timings.length = 0;
  element = h.render(() => Drawer({ open: false, children: "body" }));
  await h.settle();
  assert.deepEqual(h.timings.map((timing) => timing.toValue), [0], "closing eases to zero");

  // A remount that is already open restores the height on the first measure.
  const remount = harness(false);
  const { Drawer: RemountDrawer } = remount.h.load("client/motion.tsx");
  let mounted: Element = remount.render(() => RemountDrawer({ open: true, children: "body" }));
  await remount.settle();
  assert.deepEqual(remount.timings, [], "mounting open does not replay the opening animation");
  mounted = remount.render(() => RemountDrawer({ open: true, children: "body" }));
  mounted.props.children.props.onLayout({ nativeEvent: { layout: { height: 120 } } });
  mounted = remount.render(() => RemountDrawer({ open: true, children: "body" }));
  await remount.settle();
  assert.deepEqual(remount.timings, [], "the first measurement restores the open height instantly");
  assert.equal(mounted.props.style[0].height.value, 120, "the remounted drawer is already open at its measured height");

  // Reduced motion changes the height without animating.
  const still = harness(true);
  const { Drawer: StillDrawer } = still.h.load("client/motion.tsx");
  let stillElement: Element = still.render(() => StillDrawer({ open: false, children: "body" }));
  await still.settle();
  stillElement = still.render(() => StillDrawer({ open: false, children: "body" }));
  stillElement.props.children.props.onLayout({ nativeEvent: { layout: { height: 120 } } });
  stillElement = still.render(() => StillDrawer({ open: true, children: "body" }));
  await still.settle();
  assert.deepEqual(still.timings, [], "reduced motion changes the height without animating");
  assert.equal(stillElement.props.style[0].height.value, 120, "the drawer is already open at its measured height");
});
