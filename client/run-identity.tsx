// #55: the run header states, once, where the run is worked: the workspace and
// its branch. When the run started is its own line, directly above the finished
// or now line (owner request); it is what tells the run from an archived one of
// the same workspace opened beside it.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { Platform, Text, View } from "react-native";
import { formatClientClock, messages as m } from "./i18n";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Orca's own row: the worktree's name and the branch checked out in it. A
// folder workspace has no branch.
export type RunWorkspace = { name: string | null; branch: string | null };

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

// One muted line: "panel-hierarchy · Lilykos/panel-hierarchy". The name and
// branch are single tokens that truncate rather than widening a narrow panel;
// the line wraps between them.
export function RunIdentity({ colors, workspace }: { colors: Colors; workspace: RunWorkspace | null }) {
  const name = workspace?.name?.trim() || null;
  const branch = workspace?.branch?.trim() || null;
  if (!name && !branch) return null;
  const separator = { color: colors.foregroundMuted, fontSize: 11, lineHeight: 18 };
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" }}>
      {name ? (
        <Text numberOfLines={1} style={{ maxWidth: "100%", color: colors.foreground, fontSize: 12, lineHeight: 18, fontWeight: "600" }}>
          {name}
        </Text>
      ) : null}
      {name && branch ? <Text aria-hidden style={separator}>{m.metaSeparator}</Text> : null}
      {branch ? (
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0, maxWidth: "100%", color: colors.foregroundMuted, fontSize: 11, lineHeight: 18, fontFamily: mono() }}
        >
          {branch}
        </Text>
      ) : null}
    </View>
  );
}

// "Started Nov 26, 6:08 PM", one muted line.
export function RunStarted({ colors, startedAt }: { colors: Colors; startedAt: string | null }) {
  if (!startedAt) return null;
  return <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{m.runStarted(formatClientClock(startedAt))}</Text>;
}
