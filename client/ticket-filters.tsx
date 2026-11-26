import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, TextInput, View } from "react-native";
import { useProgressLanguage } from "./language";
import { PressableRow } from "./row";
import { TICKET_FILTERS, type TicketFilter, type TicketViewState } from "./ticket-filter";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Counts = Record<TicketFilter, number>;
type Messages = ReturnType<typeof useProgressLanguage>["messages"];

// What a filter is called: All, Working, Waiting or Blocked.
export function ticketFilterName(m: Messages, filter: TicketFilter): string {
  return { all: m.allItems, working: m.status.working, waiting: m.waiting, blocked: m.status.blocked }[filter];
}

// The ticket list's search and status filters: one line for the search, one for
// the filters, each carrying how much it would show.
export function TicketFilters({ colors, label, counts, view }: { colors: Colors; label: string; counts: Counts; view: TicketViewState }) {
  const { messages: m } = useProgressLanguage();
  return (
    <View style={{ paddingHorizontal: 10, paddingTop: 8, gap: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {/* A plain text field: Orca's panel is a web view, so typing works as it does anywhere else. */}
        <TextInput
          value={view.query}
          onChangeText={view.setQuery}
          placeholder={m.searchItems(label)}
          accessibilityLabel={m.searchItems(label)}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{
            flex: 1,
            minWidth: 0,
            color: colors.foreground,
            fontSize: 12,
            lineHeight: 18,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: colors.surface1,
          }}
        />
        {view.filtering ? clearButton(colors, m.clearFilters, m.clear, view.clear) : null}
      </View>
      {/* A group of toggle buttons, not tabs: the chips narrow one list instead of
          switching panels, so each is a button that says whether it is pressed. */}
      <View role="group" accessibilityLabel={m.filterItems(label)} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {TICKET_FILTERS.map((filter) => filterChip(colors, ticketFilterName(m, filter), counts[filter], view.filter === filter, () => view.setFilter(filter)))}
      </View>
    </View>
  );
}

// One of the status filters, with the number of tickets it would show: a filter
// with nothing in it says so ("Blocked 0") before it's chosen. Each is a toggle
// button that reports whether it is the chosen one, so Tab reaches it and Enter or
// Space presses it.
function filterChip(colors: Colors, label: string, count: number, selected: boolean, onPress: () => void) {
  return (
    <PressableRow
      key={label}
      colors={colors}
      onSurface1={selected}
      transparentAtRest={!selected}
      accessibilityRole="button"
      aria-pressed={selected}
      accessibilityLabel={`${label} ${count}`}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.border,
      }}
    >
      <Text style={{ color: selected ? colors.foreground : colors.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{label}</Text>
      <Text style={{ color: selected ? colors.foreground : colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontVariant: ["tabular-nums"] }}>{count}</Text>
    </PressableRow>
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
