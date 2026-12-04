import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import { workedMinutes, type Dashboard, type Liveness, type ProgressSegment, type ReportingGap, type Ticket } from "../shared/dashboard";
import { barTooltip, barTooltipLeft, segmentSpokenLabel } from "./bar-tooltip";
import { BAR_TOOLTIP_ROOM, BAR_TOOLTIP_WIDTH, BarTooltip } from "./bar-tooltip-view";
import { formatClientMinutes, formatClientWorkDone, messages as m } from "./i18n";
import { useReducedMotion } from "./motion";
import { segmentPaint, segmentState } from "./progress-bar";
import { FACT_LABEL_SIZE } from "./type-sizes";
import { TintedIcon } from "./state-marks";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The header's bar: one segment per task, as wide as its size in points (#230). A segment's fill
// is its own ticket's state (see progress-bar.ts), not the percent done.
export function ProgressBar({
  colors,
  progress,
  tickets,
  now,
  liveness,
  reporting,
  onTooltipOpen,
}: {
  colors: Colors;
  progress: Dashboard["progress"];
  tickets: Ticket[];
  now: number;
  liveness: Liveness;
  reporting: ReportingGap[];
  // Told when a segment's tooltip opens or closes, so the panel can raise this section above the header (#243).
  onTooltipOpen?: (open: boolean) => void;
}) {
  const quiet = new Set(reporting.map((gap) => gap.ticketId));
  const worked = progress.tookMin ?? workedMinutes(tickets, now);
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  // The segment under the pointer (#237), where its tooltip sits, and where each segment is in
  // the bar so the tooltip can be centred over it.
  const [hovered, setHovered] = useState<string | null>(null);
  const [below, setBelow] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const [spans, setSpans] = useState<Record<string, { x: number; width: number }>>({});
  const wrap = useRef<View>(null);
  const show = (id: string) => {
    setHovered(id);
    // Above the bar when there is room over it, below it when the bar sits near the top of the window.
    wrap.current?.measureInWindow((_x, y) => setBelow(y < BAR_TOOLTIP_ROOM));
  };
  const hide = (id: string) => setHovered((current) => (current === id ? null : current));
  const tip = hovered ? barTooltip(byId.get(hovered), now) : null;
  const span = hovered ? spans[hovered] : undefined;
  // Open means the tooltip is drawn, not that a segment is hovered: a refresh can drop the hovered
  // segment with no pointer-leave, and the panel must not keep the bar raised for a tooltip that is gone.
  // Reported when it opens and closes; closing also on unmount.
  const tooltipOpen = Boolean(tip && span);
  useEffect(() => {
    onTooltipOpen?.(tooltipOpen);
    return () => onTooltipOpen?.(false);
  }, [tooltipOpen, onTooltipOpen]);
  const tipWidth = Math.min(BAR_TOOLTIP_WIDTH, barWidth || BAR_TOOLTIP_WIDTH);
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 12, gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      {/* The run's figures as stat tiles (#245): DONE ~57%, then WORKED and LEFT, or TOOK alone once the
          run is finished. Each is a tinted square with its icon, the small uppercase label over the bold
          value. One row that wraps on a narrow panel; the words and their order are the ones the flat
          line had. The tilde says DONE is a share of the points, not finished; at 100 there is none. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: TILE_GAP, rowGap: 8 }}>
        {/* A labelled plain view has no role, and a screen reader drops its name; a group keeps the sentence (#208). */}
        {statTile({
          colors,
          id: "done",
          icon: "CircleCheck",
          hue: colors.statusSuccess,
          label: m.factDone,
          value: progress.percent < 100 ? `~${progress.percent}%` : `${progress.percent}%`,
          spoken: m.workDoneSpoken(progress.percent),
        })}
        {/* The time: what has been worked so far, running tickets included, and LEFT once the forecast
            exists (three finished tickets; work time, not wall-clock). Finished: what it took, alone. */}
        <View role="group" accessibilityLabel={formatClientWorkDone(worked, progress.tookMin, progress.forecastLeftMin)} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: TILE_GAP, rowGap: 8 }}>
          {[
            progress.tookMin !== undefined
              ? { id: "took", icon: "Timer", hue: colors.accent, label: m.factTook, value: worked < 1 ? m.zeroMinutes : formatClientMinutes(worked) }
              : { id: "worked", icon: "Timer", hue: colors.accent, label: m.factWorked, value: worked < 1 ? m.zeroMinutes : formatClientMinutes(worked) },
            ...(progress.tookMin === undefined && progress.forecastLeftMin !== null
              ? [{ id: "left", icon: "Hourglass", hue: colors.statusWarning, label: m.factLeft, value: `~${formatClientMinutes(progress.forecastLeftMin)}` }]
              : []),
          ].map((fact) => statTile({ colors, ...fact }))}
        </View>
      </View>
      {/* The bar and its hover targets share one box, so the tooltip is placed against the bar. */}
      <View ref={wrap} onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)} style={{ position: "relative" }}>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: progress.percent }}
          style={{ flexDirection: "row", gap: 2, height: 8, borderRadius: 4, overflow: "hidden" }}
        >
          {progress.segments.map((segment) => (
            <Segment
              key={segment.id}
              colors={colors}
              segment={segment}
              quiet={quiet.has(segment.id)}
              running={liveness === "running"}
              label={segmentSpokenLabel(segment, byId.get(segment.id), now)}
            />
          ))}
        </View>
        {/* The hover targets (#237): a transparent row, 4px taller than the bar at each edge, one
            per segment and as wide as it. They sit outside the bar, which clips its corners, so a
            1-point segment is still easy to hit. They are not tab stops (tabIndex -1: react-native-web reads tabIndex, not focusable). */}
        <View aria-hidden style={{ position: "absolute", top: -4, bottom: -4, left: 0, right: 0, flexDirection: "row", gap: 2 }}>
          {progress.segments.map((segment) => (
            <Pressable
              key={segment.id}
              tabIndex={-1}
              onHoverIn={() => show(segment.id)}
              onHoverOut={() => hide(segment.id)}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                setSpans((current) => (current[segment.id]?.x === x && current[segment.id]?.width === width ? current : { ...current, [segment.id]: { x, width } }));
              }}
              style={{ flex: segment.points }}
            />
          ))}
        </View>
        {tip && span ? <BarTooltip colors={colors} text={tip} width={tipWidth} left={barTooltipLeft(span.x + span.width / 2, barWidth, tipWidth)} below={below} /> : null}
      </View>
    </View>
  );
}

