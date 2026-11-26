// #55: the run header states, once, where the run is worked and when it
// started. The panel only ever shows the current run; the start marker is what
// tells it from an archived run of the same workspace opened beside it.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { Platform, Text, View } from "react-native";
import { formatClientClock } from "./i18n";
import { useProgressLanguage } from "./language";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Orca's own row: the worktree's name and the branch checked out in it. A
// folder workspace has no branch.
export type RunWorkspace = { name: string | null; branch: string | null };

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

// One muted line: "panel-hierarchy · Lilykos/panel-hierarchy · Started Nov 26,
// 6:08 PM". The name and branch are single tokens that truncate rather than
// widening a narrow panel; the line wraps between them and the start marker.
export function RunIdentity({ colors, workspace, startedAt }: { colors: Colors; workspace: RunWorkspace | null; startedAt: string | null }) {
  const { messages: m, locale } = useProgressLanguage();
  const name = workspace?.name?.trim() || null;
  const branch = workspace?.branch?.trim() || null;
  const started = startedAt ? m.runStarted(formatClientClock(locale, startedAt)) : null;
  if (!name && !branch && !started) return null;
  const separator = { color: colors.foregroundMuted, fontSize: 11, lineHeight: 18 };
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" }}>
      {name ? (
        <Text numberOfLines={1} style={{ maxWidth: "100%", color: colors.foreground, fontSize: 12, lineHeight: 18, fontWeight: "600" }}>
          {name}
        </Text>
      ) : null}
      {name && (branch || started) ? <Text aria-hidden style={separator}>{m.metaSeparator}</Text> : null}
      {branch ? (
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0, maxWidth: "100%", color: colors.foregroundMuted, fontSize: 11, lineHeight: 18, fontFamily: mono() }}
        >
          {branch}
        </Text>
      ) : null}
      {branch && started ? <Text aria-hidden style={separator}>{m.metaSeparator}</Text> : null}
      {started ? <Text style={separator}>{started}</Text> : null}
    </View>
  );
}
