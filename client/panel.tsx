import { type PluginWorkspacePanelProps, useAgentQueries, useRpc, useWorkspace } from "@getpaseo/plugin/client";
import { Announcer, copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useAttachmentOpener } from "./attachments";
import { ticketSourceAttachment } from "../shared/attachments";
import { SetupChecklist, useToolsState } from "./launcher";
import { WhatsNewBanner } from "./whats-new";
import { HistoryDialog, useHistorySave } from "./history";
import { copyRecap } from "./recap";
import { Dropdown, type DropdownItem } from "./dropdown";
import { RunBrowser } from "./run-browser";
import { QuestionsSection } from "./questions";
import { WorkingIcon } from "./spinner";
import { agentNameOf, ownerHasMark, ownerPresence, ownerRunState, ownerWords, useOwnerPresence } from "./agent-mark";
import { elsewhere, sourceName, sourceOpens, useOwnerPlace } from "./ticket-origin";
import { IconSwap, PressScale, Presence, StaggerRoot } from "./motion";
import { ProgressBar } from "./progress-bar-view";
import { SectionTitle } from "./section-title";
import { NeedsYouSection } from "./needs-you";
import { Logo } from "./logo";
import { BrandHeader, ErrorCallout, LoadingSkeleton } from "./brand-header";
import { DatedLine, RunIdentity, RunStarted } from "./run-identity";
import { headerSurface, raised, stateInk, stateRing, stateTint } from "./surfaces";
import { TintedIcon } from "./state-marks";
import { unbroken, When } from "./when";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import {
  livenessOf,
  statusLineState,
  workedMinutes,
  type Dashboard,
  type FileIssue,
  type HeadlinePart,
  type Liveness,
  type ReportingGap,
  type StuckItem,
  type Ticket,
} from "../shared/dashboard";
import { ownerKey, type AgentOwnerLookup } from "../adapter/client-core";
import { minutesSince } from "../shared/format";
import { clientHeadline, formatClientMinutes, messages as m } from "./i18n";
import { markPanelOpened } from "../shared/rpc";
import { FACT_LABEL_SIZE } from "./type-sizes";
import { useDashboard } from "./dashboard-query";
import { TicketDialogs } from "./ticket-dialog";
import { ticketLines, ticketMarkKey, ticketSpokenParts, TicketStatusIcon } from "./ticket-lines";
import { labelColor, ticketStateColor } from "./ticket-colors";
import { filterCounts, ticketRows, useTicketView, type TicketViewState } from "./ticket-filter";
import { FilterEmpty, TicketFilters, TicketSearch } from "./ticket-filters";
import { PressableRow } from "./row";
import { TabPanel } from "./tabs";
import { notePanelOpened } from "./panel-opened";
import { NARROW_MAX, NarrowProvider, TIGHT_MAX, TightProvider, useNarrow, useTight } from "./narrow";
import { errorText } from "./errors";
import { ITEM_LABEL, taskLabel, taskTitle } from "../shared/task.ts";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

const mono = () => (Platform.OS === "ios" ? "Menlo" : "monospace");

type PanelProps = PluginWorkspacePanelProps & { openSettings(): void };

export function ProgressPanel(props: PanelProps) {
  return <WorkspaceProgress key={`${props.host.id}:${props.workspaceId}`} {...props} />;
}

