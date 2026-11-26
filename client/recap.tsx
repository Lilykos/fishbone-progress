// Orca (#52): the one Copy recap action, for the current run in the panel and
// for a run opened read-only from the run browser. It copies the shared
// formatter's text and touches nothing else: no worker request, no agent, no
// work started. The text is built from the same dashboard the screen shows, so
// the panel and the command can never disagree.
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text } from "react-native";
import type { Dashboard } from "../shared/dashboard";
import { recapText, type RecapFileState } from "../shared/show";
import { useProgressLanguage } from "./language";
import { PressScale } from "./motion";

export function CopyRecapButton({
  colors,
  dashboard,
  workspace,
  historical = false,
  files,
}: {
  colors: { foregroundMuted: string; border: string; surface2: string };
  dashboard: Dashboard;
  // The workspace directory the run was recorded in, named in the recap.
  workspace: string;
  // True when this is a recorded run from history: the recap says so.
  historical?: boolean;
  // What the run browser found at each deliverable's path (#50).
  files?: readonly RecapFileState[];
}) {
  const { messages: m } = useProgressLanguage();
  const toast = useToast();
  const copy = async () => {
    try {
      await copyText(recapText({ dashboard, nowMs: Date.now(), workspace, historical, files }));
      toast.show(m.recapCopied, { variant: "success" });
    } catch {
      toast.error(m.recapCopyFailed);
    }
  };
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={m.copyRecap}
      onPress={copy}
      style={({ pressed, hovered }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 7,
        paddingVertical: 4,
        borderRadius: 4,
        backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
      })}
    >
      <Icon name="Copy" size={13} color={colors.foregroundMuted} />
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.copyRecap}</Text>
    </PressScale>
  );
}
