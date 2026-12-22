import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { messages as m } from "./i18n";
import { PressScale } from "./motion";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

// #57: the empty state leads with the prompt to hand an agent. Raw commands
// and the progress file's path stay behind one expandable details press.
export function EmptyState({ colors, file }: { colors: Colors; file: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const copyStarter = async () => {
    try {
      await copyText(m.starterPrompt());
      toast.show(m.starterCopied, { variant: "success" });
    } catch {
      toast.error(m.starterCopyFailed);
    }
  };
  return (
    <View style={{ padding: 12, paddingTop: 20, gap: 10 }}>
      {/* Guide §6: a 24px icon, a 14px heading, one sentence and one action. The gear is in the header above. */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="ListChecks" size={24} color={colors.foregroundMuted} />
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>
          {m.noProgress}
        </Text>
      </View>
      {/* The lead: one press puts the prompt where an agent will read it. */}
      <PressScale
        accessibilityRole="button"
        onPress={() => void copyStarter()}
        outerStyle={{ alignSelf: "flex-start", minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
        style={({ pressed, hovered }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.accent, opacity: pressed ? 0.7 : hovered ? 0.85 : 1 })}
      >
        <Icon name="Copy" size={14} color={colors.accentForeground} />
        <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.starterCopy}</Text>
      </PressScale>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{m.emptyIntroLead}</Text>
      <PressScale
        accessibilityRole="button"
        aria-expanded={open}
        onPress={() => setOpen((shown) => !shown)}
        outerStyle={{ alignSelf: "flex-start" }}
        style={({ pressed, hovered }) => ({ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 14, borderRadius: 4, backgroundColor: pressed ? colors.border : hovered ? colors.surface1 : "transparent" })}
      >
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={13} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.setupDetails}</Text>
      </PressScale>
      {open ? (
        <View style={{ gap: 10 }}>
          <View style={{ backgroundColor: colors.surface1, borderRadius: 6, padding: 10 }}>
            <Text selectable style={{ color: colors.foreground, fontFamily: mono(), fontSize: 12, lineHeight: 18 }}>
              {`fishbone-progress start "Build the export feature"\nfishbone-progress ticket add "Export button" --points 3`}
            </Text>
          </View>
          {/* So people know nothing lands in the repo. */}
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
            {m.savedOutside[0]}
            <Text selectable style={{ color: colors.foreground }}>
              {file}
            </Text>
            {m.savedOutside[1]}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
