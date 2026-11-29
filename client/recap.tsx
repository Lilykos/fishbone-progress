// Orca (#52): the one Copy recap action, for the current run in the panel and
// for a run opened read-only from the run browser. It copies the shared
// formatter's text and touches nothing else: no worker request, no agent, no
// work started. The text is built from the same dashboard the screen shows, so
// the panel and the command can never disagree.
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View } from "react-native";
import type { Dashboard } from "../shared/dashboard";
import { recapText, type RecapFileState } from "../shared/show";
import { messages as m } from "./i18n";
import { PressScale } from "./motion";

type RecapSource = {
  dashboard: Dashboard;
  // The workspace directory the run was recorded in, named in the recap.
  workspace: string;
  // True when this is a recorded run from history: the recap says so.
  historical?: boolean;
  // What the run browser found at each deliverable's path (#50).
  files?: readonly RecapFileState[];
};

// The one copy path: the same text, the same two toasts, wherever the button is.
function copyRecap(toast: ReturnType<typeof useToast>, { dashboard, workspace, historical = false, files }: RecapSource) {
  return copyText(recapText({ dashboard, nowMs: Date.now(), workspace, historical, files })).then(
    () => toast.show(m.recapCopied, { variant: "success" }),
    () => toast.error(m.recapCopyFailed),
  );
}

// Owner request: Copy recap as one more footer line, laid out like the other footer
// lines (an icon and a sentence on the left, a text action on the right).
export function RecapRow({ colors, dashboard, workspace }: { colors: { foregroundMuted: string; foreground: string; border: string; surface2: string }; dashboard: Dashboard; workspace: string }) {
  const toast = useToast();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, flex: 1, minWidth: 180 }}>
        <View style={{ paddingTop: 2 }}>
          <Icon name="Copy" size={13} color={colors.foregroundMuted} />
        </View>
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.recapHint}</Text>
      </View>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={m.copyRecap}
        onPress={() => void copyRecap(toast, { dashboard, workspace })}
        style={({ pressed, hovered }) => ({
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 4,
          backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
        })}
      >
        <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.copyRecap}</Text>
      </PressScale>
    </View>
  );
}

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
  const toast = useToast();
  const copy = () => copyRecap(toast, { dashboard, workspace, historical, files });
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