const TILE_GAP = 20;

// One stat tile: a 22px tinted square with its icon, then the small uppercase label over the
// bold value. A plain function, not a component, so a test can read its text in the tree.
// The label keeps its trailing space, so the tile's text reads "Worked 1h" as the line did.
function statTile({ colors, id, icon, hue, label, value, spoken }: { colors: Colors; id: string; icon: string; hue: string; label: string; value: string; spoken?: string }) {
  return (
    <View
      key={id}
      testID={`stat-tile-${id}`}
      {...(spoken ? { role: "group" as const, accessibilityLabel: spoken } : {})}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}
    >
      <TintedIcon colors={colors} icon={icon} hue={hue} />
      <View>
        <Text numberOfLines={1} style={{ fontSize: FACT_LABEL_SIZE, lineHeight: 12, letterSpacing: 0.4, textTransform: "uppercase", color: colors.foregroundMuted }}>{`${label} `}</Text>
        <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 16, fontWeight: "600", color: colors.foreground, fontVariant: ["tabular-nums"] }}>
          {value}
        </Text>
      </View>
    </View>
  );
}

function Segment({ colors, segment, quiet, running, label }: { colors: Colors; segment: ProgressSegment; quiet: boolean; running: boolean; label: string }) {
  const reduced = useReducedMotion();
  const state = segmentState(segment, quiet);
  const paint = segmentPaint(state, colors, { reduced, running });
  // The state is in the test id, so a check can read each segment's state by its ticket.
  return (
    <View
      testID={`progress-segment-${segment.id}-${state}`}
      // The segment's name for a screen reader: its task, points, stage and start (#237).
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[
        { flex: segment.points, backgroundColor: paint.backgroundColor, borderRadius: 2, overflow: "hidden", position: "relative" },
        paint.backgroundImage ? (({ backgroundImage: paint.backgroundImage }) as unknown as ViewStyle) : null,
      ]}
    >
      {paint.sweep ? <Sweep colors={colors} /> : null}
    </View>
  );
}

// The light along a working segment: a band 55% of the segment wide, moving across
// once every 1.8s, ease in and out. A CSS animation (the keyframes are injected once),
// so it runs on its own clock; reduced motion renders no band at all.
const SWEEP_KEYFRAMES = "fishbone-progress-sweep";

function ensureSweepKeyframes() {
  if (typeof document === "undefined" || document.getElementById(SWEEP_KEYFRAMES)) return;
  const style = document.createElement("style");
  style.id = SWEEP_KEYFRAMES;
  style.textContent = `@keyframes ${SWEEP_KEYFRAMES} { from { left: -55%; } to { left: 100%; } }`;
  document.head.append(style);
}

function Sweep({ colors }: { colors: Colors }) {
  ensureSweepKeyframes();
  const light = `color-mix(in srgb, ${colors.accentForeground} 75%, ${colors.accent})`;
  const style = {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: "-55%",
    width: "55%",
    backgroundImage: `linear-gradient(90deg, transparent, ${light}, transparent)`,
    animationName: SWEEP_KEYFRAMES,
    animationDuration: "1.8s",
    animationTimingFunction: "ease-in-out",
    animationIterationCount: "infinite",
  } as unknown as ViewStyle;
  return <View testID="progress-sweep" accessible={false} style={style} />;
}
