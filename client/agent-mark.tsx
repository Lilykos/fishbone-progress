import { useAgentQuery, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Text, View } from "react-native";
import { ownerKey, presenceOf, type AgentLookupQuery, type AgentOwnerLookup, type AgentPresence, type AgentSnapshot } from "../adapter/client-core";
import type { Liveness } from "../shared/dashboard";
import { DEFAULT_WORKING_INDICATOR, type WorkingIndicatorStyle } from "../shared/settings";
import { agentIconOf, type AgentIcon } from "./agent-icons";
import type { ProgressMessages } from "./messages";
import { nativeDriver, useReducedMotion } from "./motion";
import { surfaceBackground, ticketStateColor, type PanelSurface } from "./ticket-colors";
import { useWorkingInk } from "./theme-ink";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The brands the panel names in its own words; every other kind is named by the
// brand its mark carries. These four also keep a letter, which is only ever the
// fallback for a brand whose icon we don't ship (all four have one today).
export const AGENT_INITIALS: Record<string, string> = { claude: "C", codex: "X", pi: "π", opencode: "O" };

// What a kind draws: the brand's vendored mark, else the letter of a brand we
// know by letter, else nothing (Orca's plain bot stands in).
export type AgentMarkChoice = { kind: "icon"; icon: AgentIcon; name: string } | { kind: "initial"; initial: string } | null;

export function agentMarkOf(kind: string | null | undefined): AgentMarkChoice {
  const icon = agentIconOf(kind);
  if (icon) return { kind: "icon", icon, name: icon.title };
  const base = kind?.trim().toLowerCase();
  const initial = base ? AGENT_INITIALS[base] ?? AGENT_INITIALS[base.split("-")[0]] : undefined;
  return initial ? { kind: "initial", initial } : null;
}

// The four agents the panel translates keep their names; every other brand is
// named by its own mark, and a kind with neither falls back to "Agent".
export function agentNameOf(m: ProgressMessages, kind: string | null | undefined): string {
  const base = kind?.trim().toLowerCase();
  const first = base?.split("-")[0];
  const translated = base ? (m.agentNames as Record<string, string | undefined>)[base] ?? (first ? (m.agentNames as Record<string, string | undefined>)[first] : undefined) : undefined;
  return translated ?? agentIconOf(kind)?.title ?? m.agentNames.other;
}

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

// One vendored mark, drawn at the row's colour when the brand is black or white
// by design and in its own colours when the brand has them.
function BrandMark({ icon, size }: { icon: AgentIcon; size: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      // A monochrome brand follows the row; a colour brand ignores it.
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "none", display: "block" }}
    >
      {icon.gradients?.length ? (
        <defs>
          {icon.gradients.map((gradient) =>
            gradient.radial ? (
              <radialGradient key={gradient.id} id={gradient.id} {...gradient.props}>
                {gradient.stops.map((stop, index) => (
                  <stop key={index} offset={stop.offset} stopColor={stop.stopColor} stopOpacity={stop.stopOpacity} />
                ))}
              </radialGradient>
            ) : (
              <linearGradient key={gradient.id} id={gradient.id} {...gradient.props}>
                {gradient.stops.map((stop, index) => (
                  <stop key={index} offset={stop.offset} stopColor={stop.stopColor} stopOpacity={stop.stopOpacity} />
                ))}
              </linearGradient>
            ),
          )}
        </defs>
      ) : null}
      {icon.paths.map((path, index) => (
        <path key={index} d={path.d} fill={path.fill} fillRule={path.fillRule ?? (icon.evenOdd ? "evenodd" : undefined)} />
      ))}
    </svg>
  );
}

// react-native-web draws no hover title, so the mark's name rides a span on the
// panel's only platform; the words a screen reader hears come from the row.
function NamedMark({ name, color, size, children }: { name: string; color: string; size: number; children: React.ReactNode }) {
  if (Platform.OS === "web") {
    return (
      <span title={name} aria-label={name} style={{ display: "inline-flex", alignItems: "center", color, lineHeight: 0 }}>
        {children}
      </span>
    );
  }
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {children}
    </View>
  );
}

