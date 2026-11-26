import { useAgentQuery } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Platform, Text, View } from "react-native";
import { presenceOf, type AgentPresence, type AgentSnapshot } from "../adapter/client-core";
import type { ProgressMessages } from "./messages";
import { nativeDriver, useReducedMotion } from "./motion";

// Orca says which kind of agent a session runs (`agents.list` gives `agent`), but
// it publishes no mark for one, so these are ours: one small monochrome initial
// per kind, in the panel's monospace, and Orca's bot glyph for any other kind.
// Nothing is fetched and nothing claims to be the agent's own logo (#74).
const MARKS = { claude: "C", codex: "X", pi: "π", opencode: "O" } as const;
type ShippedKind = keyof typeof MARKS;

export function agentKindOf(kind: string | null | undefined): ShippedKind | "other" | null {
  // `claude-agent-teams` is Claude running Orca's wrapper, so it reads as Claude.
  const base = kind?.trim().toLowerCase().split("-")[0];
  if (!base) return null;
  return base in MARKS ? (base as ShippedKind) : "other";
}

export function agentNameOf(m: ProgressMessages, kind: string | null | undefined): string {
  const shipped = agentKindOf(kind);
  return shipped && shipped !== "other" ? m.agentNames[shipped] : m.agentNames.other;
}

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

// Only ever drawn beside a state that says the same thing in words: it is a
// hint, so it carries no name of its own.
export function AgentMark({ kind, color, size = 10 }: { kind: string | null | undefined; color: string; size?: number }) {
  const shipped = agentKindOf(kind);
  if (!shipped) return null;
  if (shipped === "other") {
    return (
      <View aria-hidden style={{ width: size + 2, height: size + 2, alignItems: "center", justifyContent: "center" }}>
        <Icon name="Bot" size={size} color={color} />
      </View>
    );
  }
  return (
    <View aria-hidden style={{ width: size + 2, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: mono(), fontSize: size, lineHeight: size + 2, fontWeight: "600", color, opacity: 0.75 }}>{MARKS[shipped]}</Text>
    </View>
  );
}

// The familiar three thinking dots, one after another, replacing the spinner
// while Orca reports this ticket's own agent as working (#74). Under reduced
// motion they hold still rather than disappearing: the words carry the state.
export function ThinkingDots({ color, size = 16, reduced: known }: { color: string; size?: number; reduced?: boolean }) {
  // The shared reduced-motion check, unless the caller already read it.
  const motionReduced = useReducedMotion();
  const reduced = known ?? motionReduced;
  const dot = Math.max(2, Math.round(size / 5));
  const values = useRef([0, 1, 2].map(() => new Animated.Value(1))).current;
  useEffect(() => {
    if (reduced) {
      for (const value of values) value.setValue(1);
      return;
    }
    const loops = values.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 160),
          Animated.timing(value, { toValue: 0.25, duration: 300, easing: Easing.inOut(Easing.ease), useNativeDriver: nativeDriver() }),
          Animated.timing(value, { toValue: 1, duration: 300, easing: Easing.inOut(Easing.ease), useNativeDriver: nativeDriver() }),
          Animated.delay((values.length - 1 - index) * 160),
        ]),
      ),
    );
    for (const loop of loops) loop.start();
    return () => {
      for (const loop of loops) loop.stop();
    };
  }, [reduced, values]);
  return (
    <View
      aria-hidden
      // Which reading it is, so the reduced-motion test can see the difference.
      testID={reduced ? "thinking-dots-still" : "thinking-dots"}
      style={{ width: size, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Math.max(1, dot - 1) }}
    >
      {values.map((value, index) => (
        <Animated.View key={index} style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color, opacity: value }} />
      ))}
    </View>
  );
}

// What the status slot draws for a working ticket (#74). "unknown" is a session
// Orca can't place, which says nothing about the agent, so it keeps the plain
// still dot and no mark; "unavailable" is one this panel saw and has since lost.
export type OwnerIndicator = "dots" | "stillDots" | "clock" | "ring" | "bot" | "still";

export function ownerIndicator(presence: AgentPresence): OwnerIndicator {
  switch (presence) {
    case "working":
      return "dots";
    case "permission":
      return "clock";
    case "idle":
      return "ring";
    case "unavailable":
      return "bot";
    default:
      return "still";
  }
}

// Whether the agent's own mark belongs beside the state: a session Orca has lost,
// or never placed, gets none.
export function ownerHasMark(presence: AgentPresence | null): boolean {
  return Boolean(presence) && presence !== "unknown" && presence !== "unavailable";
}

// The words for the same state, which the row and its accessible label use.
// `undefined` for a state with nothing to say.
export function ownerWords(m: ProgressMessages, presence: AgentPresence, agent: string, title: string): string | undefined {
  switch (presence) {
    case "working":
      return m.ownerWorkingOn(agent, title);
    case "permission":
      return m.ownerWaitingPermissionOn(agent, title);
    case "idle":
      return m.ownerIdleOn(agent, title);
    case "unavailable":
      return m.agentUnavailable;
    default:
      return undefined;
  }
}

// The sessions this panel has seen, so one Orca forgets after it was live reads
// as gone rather than never known. A panel is one bundle and one run of it.
const seenAgents = new Set<string>();

// What the panel can say about the ticket's owner, and its snapshot for the mark.
export function useOwnerPresence(agentId: string | undefined): { presence: AgentPresence | null; snapshot: AgentSnapshot | null } {
  const query = useAgentQuery(agentId ?? "");
  if (!agentId) return { presence: null, snapshot: null };
  return { presence: presenceOf(agentId, query, seenAgents), snapshot: query.pending ? null : query.snapshot };
}
