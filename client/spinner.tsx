import { type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Easing, Platform, View } from "react-native";
import { useProgressLanguage } from "./language";
import { nativeDriver, useReducedMotion } from "./motion";
import type { ProgressMessages } from "./messages";
import { type PanelSurface } from "./ticket-colors";
import { useWorkingInk } from "./theme-ink";
import type { Liveness } from "../shared/dashboard";
import type { AgentActivity } from "../adapter/client-core";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The system spinner, sized to sit beside a line of text. iOS draws it only
// at 20pt, so it's scaled into the slot there.
export function Spinner({ color, size = 12 }: { color: string; size?: number }) {
  const { messages: m } = useProgressLanguage();
  // A spinner is motion. Reduced motion gets a filled dot instead, which still
  // says "working" without revolving (#59, #48).
  const reduced = useReducedMotion();
  const dot = Math.max(4, Math.round(size / 2));
  return (
    <View accessibilityLabel={m.status.working} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {reduced ? (
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      ) : Platform.OS === "ios" ? (
        <ActivityIndicator size="small" color={color} style={{ transform: [{ scale: size / 20 }] }} />
      ) : (
        <ActivityIndicator size={size} color={color} />
      )}
    </View>
  );
}

export function StalledPulse({ color, size = 12 }: { color: string; size?: number }) {
  const { messages: m } = useProgressLanguage();
  const opacity = useRef(new Animated.Value(1)).current;
  // The warning is the mark and its label; the pulse is decoration, so reduced
  // motion holds it steady.
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.35, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: nativeDriver() }),
        Animated.timing(opacity, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: nativeDriver() }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduced]);
  return (
    <Animated.View accessibilityLabel={m.possiblyStalled} style={{ width: size, height: size, opacity }}>
      <Icon name="TriangleAlert" size={size} color={color} />
    </Animated.View>
  );
}

export function StillDot({ color, label, size = 12 }: { color: string; label: string; size?: number }) {
  const dot = Math.round(size / 2);
  return (
    <View accessibilityLabel={label} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color, opacity: 0.5 }} />
    </View>
  );
}

// An agent that is not working: a hollow ring, visibly not the working spinner
// and not the filled still dot (#48).
export function HollowDot({ color, label, size = 12 }: { color: string; label: string; size?: number }) {
  const ring = Math.max(4, size - 4);
  return (
    <View accessibilityLabel={label} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: ring, height: ring, borderRadius: ring / 2, borderWidth: 1.5, borderColor: color, backgroundColor: "transparent" }} />
    </View>
  );
}

// A working mark is drawn in the panel's own ink (#111): black on a light panel
// and white on a dark one, never the accent, which a theme can sink into its
// background. The warning a stalled run shows stays the warning colour. `surface`
// is the theme surface behind the mark — the run header sits on the panel body,
// a ticket row on its card — and the ink is chosen against it.
export function WorkingIcon({ liveness, colors, surface = "surface0", size = 12 }: { liveness: Liveness; colors: Colors; surface?: PanelSurface; size?: number }) {
  const { messages: m } = useProgressLanguage();
  // Read before the switch, so every branch that draws the mark reads the same
  // value and the hook runs on every render (#111).
  const ink = useWorkingInk(colors, surface);
  switch (liveness) {
    case "running":
      return <Spinner color={ink} size={size} />;
    case "paused":
      return <StillDot color={ink} label={m.paused} size={size} />;
    case "stalled":
      return <StalledPulse color={colors.statusWarning} size={size} />;
  }
}

// What the agent recorded on a ticket is doing (#48). Only a working agent
// spins: an idle, unavailable or permission-waiting agent must not borrow the
// activity of another agent in the workspace.
export function agentActivityLabel(m: ProgressMessages, activity: AgentActivity): string {
  switch (activity) {
    case "working":
      return m.agentWorking;
    case "permission":
      return m.waitingForPermission;
    case "idle":
      return m.agentIdle;
    case "unavailable":
      return m.agentUnavailable;
  }
}

export function AgentActivityIcon({ activity, colors, surface = "surface0", size = 12 }: { activity: AgentActivity; colors: Colors; surface?: PanelSurface; size?: number }) {
  const { messages: m } = useProgressLanguage();
  const label = agentActivityLabel(m, activity);
  const ink = useWorkingInk(colors, surface);
  switch (activity) {
    case "working":
      return <Spinner color={ink} size={size} />;
    case "permission":
      // A user wait: the warning color, but never the blocked icon.
      return (
        <View accessibilityLabel={label} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
          <Icon name="Clock" size={size} color={colors.statusWarning} />
        </View>
      );
    case "idle":
      return <HollowDot color={colors.foregroundMuted} label={label} size={size} />;
    case "unavailable":
      return (
        <View accessibilityLabel={label} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
          <Icon name="Bot" size={size} color={colors.foregroundMuted} />
        </View>
      );
  }
}
