import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useRef, useState } from "react";
import { type LayoutChangeEvent, Pressable, ScrollView, Text, View } from "react-native";
import { useReducedMotion } from "./motion";
import { withAlpha } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

export interface TabEntry<Id extends string> {
  id: Id;
  label: string;
  icon?: string | null;
  // A count badge beside the label; none when undefined.
  count?: number;
  // A longer name for a tab whose label has no words (narrow filter tabs).
  accessibilityLabel?: string;
  // The selected underline's color, when the tab has a state color of its own
  // (the ticket filters, #82). Unselected tabs stay neutral.
  accent?: string;
  // Something inside this tab is waiting for the reader, said in words for a
  // screen reader and marked with one small dot. The label and count stay as
  // they are: a cue, not a second list of what is inside (a review belongs with
  // its deliverable, not above the tabs).
  pending?: string;
}

// The color under a tab: its own state color while chosen, the theme accent when
// it has none, and a neutral rule on hover or press. Never color the unchosen
// tabs: aria-selected still says which one is chosen.
// Exported for tests.
export function tabRuleColor(colors: Colors, entry: { accent?: string }, selected: boolean, active = false): string {
  return selected ? entry.accent ?? colors.accent : active ? colors.border : "transparent";
}

// The color of a tab's icon: the chosen tab's icon takes its state color, as its
// underline does (#93); an unselected one stays muted, like its label.
// Exported for tests.
export function tabIconColor(colors: Colors, entry: { accent?: string }, selected: boolean): string {
  return selected ? entry.accent ?? colors.accent : colors.foregroundMuted;
}

// What the row does when its tabs don't fit on one line: wrap onto a second line,
// drop the icons first and wrap only if that's still not enough, or scroll
// sideways in one row, as on phones, where a faded edge and an arrow show there's more.
type TabOverflow = "wrap" | "fit" | "scroll";

