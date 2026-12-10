import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { useAttachmentOpener } from "./attachments";
import { ticketSourceAttachment } from "../shared/attachments";
import { agentNameOf, ownerHasMark, ownerWords, useOwnerPresence } from "./agent-mark";
import { elsewhere, sourceName, sourceOpens, useOwnerPlace } from "./ticket-origin";
import { IconSwap } from "./motion";
import { TintedIcon } from "./state-marks";
import { FACT_LABEL_SIZE } from "./type-sizes";
import { ticketLines, ticketMarkKey, ticketSpokenParts, TicketStatusIcon } from "./ticket-lines";
import { ticketStateColor } from "./ticket-colors";
import { filterCounts, ticketRows, type TicketViewState } from "./ticket-filter";
import { FilterEmpty, TicketFilters } from "./ticket-filters";
import { PressableRow } from "./row";
import { TabPanel } from "./tabs";
import { useNarrow, useTight } from "./narrow";
import { workedMinutes, type Dashboard, type Liveness, type ReportingGap, type Ticket } from "../shared/dashboard";
import { formatClientSpent, messages as m } from "./i18n";
import { ITEM_LABEL, taskLabel, taskTitle } from "../shared/task.ts";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Finished tickets fold into one row at the top of All, so the work still ahead
// is near the top without scrolling (see finishedToFold). The fold row opens Done,
// which lists them in full, and the search and status tabs narrow both views.
export function TicketList({
  colors,
  dashboard,
  liveness,
  now,
  workspaceId,
  workspaceDirectory,
  navigation,
  view,
}: {
  colors: Colors;
  dashboard: Dashboard;
  liveness: Liveness;
  now: number;
  workspaceId: string;
  workspaceDirectory: string;
  navigation: PluginWorkspacePanelProps["navigation"];
  view: TicketViewState;
}) {
  const label = ITEM_LABEL;
  // A ticket's source opens from its row through the panel's attachment opener (#74).
  const opener = useAttachmentOpener({ workspaceId, workspaceDirectory, navigation });
  const openSource = (ticket: Ticket) => {
    const attachment = ticketSourceAttachment(ticket);
    if (attachment) void opener.open(attachment);
  };
  // The tabs name the list they switch, and the list names the chosen tab back (W3C APG).
  const idBase = `ticket-filters-${workspaceId}`;
  const { shown: matched, folded, rest } = ticketRows(dashboard.tickets, view.query, view.filter);
  // Working tickets with no Progress update for QUIET_AFTER_MIN (30m, #230): uncertainty about
  // the reporting, kept apart from the stuck list and shown on their own row (#48).
  const reporting = new Map(dashboard.reporting.map((gap) => [gap.ticketId, gap]));
  const row = (ticket: Ticket) => (
    <TicketRow
      key={ticket.id}
      colors={colors}
      ticket={ticket}
      liveness={liveness}
      now={now}
      onOpen={() => view.setOpen(ticket.id)}
      onOpenSource={() => openSource(ticket)}
      ownRoot={workspaceDirectory}
      deliverables={dashboard.deliverables.filter((deliverable) => deliverable.ticketId === ticket.id).length}
      reporting={reporting.get(ticket.id)}
    />
  );
  return (
    <>
      <TicketFilters colors={colors} label={label} counts={filterCounts(dashboard.tickets, view.query)} view={view} idBase={idBase} />
      <TabPanel idBase={idBase} selected={view.filter}>
        {matched.length === 0 ? (
          <FilterEmpty colors={colors} label={label} query={view.query} filter={view.filter} onClear={view.clear} />
        ) : (
          <>
            {folded.length ? <FinishedRow colors={colors} tickets={folded} onPress={() => view.setFilter("done")} /> : null}
            {rest.map(row)}
          </>
        )}
      </TabPanel>
    </>
  );
}

