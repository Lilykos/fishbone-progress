// The canonical reduced-motion hook (#301), living in the adapter because
// the adapter is imported by the client, not vice versa. client/motion.tsx
// re-exports/adapts this hook (sibling Batch 3 issue, T03); there is no
// second copy to drift.
//
// Behaviour merged from the two copies it replaces, with no silent delta:
// - Web (the panel): read `(prefers-reduced-motion: reduce)` from
//   matchMedia at call time — window first, then globalThis — never through
//   react-native-web's AccessibilityInfo, which reads the query once at
//   import and resolves "reduced" whenever it could not (#170). A host that
//   cannot answer the query is not reduced. Both the modern
//   addEventListener and the legacy addListener subscription APIs work.
// - Non-web: the React Native AccessibilityInfo branch (initial read plus
//   `reduceMotionChanged` subscription), as client/motion.tsx had it.
import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";

const REDUCE_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

type ReduceMotionMedia = {
  matches: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
};

function webMedia(): ReduceMotionMedia | null {
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia(REDUCE_MOTION_QUERY) ?? null;
    }
    if (typeof globalThis.matchMedia === "function") {
      return globalThis.matchMedia(REDUCE_MOTION_QUERY) as ReduceMotionMedia;
    }
    return null;
  } catch {
    return null;
  }
}

export function useReducedMotion(): boolean {
  // Read on each mount (a matchMedia call is cheap); the effect follows changes.
  const [reduced, setReduced] = useState(() => (Platform.OS === "web" ? webMedia()?.matches === true : false));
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
    const update = () => setReduced(media.matches === true);
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener?.("change", update);
    }
    if (typeof media.addListener === "function") {
      media.addListener(update);
      return () => media.removeListener?.(update);
    }
    return undefined;
  }, []);
  return reduced;
}