// A row of tabs over a bottom rule, as in the panel's history card and the
// ticket dialog. Narrow tightens the spacing so three tabs fit the 320px sidebar.
export function TabStrip<Id extends string>({
  colors,
  tabs,
  selected,
  onSelect,
  narrow = false,
  overflow = "wrap",
  idBase = "tabs",
  style,
  keepIcons = false,
}: {
  colors: Colors;
  tabs: Array<TabEntry<Id>>;
  selected: Id;
  onSelect(id: Id): void;
  narrow?: boolean;
  overflow?: TabOverflow;
  // Prefix for the tab and tab panel ids, so a tab names the panel it controls.
  idBase?: string;
  style?: object;
  // Owner request: the filters keep their icons, wrapping or scrolling instead.
  keepIcons?: boolean;
}) {
  // Set once the tabs wrapped with icons, for this set of tabs.
  const ids = tabs.map((entry) => entry.id).join();
  // The tab set that wrapped, and the row's width when it did: a wider row tries the
  // icons again (owner report: one early narrow layout dropped them for good).
  const [wrappedFor, setWrappedFor] = useState<{ ids: string; width: number } | null>(null);
  const scroller = useRef<ScrollView>(null);
  const widths = useRef(new Map<string, number>());
  // The tab the row last scrolled to; null until the first scroll, which jumps.
  const revealed = useRef<string | null>(null);
  const size = useRef({ viewport: 0, content: 0, offset: 0 });
  const [hidden, setHidden] = useState({ before: false, after: false });
  const reduced = useReducedMotion();
  const tabNodes = useRef(new Map<string, View>());
  const panelId = `${idBase}-panel`;
  const scroll = overflow === "scroll";
  // Scrolling rows go without icons, so less of the row is hidden.
  const iconless = !keepIcons && (scroll || (overflow === "fit" && wrappedFor?.ids === ids));
  // Tabs that keep their icons sit a little closer, so the icons fit on one line more often.
  const gap = keepIcons ? 8 : narrow ? 10 : 16;
  const rule = { borderBottomWidth: 1, borderBottomColor: colors.border };
  // The next scrolling row is a new scroll view, which starts at the left.
  if (!scroll) {
    size.current.offset = 0;
    revealed.current = null;
    if (hidden.before || hidden.after) setHidden({ before: false, after: false });
  }
  // Centers a tab in the visible part of the row, so the ones beside it show too.
  // Positions come from widths, since a tab that moves without resizing never reports it.
  const reveal = (id: string) => {
    const upTo = tabs.slice(0, tabs.findIndex((entry) => entry.id === id) + 1).map((entry) => widths.current.get(entry.id));
    const { viewport } = size.current;
    if (!upTo.length || !viewport || upTo.includes(undefined)) return;
    const width = upTo.pop()!;
    const x = upTo.reduce((sum: number, w) => sum + w! + gap, 0);
    scroller.current?.scrollTo({ x: Math.max(0, x + width / 2 - viewport / 2), animated: !reduced && revealed.current !== null });
    revealed.current = id;
  };
  // Moves focus with the choice, as the W3C tabs pattern asks: the row is one
  // tab stop, and the arrow, Home and End keys walk it.
  const moveTo = (id: string) => {
    onSelect(id as Id);
    tabNodes.current.get(id)?.focus?.();
    if (scroll) reveal(id);
  };
  const onKeyDown = (event: KeyEvent) => {
    const key = event.key ?? event.nativeEvent?.key;
    const index = tabs.findIndex((entry) => entry.id === selected);
    if (!tabs.length || index < 0) return;
    let next: TabEntry<Id> | undefined;
    if (key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
    else if (key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
    else if (key === "Home") next = tabs[0];
    else if (key === "End") next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault?.();
    moveTo(next.id);
  };
  // Scrolls to the chosen tab once it can be measured, and not again until the choice changes.
  const settle = () => {
    if (revealed.current !== selected) reveal(selected);
  };
  // A chevron press moves the row most of its width that way.
  const page = (direction: 1 | -1) => {
    const { viewport, content, offset } = size.current;
    const x = Math.max(0, Math.min(offset + direction * (viewport - 48), content - viewport));
    scroller.current?.scrollTo({ x, animated: !reduced });
  };
  // Which ends have tabs scrolled out of sight, so those edges fade.
  const measure = (next: Partial<typeof size.current>) => {
    const s = Object.assign(size.current, next);
    const before = s.offset > 1;
    const after = s.offset + s.viewport < s.content - 1;
    if (before !== hidden.before || after !== hidden.after) setHidden({ before, after });
  };
  const items = tabs.map((entry) => (
    <Tab
      key={entry.id}
      colors={colors}
      narrow={narrow}
      entry={iconless ? { ...entry, icon: null } : entry}
      selected={entry.id === selected}
      tabIndex={entry.id === selected ? 0 : -1}
      tabId={`${idBase}-tab-${entry.id}`}
      panelId={panelId}
      tabRef={(node) => {
        if (node) tabNodes.current.set(entry.id, node);
        else tabNodes.current.delete(entry.id);
      }}
      onKeyDown={onKeyDown}
      onPress={() => {
        onSelect(entry.id);
        if (scroll) reveal(entry.id);
      }}
      onLayout={
        scroll
          ? (event) => {
              widths.current.set(entry.id, event.nativeEvent.layout.width);
              settle();
            }
          : undefined
      }
    />
  ));
  if (scroll) {
    // Scrolling rows sit on Paseo's phone sheet, which is surface0.
    return (
      <View style={[{ position: "relative" }, style]}>
        <ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          scrollEventThrottle={16}
          onLayout={(event) => {
            measure({ viewport: event.nativeEvent.layout.width });
            settle();
          }}
          onContentSizeChange={(width) => measure({ content: width })}
          onScroll={(event) => measure({ offset: event.nativeEvent.contentOffset.x })}
          contentContainerStyle={{ flexGrow: 1, flexDirection: "row", columnGap: gap, ...rule }}
        >
          {items}
        </ScrollView>
        {hidden.before ? <EdgeFade colors={colors} side="left" onPress={() => page(-1)} /> : null}
        {hidden.after ? <EdgeFade colors={colors} side="right" onPress={() => page(1)} /> : null}
      </View>
    );
  }
  return (
    <View
      accessibilityRole="tablist"
      // One row is 32px (8 + 18 + 6); anything taller wrapped.
      onLayout={
        overflow === "fit"
          ? (event) => {
              const { height, width = 0 } = event.nativeEvent.layout as { height: number; width?: number };
              if (!iconless && height > 40) setWrappedFor({ ids, width });
              else if (iconless && wrappedFor && width > wrappedFor.width + 1) setWrappedFor(null);
            }
          : undefined
      }
      style={[{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, ...rule }, style]}
    >
      {items}
    </View>
  );
}

// The bits of a key event the tabs need: React Native Web hands the DOM event through.
type KeyEvent = {
  key?: string;
  nativeEvent?: { key?: string };
  preventDefault?: () => void;
};

// The panel a tab controls. The tab names it, and it names the tab back.
export function TabPanel({ idBase = "tabs", selected, children }: { idBase?: string; selected: string; children: React.ReactNode }) {
  return (
    <View role="tabpanel" id={`${idBase}-panel`} aria-labelledby={`${idBase}-tab-${selected}`}>
      {children}
    </View>
  );
}

const FADE_SLICES = 12;

// Fades a row that scrolls on past this edge, with a chevron at the edge, so the
// cue shows even when the next tab sits wholly out of sight. The slices stand in
// for a gradient, which React Native Web lacks (see pill-popover.tsx).
function EdgeFade({ colors, side, onPress }: { colors: Colors; side: "left" | "right"; onPress(): void }) {
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", top: 0, bottom: 0, [side]: 0, flexDirection: side === "right" ? "row" : "row-reverse" }}>
      {Array.from({ length: FADE_SLICES }, (_, i) => (
        <View key={i} pointerEvents="none" style={{ width: 2, backgroundColor: withAlpha(colors.surface0, (i + 1) / (FADE_SLICES + 1)) ?? undefined }} />
      ))}
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onPress}
        hitSlop={8}
        style={{ width: 16, justifyContent: "center", alignItems: side === "right" ? "flex-end" : "flex-start", backgroundColor: colors.surface0 }}
      >
        <Icon name={side === "right" ? "ChevronRight" : "ChevronLeft"} size={14} color={colors.foregroundMuted} />
      </Pressable>
    </View>
  );
}

