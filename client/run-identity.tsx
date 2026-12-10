// #55: the run header states, once, where the run is worked: the workspace's
// name, faded (owner request). When the run started is its own line, directly above the finished
// or now line; it is what tells the run from an archived one of the same
// workspace opened beside it.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { Text, View } from "react-native";
import { formatClientClock, messages as m } from "./i18n";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Orca's own row, reduced to the worktree's name.
type RunWorkspace = { name: string | null };

// The line under the header's lockup (fishbone wordmark): the run's title (foreground,
// 13/18 semibold, the panel's heading), " · ", then the workspace's name (muted, 12/18).
// One flow of text, so a long title or name wraps onto the next line at a narrow panel
// rather than widening it. Without a run it is the workspace's name alone, or nothing.
export function RunIdentity({ colors, title = null, workspace }: { colors: Colors; title?: string | null; workspace: RunWorkspace | null }) {
  const name = workspace?.name?.trim() || null;
  const heading = title?.trim() || null;
  if (!name && !heading) return null;
  return (
    <Text style={{ maxWidth: "100%", color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
      {heading ? (
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
          {heading}
        </Text>
      ) : null}
      {/* A no-break space before the dot keeps it with the title's last word when the line wraps. */}
      {heading && name ? <Text aria-hidden>{m.metaSeparator.replace(/^ /, "\u00a0")}</Text> : null}
      {name ? <Text>{name}</Text> : null}
    </Text>
  );
}

// Every dated line (Started, Finished, Last updated) puts its label in one fixed
// column, so the dates start at the same place (owner request).
// Exported for tests.
export const DATE_LABEL_WIDTH = 60;

export function DatedLine({
  colors,
  label,
  labelStyle,
  children,
}: {
  colors: Colors;
  label: string;
  labelStyle?: { color?: string; fontWeight?: "600" };
  children: React.ReactNode;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
      <Text numberOfLines={1} style={{ width: DATE_LABEL_WIDTH, flexShrink: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, ...labelStyle }}>
        {label}
      </Text>
      <Text style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{children}</Text>
    </View>
  );
}

// "Started" and the run's start, in the shared label column.
export function RunStarted({ colors, startedAt }: { colors: Colors; startedAt: string | null }) {
  if (!startedAt) return null;
  return (
    <DatedLine colors={colors} label={m.factStarted}>
      {formatClientClock(startedAt)}
    </DatedLine>
  );
}
