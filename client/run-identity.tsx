// #55: the run header states, once, where the run is worked: the workspace's
// name, faded (the branch is known from being inside the workspace, owner
// request). When the run started is its own line, directly above the finished
// or now line; it is what tells the run from an archived one of the same
// workspace opened beside it.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { Text, View } from "react-native";
import { formatClientClock, messages as m } from "./i18n";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Orca's own row: the worktree's name and the branch checked out in it. Only the
// name is drawn. A folder workspace has no branch.
export type RunWorkspace = { name: string | null; branch: string | null };

// The workspace's name, one faded line that truncates rather than widening a
// narrow panel.
export function RunIdentity({ colors, workspace }: { colors: Colors; workspace: RunWorkspace | null }) {
  const name = workspace?.name?.trim() || null;
  if (!name) return null;
  return (
    <Text numberOfLines={1} style={{ maxWidth: "100%", color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
      {name}
    </Text>
  );
}

// Every dated line (Started, Finished, Last updated) puts its label in one fixed
// column, so the dates start at the same place (owner request).
export const DATE_LABEL_WIDTH = 76;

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
