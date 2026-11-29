// Owner request: the panel's footer lines sit in one collapsed section, "More options",
// with the same header chevron as the Activity drawer. It starts closed; the rows
// stay mounted (the Drawer hides them) so their pressables are the same either way.
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Text, View } from "react-native";
import { messages as m } from "./i18n";
import { Drawer, PressScale } from "./motion";

export function MoreOptions({
  colors,
  children,
}: {
  colors: { foreground: string; foregroundMuted: string; border: string; surface1: string };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 16, marginHorizontal: 12 }}>
      <PressScale
        accessibilityRole="button"
        aria-expanded={open}
        onPress={() => setOpen((shown) => !shown)}
        style={({ pressed, hovered }) => ({
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 28,
          paddingHorizontal: 6,
          borderRadius: 4,
          backgroundColor: pressed ? colors.border : hovered ? colors.surface1 : "transparent",
        })}
      >
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontWeight: "600" }}>{m.moreOptions}</Text>
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={14} color={colors.foregroundMuted} />
      </PressScale>
      <Drawer open={open}>
        <View style={{ gap: 12, paddingTop: 8 }}>{children}</View>
      </Drawer>
    </View>
  );
}