// The words a pending cue is read by, kept out of the tab's visible row.
function pendingId(tabId: string): string {
  return `${tabId}-pending`;
}

const srOnly = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  borderWidth: 0,
} as const;

// Instant feedback: tabs switch often, so hover and press change color only.
function Tab<Id extends string>({
  colors,
  narrow,
  entry,
  selected,
  tabIndex,
  tabId,
  panelId,
  tabRef,
  onKeyDown,
  onPress,
  onLayout,
}: {
  colors: Colors;
  narrow: boolean;
  entry: TabEntry<Id>;
  selected: boolean;
  tabIndex: 0 | -1;
  tabId: string;
  panelId: string;
  tabRef?(node: View | null): void;
  onKeyDown(event: KeyEvent): void;
  onPress(): void;
  onLayout?(event: LayoutChangeEvent): void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <>
    <Pressable
      ref={tabRef}
      accessibilityRole="tab"
      accessibilityLabel={entry.accessibilityLabel}
      {...(entry.pending ? { "aria-describedby": pendingId(tabId) } : {})}
      aria-selected={selected}
      aria-controls={panelId}
      id={tabId}
      tabIndex={tabIndex}
      onPress={onPress}
      // React Native's Pressable types leave out the web key handler, which
      // React Native Web passes through to the DOM (#59).
      {...({ onKeyDown } as Partial<React.ComponentProps<typeof Pressable>>)}
      onLayout={onLayout}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: narrow ? 4 : 6,
        paddingTop: 8,
        paddingBottom: 6,
        marginBottom: -1,
        borderBottomWidth: 2,
        borderBottomColor: tabRuleColor(colors, entry, selected, pressed || hovered),
      })}
    >
      {entry.icon ? <Icon name={entry.icon} size={14} color={tabIconColor(colors, entry, selected)} /> : null}
      <Text style={{ color: selected || hovered ? colors.foreground : colors.foregroundMuted, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
        {entry.label}
      </Text>
      {/* One 5px dot: the tab itself is unchanged, so nothing shouts. */}
      {entry.pending ? (
        <View aria-hidden style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accent, alignSelf: "flex-start", marginTop: 6 }} />
      ) : null}
      {/* Count badge: muted on both tabs; the chosen tab's number reads darker. */}
      {entry.count !== undefined ? (
        <View style={{ minWidth: 16, paddingHorizontal: 4, borderRadius: 4, alignItems: "center", backgroundColor: colors.surface2 }}>
          <Text
            style={{
              color: selected ? colors.foreground : colors.foregroundMuted,
              fontSize: 10,
              lineHeight: 14,
              fontWeight: "600",
              fontVariant: ["tabular-nums"],
            }}
          >
            {entry.count}
          </Text>
        </View>
      ) : null}
    </Pressable>
    {/* The words behind the dot, beside the tab rather than inside it: they are
        its description (aria-describedby), not part of its name. */}
    {entry.pending ? (
      <Text nativeID={pendingId(tabId)} style={srOnly}>
        {entry.pending}
      </Text>
    ) : null}
    </>
  );
}
