import { type PluginWorkspacePanelProps, useSettings } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View } from "react-native";
import type { AgentPresence } from "../adapter/client-core";
import { minutesSince } from "../shared/format";
import { type Liveness, type ReportingGap, ticketTime, type Ticket } from "../shared/dashboard";
import type { TicketStatus } from "../shared/events";
import { taskLabel } from "../shared/task.ts";
import { DEFAULT_WORKING_INDICATOR, workingIndicatorSettings } from "../shared/settings";
import { formatClientMinutes, formatClientPoints, formatClientSpent, formatClientTimeOfDay, messages as m } from "./i18n";
import { FACT_LABEL_SIZE } from "./type-sizes";
import type { ProgressMessages } from "./messages";
import { ClockBadge, ownerHasMark, ownerIndicator, ownerMark, useOwnerPresence, WorkingIndicator } from "./agent-mark";
import { type Place, githubSource, pluginWorkspaceId, RowLink, showWorkspace, sourceName, sourceOpens } from "./ticket-origin";
import { labelColor, ticketStateColor } from "./ticket-colors";
import { stageStyle } from "./state-marks";
import { stateInk, stateTint } from "./surfaces";
import { agentActivityLabel, StillDot, WorkingIcon } from "./spinner";
import { unbroken } from "./when";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Snapshot = ReturnType<typeof useOwnerPresence>["snapshot"];

// The two lines a task carries under its title, shared by its row and its dialog
// header (#181, #183): line 2 is the state, the owner's chat, a permission wait and
// the source; line 3 is the time. The dialog draws line 2 larger (`large`).
const lineStyle = { fontSize: 12, lineHeight: 17 } as const;
const largeLineStyle = { fontSize: 13, lineHeight: 18 } as const;
export const rowLineStyle = { flexDirection: "row", alignItems: "center", minWidth: 0, overflow: "hidden" } as const;

// The parts of a line, joined by the muted separator. Each part keeps its own
// key; the separators take the first part's place in order.
function withSeparators(parts: React.ReactNode[], colors: Colors, style: object): React.ReactNode[] {
  // The dot carries its own margins: a one-line text drops the spaces at its edges, so
  // " · " drew as a bare dot touching its neighbours (owner report).
  return parts.flatMap((part, index) =>
    index
      // The dot is decoration: a screen reader would read it as "dot" between the parts (#208).
      ? [<Text key={`sep-${index}`} aria-hidden numberOfLines={1} style={{ ...style, flexShrink: 0, marginHorizontal: 5, color: colors.foregroundMuted }}>{m.metaSeparator}</Text>, part]
      : [part],
  );
}

// A state as a pill: bold, fully rounded, its colour as a soft wash with the ink of the
// same hue pulled toward the foreground (#245, stateInk), so its words keep 4.5:1 in any
// theme. A stage pill leads with its stage's icon (stageStyle). The pill never shrinks;
// a long reason beside it gives way instead.
function pill(text: string, hue: string, colors: Colors, style: object, { shrinks = false, icon, testID }: { shrinks?: boolean; icon?: string; testID: string }) {
  const ink = stateInk(hue, colors);
  return (
    <View
      testID={testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        // Only a stage pill gives way (to its own ellipsis); "Blocked" never does.
        flexShrink: shrinks ? 1 : 0,
        minWidth: 0,
        paddingLeft: icon ? 6 : 7,
        paddingRight: 7,
        paddingVertical: 1,
        borderRadius: 999,
        overflow: "hidden",
        // react-native-web drops a backgroundColor holding color-mix(), so the tint is
        // a one-colour gradient layer, as the progress bar's fill is (#189 review).
        ...(stateTint(hue) as object),
      }}
    >
      {/* The icon keeps its 11px: only the word gives way to its ellipsis. */}
      {/* Any other stage's "dot" is a 5px disc in the ink: Lucide's Dot draws a speck at this size. */}
      {icon === "Dot" ? (
        <View testID="stage-dot" aria-hidden style={{ flexShrink: 0, width: 5, height: 5, borderRadius: 2.5, marginHorizontal: 1, backgroundColor: ink }} />
      ) : icon ? (
        <View style={{ flexShrink: 0 }}>
          <Icon name={icon} size={11} color={ink} strokeWidth={2.5} />
        </View>
      ) : null}
      <Text
        numberOfLines={1}
        style={{ ...style, flexShrink: shrinks ? 1 : 0, minWidth: 0, fontSize: 11, lineHeight: 16, fontWeight: "700", letterSpacing: 0.2, color: ink }}
      >
        {text}
      </Text>
    </View>
  );
}