function WorkspaceProgress({ theme, workspaceId, host, layout, navigation, openSettings }: PanelProps) {
  const colors = theme.colors;
  const directory = useWorkspace(workspaceId, (workspace) => workspace.directory);
  const query = useDashboard(host.id, workspaceId, directory);
  const result = query.data ?? null;
  useMarkPanelOpened(workspaceId, directory, Boolean(result?.configured && !result.panelOpened));
  const [narrow, setNarrow] = useState(false);
  const [tight, setTight] = useState(false);
  const toast = useToast();
  // The gear menu's dialogs: Browse runs and Save to repo open over the panel.
  const [browsing, setBrowsing] = useState(false);
  const [saving, setSaving] = useState(false);
  // One save for the gear's item and its dialog: the dialog closes when it succeeds, and the
  // item reads as busy while it runs.
  const historySave = useHistorySave({ workspaceId, directory: directory ?? "", onSaved: () => setSaving(false) });
  const gearItems: DropdownItem<GearAction>[] = [
    ...(result?.configured ? [{ value: "copy" as const, label: m.copyRecap, hint: m.gearRecapHint, icon: "Copy" }] : []),
    ...(result?.configured && directory ? [{ value: "runs" as const, label: m.browseRuns, hint: m.gearRunsHint, icon: "History" }] : []),
    ...(result?.inRepo && directory
      ? [{ value: "save" as const, label: historySave.isPending ? m.saving : m.saveToRepo, hint: m.gearSaveHint, icon: "FolderOpen", disabled: historySave.isPending }]
      : []),
    { value: "settings" as const, label: m.settingsItem, icon: "Settings", separatorBefore: true },
  ];
  const onGear = (value: GearAction) => {
    if (value === "copy" && result?.configured) void copyRecap(toast, { dashboard: result.dashboard, workspace: result.root });
    else if (value === "runs") setBrowsing(true);
    else if (value === "save") setSaving(true);
    else if (value === "settings") openSettings();
  };
  const gear = <GearMenu colors={colors} items={gearItems} onSelect={onGear} />;

  return (
    <NarrowProvider value={narrow}>
      <TightProvider value={tight}>
      <ScrollView
        onLayout={(event) => {
          setNarrow(event.nativeEvent.layout.width <= NARROW_MAX);
          setTight(event.nativeEvent.layout.width <= TIGHT_MAX);
        }}
        style={{ flex: 1, backgroundColor: colors.surface0 }}
        contentContainerStyle={{ paddingBottom: 56 }}
      >
        {/* Fishbone (guide §5.1): every state opens with the header; a drawn run brings its own. */}
        {result?.configured ? null : <BrandHeader colors={colors} workspaceId={workspaceId} gear={gear} />}
        {query.isPending ? <LoadingSkeleton colors={colors} /> : null}
        {query.error ? (
          <ErrorCallout
            colors={colors}
            message={m.readProgressError(errorText(query.error, m.unknownError))}
            hint={m.readProgressHint}
            onRetry={() => void query.refetch()}
          />
        ) : null}
        <WhatsNewBanner colors={colors} host={host} />
        {/* #57: one checklist for the command, the skill source and its sync. */}
        <SetupChecklist colors={colors} hostId={host.id} />
        {/* #49: what waits in the other local workspaces, above this one's own
            dashboard so a decision elsewhere is not lost. It draws nothing when
            nothing needs you. */}
        <NeedsYouSection colors={colors} workspaceId={workspaceId} navigation={navigation} />
        {/* Fades in like the dashboard's sections instead of popping in after the spinner. */}
        <Presence show={Boolean(result && !result.configured)}>
          {result && !result.configured ? <EmptyState colors={colors} hostId={host.id} workspaceId={workspaceId} file={result.file} /> : null}
        </Presence>
        {/* Keyed by run: a new run starts with fresh tabs, pages and dialogs. */}
        {result?.configured ? (
          <DashboardView
            key={result.runId ?? "none"}
            colors={colors}
            gear={gear}
            dashboard={result.dashboard}
            runId={result.runId ?? undefined}
            compact={layout.compact}
            workspaceId={workspaceId}
            workspaceDirectory={result.root}
            file={result.file}
            navigation={navigation}
          />
        ) : null}
        {result?.inRepo && directory ? (
          <HistoryDialog colors={colors} workspaceId={workspaceId} directory={directory} savedTo={result.savedTo} lastSave={result.lastSave} open={saving} save={historySave} onClose={() => setSaving(false)} />
        ) : null}
        {result?.configured && directory ? (
          <RunBrowser colors={colors} workspaceId={workspaceId} directory={directory} open={browsing} onClose={() => setBrowsing(false)} currentStartedAt={result.dashboard.run?.startedAt ?? null} />
        ) : null}
      </ScrollView>
      </TightProvider>
    </NarrowProvider>
  );
}

// Once a run exists, opening the panel retires the "Progress" pill for
// this worktree, now and after restarts.
function useMarkPanelOpened(workspaceId: string, directory: string | null, needed: boolean) {
  const mark = useRpc(markPanelOpened);
  const sent = useRef(false);
  useEffect(() => {
    if (!needed || !directory || sent.current) return;
    sent.current = true;
    // Tell the pill only once the file exists, so its next poll agrees.
    mark({ workspaceId, workspaceDirectory: directory })
      .then(() => notePanelOpened(workspaceId))
      .catch(() => {
        sent.current = false;
      });
  }, [needed, directory, workspaceId, mark]);
}

