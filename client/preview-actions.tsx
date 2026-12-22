import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View, type ViewStyle } from "react-native";
import { PressScale } from "./motion";
import { raised } from "./surfaces";
import { messages as m } from "./i18n";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// A dialog footer button: 13px label and 14px icon, 30px tall. Icon-only is a 30px square.
export function DialogButton({
  colors,
  icon,
  label,
  accessibilityLabel,
  onPress,
  onBlur,
  outerStyle,
  ref,
}: {
  colors: Colors;
  icon: string;
  label?: string;
  accessibilityLabel?: string;
  onPress(): void;
  onBlur?(): void;
  outerStyle?: ViewStyle;
  ref?: React.Ref<View>;
}) {
  return (
    <PressScale
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onBlur={onBlur}
      outerStyle={[{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }, outerStyle]}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: label ? 6 : 8,
        paddingLeft: label ? 8 : 8,
        paddingRight: label ? 10 : 8,
        borderRadius: 6,
        ...raised(colors),
        backgroundColor: pressed ? colors.surface1 : colors.surface2,
      })}
    >
      <Icon name={icon} size={14} color={colors.foreground} />
      {label ? <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18 }}>{label}</Text> : null}
    </PressScale>
  );
}

// Returns to the dialog this one was opened from. For surface1 dialogs.
export function BackButton({ colors, onPress }: { colors: Colors; onPress(): void }) {
  return <DialogButton colors={colors} icon="ChevronLeft" label={m.back} onPress={onPress} outerStyle={{ alignSelf: "flex-start" }} />;
}

// Previous and next through a gallery, with "2 of 3" between.
export function Stepper({
  colors,
  index,
  count,
  onStep,
  nextRef,
}: {
  colors: Colors;
  index: number;
  count: number;
  onStep(offset: number): void;
  nextRef: React.Ref<View>;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <DialogButton colors={colors} icon="ChevronLeft" accessibilityLabel={m.previousFile} onPress={() => onStep(-1)} />
      <Text style={{ minWidth: 44, textAlign: "center", color: colors.foregroundMuted, fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] }}>
        {m.galleryPosition(index + 1, count)}
      </Text>
      <DialogButton ref={nextRef} colors={colors} icon="ChevronRight" accessibilityLabel={m.nextFile} onPress={() => onStep(1)} />
    </View>
  );
}
