import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View, type ViewStyle } from "react-native";
import type { Ticket } from "../shared/dashboard";
import { stateInk, stateRing, stateTint } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// #245: the panel's state colours in small marks. Each mark is the same recipe (see
// stateInk in surfaces.ts): a soft wash of its hue, a faint ring of it, and ink pulled
// toward the foreground, so the marks read as one family and keep their contrast in any theme.

// A task's tone, as its points chip shows it. A task that waits is muted whatever its
// status, as its row's words say "Waits for"; added and skipped tasks are muted too.
export type ChipTone = "working" | "done" | "blocked" | "muted";

export function chipTone(ticket: Pick<Ticket, "status" | "waitingFor">): ChipTone {
  if (ticket.waitingFor) return "muted";
  if (ticket.status === "working" || ticket.status === "done" || ticket.status === "blocked") return ticket.status;
  return "muted";
}

export function toneHue(tone: ChipTone, colors: Colors): string {
  switch (tone) {
    case "working":
      return colors.accent;
    case "done":
      return colors.statusSuccess;
    case "blocked":
      return colors.statusDanger;
    case "muted":
      return colors.foregroundMuted;
  }
}

// The chip's box: 22px square, so the chips line up down the list; a run's total on the
// Done fold row may need two digits, and then it grows to the left.
export const CHIP_SIZE = 22;

// A task's size in story points: a small rounded square, the number bold, in its state's
// colour. Decorative: the row's spoken label already says "size N points".
export function PointsChip({ colors, points, tone, style }: { colors: Colors; points: number; tone: ChipTone; style?: ViewStyle }) {
  const hue = toneHue(tone, colors);
  return (
    <View
      testID={`points-chip-${tone}`}
      aria-hidden
      style={[
        {
          flexShrink: 0,
          minWidth: CHIP_SIZE,
          height: CHIP_SIZE,
          paddingHorizontal: 4,
          borderRadius: 6,
          alignItems: "center",
          justifyContent: "center",
        },
        { ...stateTint(hue), ...stateRing(hue) } as unknown as ViewStyle,
        style,
      ]}
    >
      <Text numberOfLines={1} style={{ color: stateInk(hue, colors), fontSize: 12, lineHeight: 14, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
        {points}
      </Text>
    </View>
  );
}

// A stage's icon and colour: the four stages the workflow names, and a dot on the accent
// for any other stage (and for a working task that has none yet).
export type StageKind = "build" | "verify" | "review" | "fixes" | "other";

export function stageStyle(stage: string | undefined, colors: Colors): { kind: StageKind; icon: string; hue: string } {
  switch ((stage ?? "").trim().toLowerCase()) {
    case "build":
      return { kind: "build", icon: "Wrench", hue: colors.accent };
    case "verify":
      return { kind: "verify", icon: "ShieldCheck", hue: colors.statusSuccess };
    case "review":
      return { kind: "review", icon: "Eye", hue: colors.statusWarning };
    case "fixes":
      return { kind: "fixes", icon: "Bug", hue: colors.statusDanger };
    default:
      return { kind: "other", icon: "Dot", hue: colors.accent };
  }
}

// An icon on a tinted rounded square (the header's stat tiles) or circle (the Done fold
// row's check), in the same recipe as the chip.
export function TintedIcon({
  colors,
  icon,
  hue,
  size = CHIP_SIZE,
  iconSize = 13,
  round = false,
  testID,
}: {
  colors: Colors;
  icon: string;
  hue: string;
  size?: number;
  iconSize?: number;
  round?: boolean;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      aria-hidden
      style={[
        { flexShrink: 0, width: size, height: size, borderRadius: round ? size / 2 : 6, alignItems: "center", justifyContent: "center" },
        { ...stateTint(hue), ...stateRing(hue) } as unknown as ViewStyle,
      ]}
    >
      <Icon name={icon} size={iconSize} color={stateInk(hue, colors)} strokeWidth={2.25} />
    </View>
  );
}