// The agent on the ticket, as its brand draws it: small, monochrome only where
// the brand is, named on hover and to a screen reader. A kind with no mark we
// ship keeps Orca's plain bot (#74).
export function AgentMark({ kind, color, size = 12 }: { kind: string | null | undefined; color: string; size?: number }) {
  const choice = agentMarkOf(kind);
  if (!choice) {
    return (
      <View aria-hidden style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <Icon name="Bot" size={size} color={color} />
      </View>
    );
  }
  if (choice.kind === "initial") {
    return (
      <View aria-hidden style={{ width: size, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontFamily: mono(), fontSize: size - 2, lineHeight: size, fontWeight: "600", color, opacity: 0.75 }}>{choice.initial}</Text>
      </View>
    );
  }
  return (
    <NamedMark name={choice.name} color={color} size={size}>
      <BrandMark icon={choice.icon} size={size} />
    </NamedMark>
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

// ---- #103: the working indicator ----
// The owner's own choice of mark for an agent at work. Every style draws the same
// fact; the words beside it carry the state, so none of them is the only signal.
// Every style is drawn in the same ink, chosen in `client/ticket-colors.ts` beside
// the panel's other state colours: black on a light panel, white on a dark one
// (#111 — the sparkle keeps its frames but not a colour of its own).
export const SPARKLE_FRAMES = ["·", "✢", "✳", "✶", "✻", "✽"] as const;
export const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
// One glyph every 120ms, the pace terminal agents use while thinking.
const GLYPH_MS = 120;

// What "Agent's own" resolves to, following the brand the mark already names, so
// wrappers and forks (openclaude, omp, claude-agent-teams) come along.
export function agentIndicatorOf(kind: string | null | undefined): Exclude<WorkingIndicatorStyle, "agent"> {
  const title = agentIconOf(kind)?.title;
  if (title === "Claude") return "sparkle";
  if (title === "Codex" || title === "Pi") return "braille";
  return "spinner";
}

// The style a row actually draws: the explicit choice, the agent's own, or the
// default spinner for a value this build doesn't know.
export function workingIndicatorOf(
  style: WorkingIndicatorStyle | undefined,
  agentKind: string | null | undefined,
): Exclude<WorkingIndicatorStyle, "agent"> {
  if (style === "spinner" || style === "sparkle" || style === "braille" || style === "pulse" || style === "dots") return style;
  if (style === "bars" || style === "orbit" || style === "pie") return style;
  if (style === "agent") return agentIndicatorOf(agentKind);
  return DEFAULT_WORKING_INDICATOR;
}

// The working badge (owner request): a small circle on the agent's mark's bottom-right
// corner, drawn in the panel's ink on the row's surface, while Orca reports the
// owner working. Every style draws the same fact; the row's words carry the state.
// Under reduced motion each badge holds one still frame (#59).

// One value from 0 to 1 that restarts every `period` ms: it waits `lead` ms, ramps
// over `active` ms, then holds until the period ends. Reduced motion holds it at 0.
function useCycle(
  { period, active = period, lead = 0, easing = Easing.inOut(Easing.ease) }: { period: number; active?: number; lead?: number; easing?: (t: number) => number },
  reduced: boolean,
): Animated.Value {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(lead),
        Animated.timing(value, { toValue: 1, duration: active, easing, useNativeDriver: nativeDriver() }),
        Animated.delay(period - lead - active),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, value, period, active, lead, easing]);
  return value;
}

// The badge's circle: its size, its fill (the surface the row paints) and a hairline
// edge, at the mark's bottom-right corner.
function BadgeShell({
  size,
  background,
  edge,
  testID,
  children,
}: {
  size: number;
  background: string | undefined;
  edge: string;
  testID?: string;
  children: React.ReactNode;
}) {
  return (
    <View
      aria-hidden
      testID={testID}
      style={{
        position: "absolute",
        right: -6,
        bottom: -6,
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1,
        borderColor: edge,
        backgroundColor: background,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {children}
    </View>
  );
}

// Fills the badge's disc, inset from its edge.
const fill = (inset: number) => ({ position: "absolute" as const, top: inset, right: inset, bottom: inset, left: inset });

type BadgeDrawing = { ink: string; size: number; reduced: boolean };

// A ring turning, with a faint track under its arc.
function SpinBadge({ ink, size, reduced }: BadgeDrawing) {
  const turn = useCycle({ period: 800, easing: Easing.linear }, reduced);
  const radius = (size - 4) / 2;
  return (
    <>
      <View aria-hidden style={{ ...fill(2), borderRadius: radius, borderWidth: 1.5, borderColor: ink, opacity: 0.22 }} />
      <Animated.View
        aria-hidden
        style={{
          ...fill(2),
          borderRadius: radius,
          borderWidth: 1.5,
          borderColor: ink,
          borderTopColor: "transparent",
          transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
        }}
      />
    </>
  );
}

// One glyph after another, for the braille and sparkle frames.
function CyclingGlyph({ frames, color, size, reduced }: { frames: readonly string[]; color: string; size: number; reduced: boolean }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (reduced) {
      setFrame(0);
      return;
    }
    const timer = setInterval(() => setFrame((current) => (current + 1) % frames.length), GLYPH_MS);
    return () => clearInterval(timer);
  }, [reduced, frames]);
  return (
    <View aria-hidden style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Text numberOfLines={1} style={{ width: size, textAlign: "center", fontFamily: mono(), fontSize: size, lineHeight: size, color }}>
        {frames[reduced ? 0 : frame]}
      </Text>
    </View>
  );
}