// Owner request: the gear opens one menu of what this run can do, then Settings.
type GearAction = "copy" | "runs" | "save" | "settings";

function GearMenu({ colors, items, onSelect }: { colors: Colors; items: DropdownItem<GearAction>[]; onSelect(value: GearAction): void }) {
  return (
    <Dropdown
      colors={colors}
      role="menu"
      items={items}
      onSelect={onSelect}
      triggerLabel={m.progressMenu}
      trigger={() => <Icon name="Settings" size={16} color={colors.foregroundMuted} />}
    />
  );
}

// #57: the empty state leads with the prompt to hand an agent. Raw commands
// and the progress file's path stay behind one expandable details press.
function EmptyState({ colors, hostId, workspaceId, file }: { colors: Colors; hostId: string; workspaceId: string; file: string }) {
  const tools = useToolsState(hostId);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const copyStarter = async () => {
    try {
      await copyText(m.starterPrompt());
      toast.show(m.starterCopied, { variant: "success" });
    } catch {
      toast.error(m.starterCopyFailed);
    }
  };
  return (
    <View style={{ padding: 12, paddingTop: 20, gap: 10 }}>
      {/* Guide §6: a 24px icon, a 14px heading, one sentence and one action. The gear is in the header above. */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="ListChecks" size={24} color={colors.foregroundMuted} />
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>
          {m.noProgress}
        </Text>
      </View>
      {/* The lead: one press puts the prompt where an agent will read it. */}
      <PressScale
        accessibilityRole="button"
        onPress={() => void copyStarter()}
        outerStyle={{ alignSelf: "flex-start" }}
        style={({ pressed, hovered }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.accent, opacity: pressed ? 0.7 : hovered ? 0.85 : 1 })}
      >
        <Icon name="Copy" size={14} color={colors.accentForeground} />
        <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.starterCopy}</Text>
      </PressScale>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{tools === "on" ? m.emptyIntroTools : m.emptyIntroLead}</Text>
      <PressScale
        accessibilityRole="button"
        aria-expanded={open}
        onPress={() => setOpen((shown) => !shown)}
        outerStyle={{ alignSelf: "flex-start" }}
        style={({ pressed, hovered }) => ({ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 4, backgroundColor: pressed ? colors.border : hovered ? colors.surface1 : "transparent" })}
      >
        <Icon name={open ? "ChevronUp" : "ChevronDown"} size={13} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.setupDetails}</Text>
      </PressScale>
      {open ? (
        <View style={{ gap: 10 }}>
          <View style={{ backgroundColor: colors.surface1, borderRadius: 6, padding: 10 }}>
            <Text selectable style={{ color: colors.foreground, fontFamily: mono(), fontSize: 12, lineHeight: 18 }}>
              {`fishbone-progress start "Build the export feature"\nfishbone-progress ticket add "Export button" --points 3`}
            </Text>
          </View>
          {/* The other way to start, next to the command it replaces. */}
          {tools === "off" ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
              <Text style={{ color: colors.foreground, fontWeight: "600" }}>{m.toolsNote[0]}</Text> {m.toolsNote[1]}
            </Text>
          ) : null}
          {/* So people know nothing lands in the repo. */}
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
            {m.savedOutside[0]}
            <Text selectable style={{ color: colors.foreground }}>
              {file}
            </Text>
            {m.savedOutside[1]}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// A 12px icon hung beside 12/18 text. Top-aligned with an optical nudge so the
// icon stays on the first line when the text wraps.
function StatusLine({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      <View style={{ paddingTop: 3 }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

// Re-renders on an interval so "11m ago" keeps counting between polls.
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

// The run's headline: the done count as a pill, the questions and stuck parts
// beside it. The pill's label is the whole sentence, so a screen reader hears
// the same words the plain headline used to say (#84).
export function RunHeadline({ colors, parts, separator }: { colors: Colors; parts: HeadlinePart[]; separator: string }) {
  const [done, ...rest] = parts;
  if (!done) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", rowGap: 2 }}>
      <View
        accessibilityLabel={done.text}
        style={{ alignSelf: "flex-start", maxWidth: "100%", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.accent }}
      >
        <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 18, fontWeight: "600" }}>{done.text}</Text>
      </View>
      {rest.length ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
          {rest.map((part) => (
            <Text key={part.text} style={part.tone === "danger" ? { color: stateInk(colors.statusDanger, colors) } : undefined}>
              {separator}
              {part.text}
            </Text>
          ))}
        </Text>
      ) : null}
    </View>
  );
}

