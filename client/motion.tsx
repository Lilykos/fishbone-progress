import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Platform, Pressable, type PressableProps, type StyleProp, View, type ViewStyle } from "react-native";

// Read at render time, not import time. The native driver can't run on web,
// and web is the only place filter blur renders.
const isWeb = () => Platform.OS === "web";
// On web, react-native-web falls back to JS for `useNativeDriver: true` but
// Animated.loop still takes the native path and plays one iteration.
export const nativeDriver = () => !isWeb();
const easeOut = () => Easing.out(Easing.ease);
const iconCurve = () => Easing.bezier(0.2, 0, 0, 1);

// The platform's reduce-motion query, read at call time. On web it is read from
// matchMedia here, not through react-native-web's AccessibilityInfo: that reads the
// query once at import and resolves "reduced" whenever it could not, which froze
// every working badge in Orca's panel (#170 report). A host that cannot answer the
// query is not reduced.
const REDUCE_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function webMedia(): MediaQueryList | null {
  try {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
    return window.matchMedia(REDUCE_MOTION_QUERY) ?? null;
  } catch {
    return null;
  }
}

export function useReducedMotion(): boolean {
  // Read on each render (a matchMedia call is cheap); the effect below follows its changes.
  const [reduced, setReduced] = useState(Platform.OS === "web" && webMedia()?.matches === true);
  useEffect(() => {
    if (Platform.OS !== "web") {
      let live = true;
      void AccessibilityInfo.isReduceMotionEnabled().then((value) => live && setReduced(value));
      const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
      return () => {
        live = false;
        subscription.remove();
      };
    }
    const media = webMedia();
    if (!media) return;
    setReduced(media.matches === true);
    const onChange = (event: { matches: boolean }) => setReduced(event.matches === true);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

// A button that scales to 0.96 while pressed. `static` turns the scale off.
export function PressScale({
  static: isStatic,
  style,
  outerStyle,
  children,
  ...props
}: Omit<PressableProps, "style" | "children"> & {
  static?: boolean;
  // Reaches the pressable itself, e.g. to focus it.
  ref?: React.Ref<View>;
  // Layout for the pressable itself, e.g. alignSelf; `style` is what scales.
  outerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean; hovered: boolean }) => StyleProp<ViewStyle>);
  children: React.ReactNode;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  // A press is instant feedback, so reduced motion drops the scale entirely.
  const reduced = useReducedMotion();
  // Timing retargets from the current value, so a release mid-press eases back.
  const to = (toValue: number) => Animated.timing(scale, { toValue, duration: 150, easing: easeOut(), useNativeDriver: nativeDriver() }).start();
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      {...props}
      style={outerStyle}
      onHoverIn={(event) => {
        setHovered(true);
        props.onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        setHovered(false);
        props.onHoverOut?.(event);
      }}
      onPressIn={(event) => {
        setPressed(true);
        if (!isStatic && !reduced) to(0.96);
        props.onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        if (!isStatic && !reduced) to(1);
        props.onPressOut?.(event);
      }}
    >
      <Animated.View style={[typeof style === "function" ? style({ pressed, hovered }) : style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

// Cross-fades an icon when `swapKey` changes: the new one grows from 0.25 while
// the old one shrinks away. Nothing animates on first render.
export function IconSwap({ swapKey, size, children }: { swapKey: string; size: number; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(swapKey);
  const [leaving, setLeaving] = useState<React.ReactNode>(null);
  const last = useRef(children);
  const enter = useRef(new Animated.Value(1)).current;
  if (swapKey !== shown) {
    setShown(swapKey);
    setLeaving(reduced ? null : last.current);
  }
  useLayoutEffect(() => {
    last.current = children;
  });
  useLayoutEffect(() => {
    if (!leaving) return;
    enter.setValue(0);
    const animation = Animated.timing(enter, { toValue: 1, duration: 300, easing: iconCurve(), useNativeDriver: nativeDriver() });
    animation.start(({ finished }) => finished && setLeaving(null));
    return () => animation.stop();
  }, [shown]);
  const layer = (value: Animated.AnimatedInterpolation<number> | Animated.Value, blurFrom: [number, number]) => ({
    opacity: value,
    transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }) }],
    ...(isWeb() && leaving ? { filter: value.interpolate({ inputRange: [0, 1], outputRange: blurFrom.map((px) => `blur(${px}px)`) }) } : null),
  });
  const exit = enter.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <Animated.View style={{ width: size, height: size }}>
      {leaving ? <Animated.View style={[{ position: "absolute", top: 0, left: 0 }, layer(exit, [4, 0])]}>{leaving}</Animated.View> : null}
      <Animated.View style={layer(enter, [4, 0])}>{children}</Animated.View>
    </Animated.View>
  );
}

// Sections that mount within this long of the panel stagger in; later ones enter at once.
const FIRST_LOAD_MS = 1000;
const StaggerStart = createContext<number | null>(null);

export function StaggerRoot({ children }: { children: React.ReactNode }) {
  const [start] = useState(() => Date.now());
  return <StaggerStart.Provider value={start}>{children}</StaggerStart.Provider>;
}

const ENTER_MS = 300;
const STAGGER_MS = 60;