// A dot that breathes in and out.
function PulseBadge({ ink, size, reduced }: BadgeDrawing) {
  const breath = useCycle({ period: 1200 }, reduced);
  const dot = size - 5;
  return (
    <Animated.View
      aria-hidden
      style={{
        width: dot,
        height: dot,
        borderRadius: dot / 2,
        backgroundColor: ink,
        opacity: reduced ? 1 : breath.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, 1, 0.5] }),
        transform: [{ scale: reduced ? 1 : breath.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.45, 1, 0.45] }) }],
      }}
    />
  );
}

// Three dots hopping one after another.
function DotsBadge({ ink, reduced }: BadgeDrawing) {
  const first = useCycle({ period: 1000, active: 700, lead: 0 }, reduced);
  const second = useCycle({ period: 1000, active: 700, lead: 120 }, reduced);
  const third = useCycle({ period: 1000, active: 700, lead: 240 }, reduced);
  return (
    <View aria-hidden style={{ flexDirection: "row", alignItems: "center", gap: 1.5 }}>
      {[first, second, third].map((value, index) => (
        <Animated.View
          key={index}
          style={{
            width: 2,
            height: 2,
            borderRadius: 1,
            backgroundColor: ink,
            opacity: reduced ? 1 : value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.45, 1, 0.45] }),
            transform: [{ translateY: reduced ? 0 : value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -1.5, 0] }) }],
          }}
        />
      ))}
    </View>
  );
}

// Three bars rising and falling, a tiny equalizer.
function BarsBadge({ ink, reduced }: BadgeDrawing) {
  const first = useCycle({ period: 900, active: 600, lead: 0 }, reduced);
  const second = useCycle({ period: 900, active: 600, lead: 150 }, reduced);
  const third = useCycle({ period: 900, active: 600, lead: 300 }, reduced);
  return (
    <View aria-hidden style={{ flexDirection: "row", alignItems: "flex-end", gap: 1.25, height: 7 }}>
      {[first, second, third].map((value, index) => (
        <Animated.View
          key={index}
          style={{
            width: 1.5,
            height: 6,
            borderRadius: 1,
            backgroundColor: ink,
            transform: [{ scaleY: reduced ? 1 : value.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.3, 1, 0.3] }) }],
          }}
        />
      ))}
    </View>
  );
}

