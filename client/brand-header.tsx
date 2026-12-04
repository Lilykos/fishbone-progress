// Fishbone (guide §5.1, §6): the panel's header and its states before a run is shown. Every
// state of the panel opens with the same header (the logo, the plugin's name, the gear and
// the workspace), so loading, an error and the first run look like one plugin; the run's own
// header (client/panel.tsx) takes its place once a run is drawn.
import { useWorkspace, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { messages as m } from "./i18n";
import { Logo } from "./logo";
import { PressScale } from "./motion";
import { RunIdentity } from "./run-identity";
import { headerSurface, raised, stateInk, stateRing, stateTint } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

export function BrandHeader({ colors, workspaceId, gear }: { colors: Colors; workspaceId: string; gear: React.ReactNode }) {
  const place = useWorkspace(workspaceId, (workspace) => ({ name: workspace.name }));
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, ...headerSurface(colors), zIndex: 3 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Logo size={48} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>
              {m.productName}
            </Text>
            {gear}
          </View>
          <RunIdentity colors={colors} workspace={place} />
        </View>
      </View>
    </View>
  );
}

// Guide §6: nothing for the first second, then blocks in the shape of the dashboard (the
// stat row, the bar and a card of rows). The blocks are still, so reduced motion needs
// nothing more. The progressbar role and its name are what a screen reader hears.
export const SKELETON_DELAY_MS = 1_000;

export function LoadingSkeleton({ colors, delayMs = SKELETON_DELAY_MS }: { colors: Colors; delayMs?: number }) {
  const [shown, setShown] = useState(delayMs <= 0);
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => setShown(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs, shown]);
  const block = (width: number | `${number}%`, height: number, radius = 4) => ({ width, height, borderRadius: radius, backgroundColor: colors.surface2 });
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={m.loadingProgress} style={{ margin: 12, marginBottom: 0, gap: 12, opacity: shown ? 1 : 0 }}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        {[0, 1, 2].map((key) => (
          <View key={key} style={{ flex: 1, flexDirection: "row", gap: 6, alignItems: "center" }}>
            <View style={block(22, 22, 6)} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={block("70%", 8)} />
              <View style={block("90%", 12)} />
            </View>
          </View>
        ))}
      </View>
      <View style={block("100%", 8)} />
      <View style={{ borderRadius: 6, overflow: "hidden", ...raised(colors) }}>
        {[0, 1, 2].map((key) => (
          <View key={key} style={{ padding: 10, gap: 6, borderTopWidth: key ? 1 : 0, borderTopColor: colors.border }}>
            <View style={block("65%", 12)} />
            <View style={block("40%", 10)} />
          </View>
        ))}
      </View>
    </View>
  );
}

// Guide §5.8 and §6: an error is a danger callout that says what happened, then what to do,
// then offers Try again. The panel asks again every few seconds by itself, so the button
// only saves the wait.
export function ErrorCallout({ colors, message, hint, onRetry }: { colors: Colors; message: string; hint: string; onRetry(): void }) {
  const ink = stateInk(colors.statusDanger, colors);
  return (
    <View
      style={{ margin: 12, marginBottom: 0, padding: 10, gap: 8, borderRadius: 6, flexDirection: "row", ...stateTint(colors.statusDanger), ...stateRing(colors.statusDanger) }}
    >
      <Icon name="OctagonAlert" size={14} color={ink} />
      <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
        <Text accessibilityRole="alert" selectable style={{ color: ink, fontSize: 12, lineHeight: 18 }}>
          {/[.?!]$/.test(message) ? message : `${message}.`} {hint}
        </Text>
        <PressScale
          accessibilityRole="button"
          onPress={onRetry}
          outerStyle={{ alignSelf: "flex-start" }}
          style={({ pressed, hovered }) => ({ paddingHorizontal: 10, paddingVertical: 6, minHeight: 28, justifyContent: "center", borderRadius: 6, backgroundColor: pressed ? colors.surface2 : hovered ? colors.surface1 : "transparent", ...raised(colors) })}
        >
          <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.retry}</Text>
        </PressScale>
      </View>
    </View>
  );
}