function DashboardView({
  colors,
  dashboard,
  runId,
  compact,
  workspaceId,
  workspaceDirectory,
  file,
  navigation,
  gear,
}: {
  gear: React.ReactNode;
  colors: Colors;
  dashboard: Dashboard;
  runId?: number;
  compact: boolean;
  workspaceId: string;
  workspaceDirectory: string;
  file: string;
  navigation: PluginWorkspacePanelProps["navigation"];
}) {
  const headline = clientHeadline(dashboard);
  const now = useNow(15_000);
  const itemLabel = ITEM_LABEL;
  // Run-level liveness follows the run's own owners, not any agent in the
  // workspace: a stale run whose ticket agent still runs is working, and one
  // whose owners all stopped (or none is recorded) is possibly stalled (#48).
  // The claimed owner where there is one, else the session that last set the
  // ticket working (#74), so a coordinator's bookkeeping no longer speaks for it.
  // Each working ticket's owner record, not only its session id: Orca's plugin
  // API reports an agent by its own id, and the claim's workspace and kind are
  // what place it (#96). Deduplicated by session so one agent polls once.
  // Keyed by the session, or by the terminal of a terminal claim (#168).
  const ownerLookups: AgentOwnerLookup[] = [
    ...new Map(
      dashboard.tickets.flatMap((ticket) => {
        const owner = ticket.owner ?? (ticket.agentId ? { agentId: ticket.agentId, claimed: false } : undefined);
        return ticket.status === "working" && owner ? [[ownerKey(owner), owner] as const] : [];
      }),
    ).values(),
  ];
  const owners = useAgentQueries(ownerLookups);
  // An owner Orca can't place is no evidence either way, exactly as #48 treats a
  // pending first poll, so the run holds still instead of claiming a stall (#74,
  // M1). Only owners Orca answers for decide: running keeps it alive, and a stale
  // run whose owners are all answered and stopped is possibly stalled.
  const states = owners.map((owner, index) => ownerRunState(ownerPresence(ownerKey(ownerLookups[index]), owner)));
  const liveness = livenessOf(
    dashboard,
    states.includes("running"),
    states.includes("waiting"),
  );
  const statusLine = statusLineState(dashboard, liveness);
  const attachmentContext = { workspaceId, workspaceDirectory, navigation, runId };
  // The search, the filter and the open ticket, kept per workspace so a poll
  // or a return to this workspace shows them again; a new run starts over, since
  // its tickets are a different set and reuse the same ids.
  const view = useTicketView(workspaceId, dashboard.run?.startedAt ?? null);
  // #55: the focused workspace's own name, stated under the run title. The Needs
  // you view names every other workspace, never this one.
  const place = useWorkspace(workspaceId, (workspace) => ({ name: workspace.name }));
  // The bar's section is raised only while a segment's tooltip is drawn (#243): then the tooltip must paint
  // above the header and the sections after it (the header is a raised stacking context that the bar comes
  // after). The gear menu is portaled to document.body (client/dropdown.tsx), so this does not affect it.
  const [barTooltipOpen, setBarTooltipOpen] = useState(false);
  return (
    <StaggerRoot>
      {/* Polling may change the elapsed time, but only a change of state is
          announced, and politely: a stall is a warning, not a failure (#59). */}
      <Announcer message={liveness === "stalled" && dashboard.updatedAt ? m.possiblyStalled : ""} />
      <Presence show order={0} raised>
        {/* A soft accent wash behind the header (#245), fading to nothing, over a slightly stronger divider. */}
        <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 4, ...headerSurface(colors) }}>
          {/* The gear's menu hangs from this row, so the row is raised above the header's own content below it. */}
          {/* The mark at the left, with the title and the workspace's name beside it (owner request). */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, zIndex: 3 }}>
            <Logo size={48} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <Text accessibilityRole="header" style={{ flex: 1, color: colors.foreground, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>
                  {dashboard.run?.title ?? m.productName}
                </Text>
                {gear}
              </View>
              {/* #55: where this run is worked, once. */}
              <RunIdentity colors={colors} workspace={place} />
            </View>
          </View>
          {headline.length ? <RunHeadline colors={colors} parts={headline} separator={m.listSeparator} /> : null}
          {/* When it started, directly above the finished, now or last-updated line (owner request). */}
          {dashboard.run?.startedAt ? (
            <StatusLine icon={<Icon name="Flag" size={12} color={colors.foregroundMuted} />}>
              <RunStarted colors={colors} startedAt={dashboard.run.startedAt} />
            </StatusLine>
          ) : null}
          {dashboard.run?.finished || dashboard.ticker ? (
            <StatusLine
              icon={
                <IconSwap swapKey={statusLine} size={12}>
                  {statusLine === "finished" || statusLine === "settled" ? (
                    <Icon name="CircleCheck" size={12} color={colors.statusSuccess} />
                  ) : (
                    <WorkingIcon liveness={statusLine} colors={colors} surface="surface0" />
                  )}
                </IconSwap>
              }
            >
              {dashboard.run?.finished ? (
                <>
                  <DatedLine colors={colors} label={m.finished} labelStyle={{ color: labelColor(colors, "finished"), fontWeight: "600" }}>
                    <When colors={colors} iso={dashboard.run.finished.at} now={now} />
                  </DatedLine>
                  <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 18 }}>{dashboard.run.finished.outcome}</Text>
                </>
              ) : (
                <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontSize: 12, lineHeight: 18 }}>
                  {dashboard.ticker!.text}
                </Text>
              )}
            </StatusLine>
          ) : null}
          {/* A finished run takes no more updates, so its finish time already says this. */}
          {dashboard.updatedAt && !dashboard.run?.finished ? (
            <StatusLine icon={<Icon name="Clock" size={12} color={colors.foregroundMuted} />}>
              <DatedLine colors={colors} label={m.lastUpdated}>
                <When colors={colors} iso={dashboard.updatedAt} now={now} />
              </DatedLine>
            </StatusLine>
          ) : null}
        </View>
      </Presence>
      <Presence show={Boolean(liveness === "stalled" && dashboard.updatedAt)} order={1}>
        {liveness === "stalled" && dashboard.updatedAt ? (
          <View
            style={{
              flexDirection: "row",
              gap: 8,
              margin: 12,
              marginBottom: 0,
              padding: 10,
              borderRadius: 6,
              // Fishbone (guide §5.8): an attention callout is the state recipe, a tint and an inset ring.
              ...stateTint(colors.statusWarning),
              ...stateRing(colors.statusWarning),
            }}
          >
            {/* Optical: centers the 14px icon on the first 18px line. */}
            <View style={{ paddingTop: 2 }}>
              <Icon name="TriangleAlert" size={14} color={colors.statusWarning} />
            </View>
            <Text style={{ flex: 1, color: stateInk(colors.statusWarning, colors), fontSize: 12, lineHeight: 18 }}>
              {m.staleWarning(unbroken(formatClientMinutes(minutesSince(dashboard.updatedAt, now))))}
            </Text>
          </View>
        ) : null}
      </Presence>
      <Presence show={Boolean(dashboard.issues.length)} order={1}>
        {dashboard.issues.length ? <IssuesNotice colors={colors} issues={dashboard.issues} file={file} /> : null}
      </Presence>
      <Presence show={Boolean(dashboard.progress.totalPoints > 0)} order={2} raised={barTooltipOpen}>
        {dashboard.progress.totalPoints > 0 ? (
          <ProgressBar colors={colors} progress={dashboard.progress} tickets={dashboard.tickets} now={now} liveness={liveness} reporting={dashboard.reporting} onTooltipOpen={setBarTooltipOpen} />
        ) : null}
      </Presence>
      {/* Owner request: the sections always stack in one column, in this order: questions,
          then Tickets, and nothing below them. Activity, answered questions and deliverables
          live in each task's dialog, so the panel has no run-wide card for them. */}
      <View style={{ flexDirection: "column", alignItems: "stretch" }}>
        <View style={{ alignSelf: "stretch", minWidth: 0 }}>
          <Presence show={dashboard.questions.open.length > 0} order={3}>
            {dashboard.questions.open.length ? (
              <QuestionsSection
                colors={colors}
                questions={dashboard.questions.open}
                answered={dashboard.questions.answered}
                now={now}
                context={attachmentContext}
              />
            ) : null}
          </Presence>
          <Presence show={Boolean(dashboard.stuck.length)} order={3}>
            {dashboard.stuck.length ? <StuckSection colors={colors} items={dashboard.stuck} now={now} /> : null}
          </Presence>
          <Presence show order={4}>
            <Card
              colors={colors}
              icon="ListChecks"
              title={m.itemHeading(itemLabel)}
              header={dashboard.tickets.length ? <TicketSearch colors={colors} label={itemLabel} view={view} /> : undefined}
            >
              {dashboard.tickets.length === 0 ? (
                <Text
                  style={{
                    color: colors.foregroundMuted,
                    fontSize: 12,
                    lineHeight: 18,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                  }}
                >
                  {m.noItems(itemLabel)}
                </Text>
              ) : (
                <TicketList
                  colors={colors}
                  dashboard={dashboard}
                  liveness={liveness}
                  now={now}
                  workspaceId={workspaceId}
                  workspaceDirectory={workspaceDirectory}
                  navigation={navigation}
                  view={view}
                />
              )}
              <TicketDialogs
                colors={colors}
                dashboard={dashboard}
                openId={view.open}
                setOpenId={view.setOpen}
                now={now}
                liveness={liveness}
                compact={compact}
                context={attachmentContext}
              />
            </Card>
          </Presence>
        </View>
      </View>
    </StaggerRoot>
  );
}