export function ticketLines({
  colors,
  ticket,
  now,
  reporting,
  ownRoot = "",
  presence,
  snapshot,
  place,
  large = false,
  omitSource = false,
  onOpenSource,
  onOpenChat,
  omitChat = false,
}: {
  colors: Colors;
  ticket: Ticket;
  now: number;
  reporting?: ReportingGap;
  // The worktree this dashboard is read from, so a source elsewhere says so.
  ownRoot?: string;
  presence: AgentPresence | null;
  snapshot: Snapshot;
  // Where the ticket is worked (its owner's workspace, else its claim's).
  place: Place | null;
  // The dialog's header: line 2 is larger, and its links read in the foreground colour.
  large?: boolean;
  // The dialog leaves the source out of its header: its Issue button carries it.
  omitSource?: boolean;
  onOpenSource?(): void;
  // Presses the owner's chat. Without it the chat opens its workspace, as in a row.
  onOpenChat?(): void;
  // A row on the narrowest panel leaves the chat out of line 2 (client/narrow.tsx, TIGHT_MAX).
  omitChat?: boolean;
}): { line2: React.ReactNode; line3: React.ReactNode } {
  const working = ticket.status === "working";
  const chat = omitChat ? null : snapshot?.title || null;
  const chatWorkspace = place?.id ?? pluginWorkspaceId(ticket.owner?.workspaceId);
  const github = githubSource(ticket.source);
  const style = large ? largeLineStyle : lineStyle;
  // Line 2: the state, the owner's chat, a permission wait and the issue, joined.
  // Only the chat may shrink, so the issue stays in view on a narrow panel.
  // The state: a working stage and a blocked task are pills (owner's design: the
  // accent or the danger colour at a low tint). A wait and a skip stay plain text.
  const line2: React.ReactNode[] = [];
  // The state gives way too (a long blocked reason), after the chat title, so the issue
  // number at the end of the line always fits (#181 review).
  // The state's words keep their size and the chat title gives way; a long reason is
  // capped at 65% of the line when an issue or chat follows it (half before #255), so the issue still fits (#184 review).
  // Alone on the line (no chat, permission wait or source after it), the state may use the whole
  // line: the cap only keeps those in view.
  const alone = !chat && presence !== "unavailable" && presence !== "permission" && !(ticket.source && !omitSource);
  const shrink = { flexShrink: 0, maxWidth: alone ? ("100%" as const) : ("50%" as const), minWidth: 0 };
  if (ticket.waitingFor) {
    line2.push(<Text key="state" numberOfLines={1} style={{ ...style, ...shrink, color: large ? colors.foreground : colors.foregroundMuted }}>{m.waitsFor(taskLabel(ticket.waitingFor.id))}</Text>);
  } else if (ticket.status === "blocked") {
    const blocked = ticketStateColor(colors, "blocked");
    // A reason gets a little more than half the line when an issue or chat follows it, so
    // at 320px it reads past a few words (the pill keeps its width; the issue stays in view).
    // It may also give way below its cap (the reason ellipsizes, the pill keeps its width), so at
    // 220px the issue number is never clipped (Fishbone guide §4).
    const reasonShrink = { ...shrink, flexShrink: 1, maxWidth: alone ? ("100%" as const) : ("65%" as const) };
    line2.push(
      <View key="state" style={{ ...reasonShrink, flexDirection: "row", alignItems: "center", overflow: "hidden" }}>
        {pill(m.status.blocked, blocked, colors, style, { testID: "state-pill-blocked" })}
        {ticket.note ? (
          <Text numberOfLines={1} style={{ ...style, flexShrink: 1, minWidth: 0, marginLeft: 6, color: stateInk(blocked, colors) }}>
            {ticket.note}
          </Text>
        ) : null}
      </View>,
    );
  } else if (ticket.status === "skipped") {
    const color = large ? colors.foreground : colors.foregroundMuted;
    line2.push(<Text key="state" numberOfLines={1} style={{ ...style, ...shrink, color }}>{ticket.note ? m.skippedReason(ticket.note) : m.status.skipped}</Text>);
  } else if (working) {
    // A long stage name stays a pill: capped at 60% of the line, its text ending in "…".
    // A claimed task that has no stage yet is still Working, so every row says its state.
    // Each stage has its icon and colour (#245): Build, Verify, Review and Fixes; any other is a dot on the accent.
    const stage = stageStyle(ticket.stage, colors);
    line2.push(
      <View key="state" style={{ flexShrink: 0, maxWidth: "60%", marginRight: 2 }}>
        {pill(ticket.stage || m.status.working, stage.hue, colors, style, { shrinks: true, icon: stage.icon, testID: `stage-pill-${stage.kind}` })}
      </View>,
    );
  } else if (ticket.status === "not_started") {
    // Added to the run and not started, and not waiting on anything.
    line2.push(<Text key="state" numberOfLines={1} style={{ ...style, ...shrink, color: large ? colors.foreground : colors.foregroundMuted }}>{m.added}</Text>);
  }
  const open = onOpenChat ?? (chatWorkspace ? () => void showWorkspace(chatWorkspace) : undefined);
  if (presence === "unavailable") {
    line2.push(
      <Text key="chat" numberOfLines={1} style={{ ...style, flexShrink: 1, minWidth: 0, fontStyle: "italic", color: colors.foregroundMuted }}>
        {m.rowAgentUnavailable}
      </Text>,
    );
  } else if (chat) {
    line2.push(
      open ? (
        <RowLink
          key="chat"
          colors={colors}
          text={chat}
          icon="ArrowUpRight"
          iconSide="after"
          shrink
          strong={large}
          accessibilityLabel={onOpenChat ? m.openChat : m.openWorkspace}
          onPress={open}
        />
      ) : (
        <Text key="chat" numberOfLines={1} style={{ ...style, flexShrink: 3, minWidth: 0, color: colors.foregroundMuted }}>
          {chat}
        </Text>
      ),
    );
  }
  // #279: with no chat title (no live agent this poll), the worktree the ticket is
  // worked in is the link: the same workspace the chat opens, found from the claim.
  if (!chat && place && chatWorkspace && open && !omitChat) {
    line2.push(
      <RowLink
        key="workspace"
        colors={colors}
        text={place.name}
        icon="ArrowUpRight"
        iconSide="after"
        shrink
        strong={large}
        accessibilityLabel={m.openWorkspace}
        onPress={open}
      />,
    );
  }
  if (presence === "permission") {
    line2.push(
      <Text key="permission" numberOfLines={1} style={{ ...style, flexShrink: 1, minWidth: 0, color: stateInk(colors.statusWarning, colors) }}>
        {m.rowWaitingForPermission}
      </Text>,
    );
  }
  if (ticket.source && !omitSource && !sourceOpens(ticket.source, ownRoot)) {
    // A file outside the workspace: named, but not a press, since nothing would open.
    line2.push(
      <Text key="source" numberOfLines={1} style={{ ...style, flexShrink: 2, minWidth: 0, color: colors.foregroundMuted }}>
        {sourceName(ticket.source)}
      </Text>,
    );
  } else if (ticket.source && !omitSource) {
    line2.push(
      <RowLink
        key="source"
        colors={colors}
        text={sourceName(ticket.source)}
        icon="CircleDot"
        iconSide="before"
        strong={large}
        // The row opens the ticket; this press opens the source and must not also reach the row.
        accessibilityLabel={github ? (github.kind === "pull" ? m.openPullOnGitHub(github.number) : m.openIssueOnGitHub(github.number)) : m.openSource(sourceName(ticket.source))}
        onPress={() => onOpenSource?.()}
      />,
    );
  }
  // Line 3: the time, which only a working, blocked or done task has. Each fact is a
  // small muted label and a semibold value, with the pairs 12px apart and no separator.
  const facts = ticketFacts({ m, ticket, now, reporting });
  return {
    // The state (a pill or plain words), then a dot, then the chat and the issue (owner request).
    line2: line2.length ? (
      <View style={rowLineStyle}>
        {withSeparators(line2, colors, style)}
      </View>
    ) : null,
    line3: facts.length ? (
      // The pairs wrap whole onto a second line on a narrow panel instead of being cut mid-word
      // (Fishbone guide §4: times never wrap or clip).
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", minWidth: 0, columnGap: 12 }}>
        {facts.map((fact, index) => (
          <Text key={`fact-${index}`} numberOfLines={1} style={{ ...lineStyle, flexShrink: 0 }}>
            <Text style={{ fontSize: FACT_LABEL_SIZE, letterSpacing: 0.4, textTransform: "uppercase", color: fact.warn ? labelColor(colors, "waiting") : colors.foregroundMuted }}>
              {`${fact.label} `}
            </Text>
            <Text style={{ fontWeight: "600", color: fact.warn ? labelColor(colors, "waiting") : colors.foreground }}>{fact.value}</Text>
          </Text>
        ))}
      </View>
    ) : null,
  };
}

