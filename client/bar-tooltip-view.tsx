import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { Text, View } from "react-native";
import type { BarTooltip as BarTooltipText } from "./bar-tooltip";
import { opaqueSurface, raised } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The tooltip over a progress bar segment (#237): three lines in the panel's small type, a
// 1px border and an opaque card (#239). It floats above the bar (below it when there is no room)
// and never takes the pointer, so moving across the segments stays smooth. Its text is
// read by the segment's own aria-label, so the tooltip itself is hidden from screen readers.
export const BAR_TOOLTIP_WIDTH = 240;
// The gap between the bar and the tooltip's edge.
export const BAR_TOOLTIP_GAP = 6;
// The room a tooltip above the bar needs: its three lines, padding and the gap.
export const BAR_TOOLTIP_ROOM = 110;

export function BarTooltip({ colors, text, left, width, below }: { colors: Colors; text: BarTooltipText; left: number; width: number; below: boolean }) {
  const line = { fontSize: 12, lineHeight: 17 } as const;
  // The bar is 8px tall, so an offset from its edge is the bar's height plus the gap.
  const edge = 8 + BAR_TOOLTIP_GAP;
  return (
    <View
      testID="bar-tooltip"
      aria-hidden
      pointerEvents="none"
      style={{
        position: "absolute",
        left,
        width,
        ...(below ? { top: edge } : { bottom: edge }),
        zIndex: 10,
        gap: 2,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        ...opaqueSurface(colors),
        ...raised(colors),
      }}
    >
      <Text testID="bar-tooltip-title" numberOfLines={2} style={{ ...line, fontWeight: "600", color: colors.foreground }}>
        {text.title}
      </Text>
      <Text testID="bar-tooltip-meta" numberOfLines={1} style={{ ...line, color: colors.foregroundMuted }}>
        {text.meta}
      </Text>
      {text.time ? (
        <Text testID="bar-tooltip-time" numberOfLines={1} style={{ ...line, color: colors.foregroundMuted }}>
          {text.time}
        </Text>
      ) : null}
    </View>
  );
}