// A dot going round a faint ring.
function OrbitBadge({ ink, size, reduced }: BadgeDrawing) {
  const turn = useCycle({ period: 1000, easing: Easing.linear }, reduced);
  return (
    <>
      <View aria-hidden style={{ ...fill(2), borderRadius: (size - 4) / 2, borderWidth: 1, borderColor: ink, opacity: 0.22 }} />
      <Animated.View
        aria-hidden
        style={{ ...fill(2), transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}
      >
        <View style={{ position: "absolute", left: "50%", top: 0.5, width: 3, height: 3, marginLeft: -1.5, borderRadius: 1.5, backgroundColor: ink }} />
      </Animated.View>
    </>
  );
}

// A quarter of the disc sweeping round its centre, the way a pie refills.
function PieBadge({ ink, size, reduced }: BadgeDrawing) {
  const turn = useCycle({ period: 1400, easing: Easing.linear }, reduced);
  const half = (size - 4) / 2;
  return (
    <>
      <View aria-hidden style={{ ...fill(2), borderRadius: half, backgroundColor: ink, opacity: 0.2 }} />
      <Animated.View
        aria-hidden
        style={{ ...fill(2), transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}
      >
        <View style={{ position: "absolute", left: half, top: 0, width: half, height: half, backgroundColor: ink, borderTopRightRadius: half }} />
      </Animated.View>
    </>
  );
}

// #103: the badge a working owner's mark carries while Orca reports it working. The
// caller mounts it only for that state; `style` is the owner's choice, and `agentKind`
// resolves "Agent's own". It is drawn in the panel's ink on the surface behind the
// mark, so a theme whose accent sinks into its background cannot lose it (#111).
export function WorkingIndicator({
  style,
  colors,
  surface = "surface0",
  restsOn = "surface0",
  agentKind,
  size = 11,
  reduced: known,
}: {
  style: WorkingIndicatorStyle | undefined;
  colors: Colors;
  // The surface behind the badge: what the ink is chosen against and what the fill matches.
  surface?: PanelSurface;
  // What that surface is painted on, for a surface that paints nothing.
  restsOn?: PanelSurface;
  agentKind?: string | null;
  size?: number;
  // The caller's reduced-motion reading, when it already has one.
  reduced?: boolean;
}) {
  const motionReduced = useReducedMotion();
  const reduced = known ?? motionReduced;
  const resolved = workingIndicatorOf(style, agentKind);
  // Kept current with the panel's theme (#111): Orca can switch it under a mounted row.
  const ink = useWorkingInk(colors, surface, restsOn);
  const background = surfaceBackground(colors, undefined, surface, restsOn) ?? undefined;
  const drawing = { ink, size, reduced };
  return (
    <BadgeShell size={size} background={background} edge={colors.border} testID={reduced ? `working-indicator-${resolved}-still` : `working-indicator-${resolved}`}>
      {resolved === "spinner" ? (
        <SpinBadge {...drawing} />
      ) : resolved === "pulse" ? (
        <PulseBadge {...drawing} />
      ) : resolved === "dots" ? (
        <DotsBadge {...drawing} />
      ) : resolved === "bars" ? (
        <BarsBadge {...drawing} />
      ) : resolved === "orbit" ? (
        <OrbitBadge {...drawing} />
      ) : resolved === "pie" ? (
        <PieBadge {...drawing} />
      ) : (
        <CyclingGlyph frames={resolved === "sparkle" ? SPARKLE_FRAMES : BRAILLE_FRAMES} color={ink} size={size - 3} reduced={reduced} />
      )}
    </BadgeShell>
  );
}

// The badge for a permission wait: the clock the row always drew for it.
export function ClockBadge({ colors, surface = "surface1", size = 11 }: { colors: Colors; surface?: PanelSurface; size?: number }) {
  const background = surfaceBackground(colors, undefined, surface, "surface0") ?? undefined;
  return (
    <BadgeShell size={size} background={background} edge={colors.border}>
      <Icon name="Clock" size={size - 4} color={ticketStateColor(colors, "waiting")} />
    </BadgeShell>
  );
}

// The owner's mark on a working row, where its status indicator used to sit (owner
// request): the agent's mark on the left, with its badge at the bottom-right corner
// when there is one. Idle or unknown is the plain mark.
// A plain function, not a component, so the mark stays in the row's own tree.
export function ownerMark({ colors, agentKind, badge = null, size = 14 }: { colors: Colors; agentKind: string | null | undefined; badge?: React.ReactNode; size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <AgentMark kind={agentKind} color={colors.foregroundMuted} size={size} />
      {badge}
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

// What an owner says about the run (#74, M1): a live one is running, a lost or
// idle one is stopped, and an owner Orca can't place is no evidence either way —
// the same as #48 treats an unanswered first poll.
export type OwnerRunState = "running" | "waiting" | "stopped";

export function ownerRunState(presence: AgentPresence): OwnerRunState {
  switch (presence) {
    case "working":
    case "permission":
      return "running";
    case "unknown":
      return "waiting";
    default:
      return "stopped";
  }
}

// The liveness a ticket's own step is drawn with (#74, M5): its owner's state
// where there is one, so an idle owner's step never looks active; a ticket with
// no owner at all still follows the run.
export function ownerLiveness(presence: AgentPresence | null, fallback: Liveness): Liveness {
  if (!presence) return fallback;
  return ownerRunState(presence) === "running" ? "running" : "paused";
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
// as gone rather than never known. This is best effort: it lives in the panel's
// memory and resets when the panel reloads (or the app restarts), after which a
// lost session reads as unknown again — never as working.
const seenAgents = new Set<string>();

// What the panel can say about one recorded session, from the query it already
// has. Not a hook: the run-level check asks about every working ticket at once.
export function ownerPresence(agentId: string, query: AgentLookupQuery): AgentPresence {
  return presenceOf(agentId, query, seenAgents);
}

// What the panel can say about the ticket's owner, and its snapshot for the mark.
// The owner record goes to the worker whole (#96): Orca's plugin API knows the
// agent by its own session id, so the claim's workspace and kind are what let the
// worker find it at all. A bare id still asks, for a caller that has only that.
export function useOwnerPresence(owner: AgentOwnerLookup | string | null | undefined): { presence: AgentPresence | null; snapshot: AgentSnapshot | null } {
  const query = useAgentQuery(owner ?? "");
  if (!owner) return { presence: null, snapshot: null };
  // An uncertain answer offers no snapshot, so no mark and no agent line (#96 N1).
  return {
    presence: ownerPresence(ownerKey(owner), query),
    snapshot: query.pending || query.ambiguous ? null : query.snapshot,
  };
}