// Fades a section in (opacity, 12px rise, blur) and out (150ms, 12px lift).
// `order` staggers the first load by 60ms per section, so the last is in by ~0.6s.
// `raised` keeps this section above the ones drawn after it: a transform makes the
// section its own stacking context, so a popover inside it (the gear menu) would
// otherwise paint under the sections below.
export function Presence({ show, order = 0, raised = false, children }: { show: boolean; order?: number; raised?: boolean; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const start = useContext(StaggerStart);
  const [mounted, setMounted] = useState(show);
  const last = useRef(children);
  if (show) last.current = children;
  const enter = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  // Filter only while animating: a resting blur(0px) still costs a layer and can soften text.
  const [moving, setMoving] = useState(false);
  if (show && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (show) {
      exit.setValue(0);
      if (reduced) {
        enter.setValue(1);
        return;
      }
      const firstLoad = start !== null && Date.now() - start < FIRST_LOAD_MS;
      const animation = Animated.timing(enter, {
        toValue: 1,
        duration: ENTER_MS,
        delay: firstLoad ? order * STAGGER_MS : 0,
        easing: easeOut(),
        useNativeDriver: nativeDriver(),
      });
      setMoving(true);
      animation.start(({ finished }) => finished && setMoving(false));
      return () => animation.stop();
    }
    if (reduced) {
      setMounted(false);
      return;
    }
    const animation = Animated.timing(exit, { toValue: 1, duration: 150, easing: easeOut(), useNativeDriver: nativeDriver() });
    setMoving(true);
    animation.start(({ finished }) => {
      if (finished) {
        enter.setValue(0);
        setMoving(false);
        setMounted(false);
      }
    });
    return () => animation.stop();
  }, [show, mounted]);

  if (!mounted) return null;
  const opacity = Animated.multiply(enter, exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }));
  const translateY = Animated.add(
    enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }),
    exit.interpolate({ inputRange: [0, 1], outputRange: [0, -12] }),
  );
  return (
    <Animated.View style={[{ opacity, transform: [{ translateY }] }, raised ? { position: "relative", zIndex: 2 } : null, isWeb() && moving ? blurStyle(enter, exit) : null]}>
      {show ? children : last.current}
    </Animated.View>
  );
}

function blurStyle(enter: Animated.Value, exit: Animated.Value) {
  // Blur is 4px at either end of the motion and 0 at rest.
  const amount = Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }), exit.interpolate({ inputRange: [0, 1], outputRange: [0, 4] }));
  return { filter: amount.interpolate({ inputRange: [0, 4], outputRange: ["blur(0px)", "blur(4px)"] }) };
}

// The glow across a working progress segment. Under reduced motion it rests at
// a fixed tint instead of sweeping, since the movement carries no information.
export function ProgressShimmer() {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: 900, useNativeDriver: nativeDriver() }),
        Animated.timing(value, { toValue: 0, duration: 900, useNativeDriver: nativeDriver() }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, value]);
  return <Animated.View style={{ flex: 1, backgroundColor: "#ffffff", opacity: reduced ? 0.15 : value.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] }) }} />;
}

// A loading spinner that holds still under reduced motion: a dot still says
// "loading" without revolving (#59 fix round 1). Used by the panel, history and
// preview loading states.
export function LoadingMark({ color, label, style, dot = 10 }: { color: string; label?: string; style?: StyleProp<ViewStyle>; dot?: number }) {
  const reduced = useReducedMotion();
  // The progressbar role and its name stay on the element the browser exposes:
  // the indicator itself, or the still dot that stands in for it.
  if (!reduced) return <ActivityIndicator accessibilityLabel={label} color={color} style={style} />;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={[{ width: dot, height: dot, alignItems: "center", justifyContent: "center" }, style]}>
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color, opacity: 0.6 }} />
    </View>
  );
}

// A height drawer for a section's detail: closed, it takes no room and its
// contents are hidden from the accessibility tree and the tab order; open, it
// eases to the measured height. A remount or a poll restores the remembered
// height at once and only a user toggle animates; reduced motion changes it at
// once too (#84 Q1).
const DRAWER_MS = 220;

export function Drawer({ open, children, style }: { open: boolean; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(0);
  const value = useRef(new Animated.Value(0)).current;
  // The open state last drawn and whether the next change is a user toggle.
  // Mounting with `open` already true must not replay the opening animation.
  const lastOpen = useRef(open);
  const animate = useRef(false);
  useEffect(() => {
    if (lastOpen.current !== open) {
      lastOpen.current = open;
      animate.current = true;
    }
    const target = open ? height : 0;
    if (reduced) {
      value.setValue(target);
      animate.current = false;
      return;
    }
    if (animate.current) {
      // Opening before the first measurement has nothing to animate yet; the
      // measurement effect will animate when the height arrives.
      if (open && height === 0) return;
      const animation = Animated.timing(value, {
        toValue: target,
        duration: DRAWER_MS,
        easing: easeOut(),
        useNativeDriver: false,
      });
      animation.start();
      animate.current = false;
      return () => animation.stop();
    }
    value.setValue(target);
  }, [open, height, reduced, value]);
  // `inert` is rendered with the closed state, so the content cannot take
  // focus on the first paint; React Native Web forwards the prop to the DOM.
  const inert = { inert: !open } as unknown as React.ComponentProps<typeof Animated.View>;
  return (
    <Animated.View {...inert} aria-hidden={!open} style={[{ overflow: "hidden", height: value }, style]}>
      <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}