// Sits on the ticket rows' columns: status icon, label, the Took figure, then the
// chevron, which points the way the list will move, like "Show 10 older".
// Exported for tests.
export function FinishedRow({ colors, tickets, onPress }: { colors: Colors; tickets: Ticket[]; onPress(): void }) {
  const done = tickets.filter((ticket) => ticket.status === "done").length;
  const skipped = tickets.length - done;
  // How long the finished tickets took, in the whole minutes their rows show. A done ticket's
  // working periods are closed, so the clock they are read at does not matter.
  const tookMin = workedMinutes(tickets.filter((ticket) => ticket.status === "done"), Date.now());
  // The row's name says what its icon and total show: how many are done, and how long they took (#208).
  const label = [done ? m.doneCount(done) : "", skipped ? m.skippedCount(skipped) : ""].filter(Boolean).join(m.listSeparator);
  const named = done ? [label, m.tookFor(formatClientSpent(tookMin))].join(m.listSeparator) : label;
  // A shortcut to Done: the row always points the way the list will move.
  const chevron = "ChevronRight";
  const narrow = useNarrow();
  // At the narrowest width the gaps tighten (guide §4), so "3 done" keeps its words beside Took.
  const tight = useTight();
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={m.toggleFinished(false, named)}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: tight ? 6 : 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      {/* A check in a success circle (#245), centred on the 18px line; skipped alone keeps its plain mark. */}
      <View style={{ width: 16, alignItems: "center" }}>
        {done ? (
          <View style={{ paddingTop: 1 }}>
            <TintedIcon testID="fold-check" colors={colors} icon="Check" hue={ticketStateColor(colors, "finished")} size={16} iconSize={10} round />
          </View>
        ) : (
          <View style={{ paddingTop: 2 }}>
            <Icon name="CircleSlash" size={14} color={colors.foregroundMuted} />
          </View>
        )}
      </View>
      {/* On a narrow panel the count may truncate; the Took figure keeps its width (#218). */}
      <Text
        numberOfLines={narrow ? 1 : undefined}
        style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] }}
      >
        {label}
      </Text>
      {tight ? null : <View style={{ width: 12 }} />}
      <Text
        style={{
          flexShrink: 0,
          textAlign: "right",
          color: colors.foregroundMuted,
          fontSize: 12,
          lineHeight: 18,
          fontVariant: ["tabular-nums"],
        }}
      >
        {done ? (
          <>
            <Text style={{ fontSize: FACT_LABEL_SIZE, letterSpacing: 0.4, textTransform: "uppercase" }}>{`${m.factTook} `}</Text>
            <Text style={{ fontWeight: "600", color: colors.foreground }}>{formatClientSpent(tookMin)}</Text>
          </>
        ) : null}
      </Text>
      {/* The chevron stays on every width, so the fold row keeps its way-out on a narrow panel too. */}
      <View style={{ paddingTop: 2 }}>
        <IconSwap swapKey={chevron} size={14}>
          <Icon name={chevron} size={14} color={colors.foregroundMuted} />
        </IconSwap>
      </View>
    </PressableRow>
  );
}