// The task's spoken facts (its row label): the same times as its third line, with
// exact clock times, and the size in points (#85, #74, #231). Only a working or done task says the
// times; every other task says its size alone.
// The spoken pair both row builders share: how long since an instant, and
// its clock time, at the row's own now (#310: was duplicated per component).
const durationText = (iso: string, now: number) => unbroken(formatClientMinutes(minutesSince(iso, now)));
const clockText = (iso: string, now: number) => formatClientTimeOfDay(iso, now);

export function ticketSpokenParts({
  m,
  ticket,
  now,
  reporting,
}: {
  m: ProgressMessages;
  ticket: Ticket;
  now: number;
  reporting?: ReportingGap;
}): string[] {
  const duration = (iso: string) => durationText(iso, now);
  const clock = (iso: string) => clockText(iso, now);
  const spoken: string[] = [];
  const working = ticket.status === "working";
  if (!working && ticket.status !== "done") return [m.sizePoints(formatClientPoints(ticket.points))];
  const time = ticketTime(ticket, now);
  if (working && ticket.stage && ticket.stageSince) spoken.push(m.stageClock(ticket.stage, clock(ticket.stageSince), duration(ticket.stageSince)));
  // Active time beside the size in points (#230, #231), never wall-clock hours; a done task says took.
  const active = formatClientSpent(time.activeMin);
  spoken.push(ticket.status === "done" ? m.tookPoints(active, formatClientPoints(ticket.points)) : m.workedPoints(active, formatClientPoints(ticket.points)));
  if (working && ticket.workingSince) spoken.push(m.workingClock(clock(ticket.workingSince), duration(ticket.workingSince)));
  if (!working) return spoken;
  if (reporting) spoken.push(m.updateClock(clock(reporting.since), duration(reporting.since)));
  else if (ticket.lastUpdateAt) spoken.push(m.updateClock(clock(ticket.lastUpdateAt), duration(ticket.lastUpdateAt)));
  return spoken;
}

