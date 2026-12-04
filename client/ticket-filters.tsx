import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { messages as m } from "./i18n";
import { useNarrow } from "./narrow";
import { PressableRow } from "./row";
import { TabStrip } from "./tabs";
import { ticketFilterColor } from "./ticket-colors";
import { TICKET_FILTERS, type TicketFilter, type TicketViewState } from "./ticket-filter";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Counts = Record<TicketFilter, number>;
type Messages = typeof m;

// What a filter is called: All, Working, Waiting, Blocked or Done.
export function ticketFilterName(m: Messages, filter: TicketFilter): string {
  return { all: m.allItems, working: m.status.working, waiting: m.waiting, blocked: m.status.blocked, done: m.status.done }[filter];
}

// The search, small and quiet beside the list's title, so the rows keep the
// width: a rectangular field at the title row's height, with the search glyph
// inside it and a small × to clear while there is text (#93). A plain text field:
// Orca's panel is a web view, so typing works as it does anywhere else. It
// narrows whatever filter tab is chosen.
export function TicketSearch({ colors, label, view }: { colors: Colors; label: string; view: TicketViewState }) {
  const [focused, setFocused] = useState(false);
  const clearing = view.query.trim() !== "";
  return (
    // The wrapper carries the width, so the field gives way with it on a narrow panel instead of
    // running past the card's edge (it used to keep its 150px inside a shrinking wrapper).
    <View style={{ position: "relative", width: 150, flexShrink: 1, minWidth: 60 }}>
      <View pointerEvents="none" style={{ position: "absolute", left: 6, top: 0, bottom: 0, justifyContent: "center" }}>
        <Icon name="Search" size={11} color={colors.foregroundMuted} />
      </View>
      <TextInput
        value={view.query}
        onChangeText={view.setQuery}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={m.searchPlaceholder}
        placeholderTextColor={colors.foregroundMuted}
        accessibilityLabel={m.searchItems(label)}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{
          width: "100%",
          color: colors.foreground,
          fontSize: 11,
          lineHeight: 16,
          paddingLeft: 22,
          paddingRight: clearing ? 20 : 7,
          paddingVertical: 2,
          borderRadius: 4,
          borderWidth: 1,
          borderColor: focused ? colors.accent : colors.border,
          backgroundColor: colors.surface1,
        }}
      />
      {clearing ? (
        <View style={{ position: "absolute", right: 2, top: 0, bottom: 0, justifyContent: "center" }}>
          <PressableRow
            colors={colors}
            accessibilityRole="button"
            accessibilityLabel={m.clearFilters}
            onPress={view.clear}
            style={{ paddingHorizontal: 3, paddingVertical: 2, borderRadius: 4 }}
          >
            <Icon name="X" size={11} color={colors.foregroundMuted} />
          </PressableRow>
        </View>
      ) : null}
    </View>
  );
}

// Each filter's mark, the same one its rows draw: All lists them, Working is the
// activity pulse, Waiting a clock, Blocked a ban, Done a check (#93). A narrow
// row scrolls, which drops the icons as it always has.
const FILTER_ICONS: Record<TicketFilter, string> = {
  all: "ListChecks",
  working: "Activity",
  waiting: "Clock",
  blocked: "Ban",
  done: "Check",
};

// The ticket list's filters, as the panel's real tabs: All, Working, Waiting,
// Blocked and Done, each with its row's mark and how much it would show. All keeps
// the theme accent; the others take their state's color, on the selected underline
// and its icon. On a narrow panel the row scrolls sideways, like the history tabs,
// so every count stays reachable and each tab keeps a full spoken name.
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
  const narrow = useNarrow();
  return (
    <TabStrip
      colors={colors}
      tabs={TICKET_FILTERS.map((filter) => {
        const name = ticketFilterName(m, filter);
        return {
          id: filter,
          label: name,
          icon: FILTER_ICONS[filter],
          // Owner request: an empty filter drops its 0, so the row has room for every icon.
          count: counts[filter] || undefined,
          accessibilityLabel: `${name} ${counts[filter]} ${counts[filter] === 1 ? label.toLowerCase() : `${label.toLowerCase()}s`}`,
          accent: ticketFilterColor(colors, filter),
        };
      })}
      selected={view.filter}
      onSelect={view.setFilter}
      narrow={narrow}
      overflow={narrow ? "scroll" : "wrap"}
      keepIcons
      idBase={idBase}
      style={{ paddingHorizontal: 6 }}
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
