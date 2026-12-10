import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View } from "react-native";
import type { StuckItem } from "../shared/dashboard";
import { SectionTitle } from "./section-title";
import { stateInk, stateRing, stateTint } from "./surfaces";
import { messages as m } from "./i18n";
import { When } from "./when";
import { useNarrow } from "./narrow";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

const STUCK_ICON: Record<StuckItem["kind"], string> = { blocked: "Ban", manual: "Flag" };

export function StuckSection({ colors, items, now }: { colors: Colors; items: StuckItem[]; now: number }) {
  const narrow = useNarrow();
  return (
    // Fishbone (guide §5.8): the Stuck card is an attention callout, the state recipe in the danger colour.
    <View style={{ margin: 12, marginBottom: 0, borderRadius: 6, overflow: "hidden", ...stateTint(colors.statusDanger), ...stateRing(colors.statusDanger) }}>
      <SectionTitle
        colors={colors}
        icon="OctagonAlert"
        title={m.stuck}
        color={stateInk(colors.statusDanger, colors)}
        style={{ borderBottomWidth: 1, borderBottomColor: colors.border }}
      />
      {items.map((item, index) => (
        <View
          key={item.key}
          style={{ flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: index ? 1 : 0, borderTopColor: colors.border }}
        >
          {/* Optical: centers the 14px icon on the 18px title line. */}
          <View style={{ paddingTop: 2 }}>
            <Icon name={STUCK_ICON[item.kind]} size={14} color={colors.statusDanger} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18 }}>{item.title}</Text>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
              {item.kind === "blocked" ? m.blockedSince(item.note, narrow) : null}
              {item.kind === "manual" ? `${item.ticketId ? `${item.reason}${m.sentenceBreak}` : ""}${m.flagged}` : null}
              <When colors={colors} iso={item.since} now={now} />
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}