// Line 3 of a row: a working or blocked task's time since it started and when
// Progress last heard from it, in the warning colour once that has gone quiet
// (#48); a done task's active time and when it was marked done (#85). A waiting or
// skipped task has none.
export function ticketFacts({
  m,
  ticket,
  now,
  reporting,
}: {
  m: ProgressMessages;
  ticket: Ticket;
  now: number;
  reporting?: ReportingGap;
}): { label: string; value: string; warn: boolean }[] {
  const duration = (iso: string) => durationText(iso, now);
  if (ticket.status === "done") {
    const time = ticketTime(ticket, now);
    const took = formatClientSpent(time.activeMin);
    return [
      { label: m.factTook, value: took, warn: false },
      { label: m.factDone, value: formatClientTimeOfDay(ticket.statusSince, now), warn: false },
    ];
  }
  if (ticket.status !== "working" && ticket.status !== "blocked") return [];
  const facts: { label: string; value: string; warn: boolean }[] = [];
  if (ticket.workingSince) facts.push({ label: m.factRunning, value: duration(ticket.workingSince), warn: false });
  if (reporting) facts.push({ label: m.factQuiet, value: duration(reporting.since), warn: true });
  else if (ticket.lastUpdateAt) facts.push({ label: m.factUpdated, value: m.factAgo(duration(ticket.lastUpdateAt)), warn: false });
  return facts;
}