// Small and non-blocking: the rest of the dashboard still renders.
function IssuesNotice({ colors, issues, file }: { colors: Colors; issues: FileIssue[]; file: string }) {
  const shown = issues.slice(0, 5);
  return (
    <View style={{ flexDirection: "row", gap: 8, margin: 12, marginBottom: 0, padding: 8, borderRadius: 6, backgroundColor: colors.surface1 }}>
      <View style={{ paddingTop: 1.5 }}>
        <Icon name="FileWarning" size={14} color={colors.statusWarning} />
      </View>
      <Text selectable style={{ flex: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {m.skippedLines(issues.length, file)}
        {m.issueList(
          shown.map((issue) => m.issueLine(issue.line, issue.reason)),
          issues.length - shown.length,
        )}
      </Text>
    </View>
  );
}

function Card({
  colors,
  icon,
  title,
  header,
  children,
}: {
  colors: Colors;
  icon: string;
  title: string;
  // A control on the title row, aligned to its far right (#82: the ticket search).
  header?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={{ margin: 12, marginBottom: 0, ...raised(colors), borderRadius: 6, overflow: "hidden" }}>
      <SectionTitle colors={colors} icon={icon} title={title}>
        {header ? (
          <>
            <View style={{ flex: 1 }} />
            {header}
          </>
        ) : null}
      </SectionTitle>
      {children}
    </View>
  );
}

const STUCK_ICON: Record<StuckItem["kind"], string> = { blocked: "Ban", manual: "Flag" };

function StuckSection({ colors, items, now }: { colors: Colors; items: StuckItem[]; now: number }) {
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
export function FinishedRow({ colors, tickets, onPress }: { colors: Colors; tickets: Ticket[]; onPress(): void }) {
  const done = tickets.filter((ticket) => ticket.status === "done").length;
  const skipped = tickets.length - done;
  // How long the finished tickets took, in the whole minutes their rows show. A done ticket's
  // working periods are closed, so the clock they are read at does not matter.
  const tookMin = workedMinutes(tickets.filter((ticket) => ticket.status === "done"), Date.now());
  // The row's name says what its icon and total show: how many are done, and how long they took (#208).
  const label = [done ? m.doneCount(done) : "", skipped ? m.skippedCount(skipped) : ""].filter(Boolean).join(m.listSeparator);
  const named = done ? [label, m.tookFor(tookMin < 1 ? m.zeroMinutes : formatClientMinutes(tookMin))].join(m.listSeparator) : label;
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
            <Text style={{ fontWeight: "600", color: colors.foreground }}>{tookMin < 1 ? m.zeroMinutes : formatClientMinutes(tookMin)}</Text>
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