// Press for the ticket's story. Hover and press only tint the row: it's a list, pressed often.
// Exported for the focused rendering tests: the row is where agent activity and
// Progress reporting are kept apart (#48).
//
// The row (owner request): the name; line 2 the state, the owner's chat (a press
// opens its workspace), a permission wait and the issue (a press opens the source);
// line 3 the time. The estimate, worktree and note are no longer drawn here; the
// dialog keeps them and the spoken label keeps every fact.
// Exported for tests.
export function TicketRow({
  colors,
  ticket,
  liveness,
  now,
  onOpen,
  onOpenSource,
  ownRoot,
  deliverables,
  reporting,
}: {
  colors: Colors;
  ticket: Ticket;
  liveness: Liveness;
  now: number;
  onOpen(): void;
  // Opens the ticket's source link, not the ticket (#74).
  onOpenSource?(): void;
  // The worktree this dashboard is read from, so a ticket elsewhere says so.
  ownRoot?: string;
  deliverables: number;
  reporting?: ReportingGap;
}) {
  // The ticket's owner (#74): the session that claimed it, else the last one to
  // set it working, never whoever merely noted something on it (#48). A session
  // Orca can't place is unknown, which says nothing about the agent.
  const { presence, snapshot } = useOwnerPresence(ticket.owner);
  const agent = snapshot ? agentNameOf(m, snapshot.agent) : m.agentNames.other;
  const working = ticket.status === "working";
  // "Working" only when this ticket's own agent is; an unrelated agent's work
  // must not make it look like its owner is progressing (#48).
  const statusLabel = ticket.waitingFor
    ? m.waiting
    : working && presence
      ? (ownerWords(m, presence, agent, taskTitle(ticket)) ?? m.status[ticket.status])
      : m.status[ticket.status];
  // Where the ticket is worked. The owner's chat opens there, as the dialog's
  // Open workspace does (#89, #96 F2).
  const place = useOwnerPlace(ticket);
  const worktree = elsewhere(place, ownRoot ?? "");
  const chat = snapshot?.title || null;
  const named = Boolean(worktree || ticket.source);
  const rowLabel = [
    m.details(ticket.id),
    statusLabel,
    ...ticketSpokenParts({ m, ticket, now, reporting }),
    ...(chat ? [m.chatNamed(chat)] : []),
    ...(worktree ? [m.workingIn(worktree.name)] : []),
    ...(ticket.source ? [sourceOpens(ticket.source, ownRoot ?? "") ? m.openSource(sourceName(ticket.source)) : sourceName(ticket.source)] : []),
    ...(ticket.waitingFor ? [m.waitsFor(taskLabel(ticket.waitingFor.id))] : []),
    ...(!named && ticket.note ? [ticket.note] : []),
  ]
    .filter(Boolean)
    .join(", ");
  // Lines 2 and 3: the same builders the task's dialog header draws (#181, #183).
  const tight = useTight();
  const lines = ticketLines({ colors, ticket, now, reporting, ownRoot, presence, snapshot, place, onOpenSource, omitChat: tight });
  // Narrow: tighter gaps and no chevron (the whole row still presses), so the title keeps its width.
  const narrow = useNarrow();
  return (
    <PressableRow
      colors={colors}
      onSurface1={working}
      transparentAtRest={!working}
      accessibilityRole="button"
      accessibilityLabel={rowLabel}
      onPress={onOpen}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: narrow ? 6 : 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      {/* The only state mark on the row: the owner's own mark, with its working
          badge while it works (#103, owner request), a clock while it waits for
          permission, or a dot. The column stretches down the whole row and
          centers its mark in both directions, so it sits at the row's middle
          whether the row is one, two or three lines tall (owner extra, #103);
          the text columns keep their top alignment. */}
      <View
        accessible
        accessibilityLabel={statusLabel}
        style={{ width: 16, alignSelf: "stretch", justifyContent: "center", alignItems: "center", marginRight: narrow ? 2 : 0 }}
      >
        <IconSwap swapKey={ticketMarkKey(ticket, presence, liveness)} size={14}>
          <TicketStatusIcon
            colors={colors}
            status={ticket.status}
            liveness={liveness}
            waiting={Boolean(ticket.waitingFor)}
            presence={presence}
            agentKind={ownerHasMark(presence) ? snapshot?.agent : null}
          />
        </IconSwap>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: ticket.status === "skipped" ? colors.foregroundMuted : colors.foreground,
            fontSize: 13,
            lineHeight: 18,
            textDecorationLine: ticket.status === "skipped" ? "line-through" : "none",
          }}
        >
          {taskTitle(ticket)}
        </Text>
        {lines.line2}
        {lines.line3}
      </View>
      {/* A fixed slot so the Package icon lines up down the list, whether or not a row has deliverables; they're listed in its dialog. */}
      <View accessibilityLabel={deliverables ? m.hasDeliverables(deliverables) : undefined} style={{ width: 12, height: 18, justifyContent: "center" }}>
        {deliverables ? <Icon name="Package" size={12} color={colors.foregroundMuted} /> : null}
      </View>
      {narrow ? null : (
        <View style={{ paddingTop: 2 }}>
          <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} />
        </View>
      )}
    </PressableRow>
  );
}