// What the owner is doing, on the mark's slot (#74). The owner's mark is the slot's
// mark (owner request); a working owner gets the chosen badge at its corner (#103),
// read live from Orca's own setting, and a waiting one its clock. Idle is the plain
// mark. The words are on the row's status column, so the badge is never the only signal.
function OwnerState({
  presence,
  colors,
  label,
  agentKind,
  size,
}: {
  presence: AgentPresence;
  colors: Colors;
  label: string;
  // The owner's brand: the mark on the left.
  agentKind?: string | null;
  size: number;
}) {
  const settings = useSettings(workingIndicatorSettings);
  const style = settings.status === "ready" ? settings.values.workingIndicator : DEFAULT_WORKING_INDICATOR;
  // The corner badge keeps the row's 13px at its 14px mark, and never outgrows a larger one's mark.
  const badge = Math.min(13, size - 1);
  switch (ownerIndicator(presence)) {
    case "dots":
      return ownerMark({ colors, agentKind, size, badge: <WorkingIndicator style={style} colors={colors} surface="surface1" size={badge} /> });
    case "clock":
      return ownerMark({ colors, agentKind, size, badge: <ClockBadge colors={colors} surface="surface1" size={badge} /> });
    case "ring":
      return ownerMark({ colors, agentKind, size });
    default:
      // A session Orca can't place: a still dot, with no claim that it works.
      return <StillDot color={colors.foregroundMuted} label={label} size={size} />;
  }
}

// The key the status mark swaps under: a change of state animates the mark, and the row and the dialog header share it.
export function ticketMarkKey(ticket: Ticket, presence: AgentPresence | null, liveness: Liveness): string {
  if (ticket.waitingFor || ticket.status === "not_started") return "waiting";
  return ticket.status === "working" ? `working-${presence ?? liveness}` : ticket.status;
}

// The task's status mark: the owner's own mark while it works, a clock while its
// owner waits for permission, or a dot. The same mark in the row and the dialog's
// header (which draws it larger).
export function TicketStatusIcon({
  colors,
  status,
  liveness,
  waiting,
  presence,
  agentKind,
  size = 14,
}: {
  colors: Colors;
  status: TicketStatus;
  liveness: Liveness;
  waiting: boolean;
  // What the ticket's owner is doing, when it has one (#74).
  presence: AgentPresence | null;
  // The owner's brand, for its mark.
  agentKind?: string | null;
  size?: number;
}) {
  if (waiting) return <StillDot color={colors.foregroundMuted} label={m.waiting} size={size} />;
  switch (status) {
    case "done":
      return <Icon name="Check" size={size} color={ticketStateColor(colors, "finished")} />;
    case "working": {
      // A live owner: only what it is doing here. Its own mark belongs on the
      // row's third line, beside where it works (#74, extra 3).
      if (presence && ownerHasMark(presence))
        return <OwnerState presence={presence} colors={colors} label={m.status[status]} agentKind={agentKind} size={size} />;
      // A session Orca has lost: the same plain dot (owner request), and its words say
      // the agent is unavailable.
      if (presence === "unavailable") {
        return <StillDot color={colors.foregroundMuted} label={agentActivityLabel(m, presence)} size={size} />;
      }
      // A session Orca cannot place says nothing about the agent, so it gets a
      // plain still dot: never an animation, and never "working" inferred
      // (extras 2 and 3; #74 fix round 1, I1).
      if (presence === "unknown") {
        return <StillDot color={colors.foregroundMuted} label={m.status[status]} size={size} />;
      }
      // No owner recorded at all: the run's own activity is all there is.
      return <WorkingIcon liveness={liveness} colors={colors} surface="surface1" size={size} />;
    }
    case "blocked":
      return <Icon name="Ban" size={size} color={ticketStateColor(colors, "blocked")} />;
    case "skipped":
      return <Icon name="CircleSlash" size={size} color={colors.foregroundMuted} />;
    default:
      // Every step still ahead gets the same dot; "Waits for" says which ones are held up.
      return <StillDot color={colors.foregroundMuted} label={m.waiting} size={size} />;
  }
}
