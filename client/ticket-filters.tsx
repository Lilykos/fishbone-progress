import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, TextInput, View } from "react-native";
import { useProgressLanguage } from "./language";
import { useNarrow } from "./narrow";
import { PressableRow } from "./row";
import { TabStrip } from "./tabs";
import { ticketFilterColor } from "./ticket-colors";
import { TICKET_FILTERS, type TicketFilter, type TicketViewState } from "./ticket-filter";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Counts = Record<TicketFilter, number>;
type Messages = ReturnType<typeof useProgressLanguage>["messages"];

// What a filter is called: All, Working, Waiting, Blocked or Done.
export function ticketFilterName(m: Messages, filter: TicketFilter): string {
  return { all: m.allItems, working: m.status.working, waiting: m.waiting, blocked: m.status.blocked, done: m.status.done }[filter];
}

// The search, small and quiet beside the list's title, so the rows keep the
// width. A plain text field: Orca's panel is a web view, so typing works as it
// does anywhere else. It narrows whatever filter tab is chosen.
export function TicketSearch({ colors, label, view }: { colors: Colors; label: string; view: TicketViewState }) {
  const { messages: m } = useProgressLanguage();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 1, minWidth: 0 }}>
      <TextInput
        value={view.query}
        onChangeText={view.setQuery}
        placeholder={m.searchItems(label)}
        accessibilityLabel={m.searchItems(label)}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{
          width: 150,
          flexShrink: 1,
          minWidth: 60,
          color: colors.foreground,
          fontSize: 11,
          lineHeight: 16,
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
        }}
      />
      {view.filtering ? clearButton(colors, m.clearFilters, m.clear, view.clear) : null}
    </View>
  );
}

// The ticket list's filters, as the panel's real tabs: All, Working, Waiting,
// Blocked and Done, each carrying how much it would show. All keeps the theme
// accent; the others take their state's color on the selected underline only.
// On a narrow panel the row scrolls sideways, like the history tabs, so every
// count stays reachable and each tab keeps a full spoken name.
export function TicketFilters({
  colors,
  label,
  counts,
  view,
  idBase = "ticket-filters",
}: {
  colors: Colors;
  label: string;
  counts: Counts;
  view: TicketViewState;
  idBase?: string;
}) {
  const { messages: m } = useProgressLanguage();
  const narrow = useNarrow();
  return (
    <TabStrip
      colors={colors}
      tabs={TICKET_FILTERS.map((filter) => {
        const name = ticketFilterName(m, filter);
        return {
          id: filter,
          label: name,
          count: counts[filter],
          accessibilityLabel: `${name} ${counts[filter]} ${counts[filter] === 1 ? label.toLowerCase() : `${label.toLowerCase()}s`}`,
          accent: ticketFilterColor(colors, filter),
        };
      })}
      selected={view.filter}
      onSelect={view.setFilter}
      narrow={narrow}
      overflow={narrow ? "scroll" : "fit"}
      idBase={idBase}
      style={{ paddingHorizontal: 10 }}
    />
  );
}

// Nothing matched: say what was asked for, and leave the way back beside it.
export function FilterEmpty({
  colors,
  label,
  query,
  filter,
  onClear,
}: {
  colors: Colors;
  label: string;
  query: string;
  filter: TicketFilter;
  onClear: () => void;
}) {
  const { messages: m } = useProgressLanguage();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 10,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      <Text style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
        {m.noFilteredItems(query.trim(), filter === "all" ? "" : ticketFilterName(m, filter), label)}
      </Text>
      {clearButton(colors, m.clearFilters, m.clear, onClear)}
    </View>
  );
}

// The way out of a search and filter, in the row that made them.
function clearButton(colors: Colors, hint: string, text: string, onPress: () => void) {
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={hint}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4 }}
    >
      <Icon name="X" size={12} color={colors.foregroundMuted} />
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontWeight: "500" }}>{text}</Text>
    </PressableRow>
  );
}
