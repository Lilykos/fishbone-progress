import { type PluginWorkspacePanelProps, useAgentQueries, useRpc, useSettings, useWorkspace } from "@getpaseo/plugin/client";
import { Announcer, copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useAttachmentOpener } from "./attachments";
import { ticketSourceAttachment } from "../shared/attachments";
import { DeliverablesList } from "./deliverables";
import { SetupChecklist, useToolsState } from "./launcher";
import { WhatsNewBanner } from "./whats-new";
import { HistoryDialog, useHistorySave } from "./history";
import { copyRecap } from "./recap";
import { Dropdown, type DropdownItem } from "./dropdown";
import { RunBrowser } from "./run-browser";
import { AnsweredQuestionsList, QuestionsSection } from "./questions";
import { agentActivityLabel, StillDot, WorkingIcon } from "./spinner";
import { agentNameOf, ClockBadge, ownerHasMark, ownerMark, ownerIndicator, ownerPresence, ownerRunState, ownerWords, useOwnerPresence, WorkingIndicator } from "./agent-mark";
import type { ProgressMessages } from "./messages";
import { elsewhere, githubSource, pluginWorkspaceId, RowLink, showWorkspace, sourceName, sourceOpens, useOwnerPlace } from "./ticket-origin";
import { Drawer, IconSwap, LoadingMark, PressScale, Presence, ProgressShimmer, StaggerRoot } from "./motion";
import { SectionTitle } from "./section-title";
import { NeedsYouSection } from "./needs-you";
import { RunIdentity } from "./run-identity";
import { raised } from "./surfaces";
import { unbroken, When } from "./when";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import {
  livenessOf,
  statusLineState,
  type Activity,
  type Dashboard,
  type FileIssue,
  type HeadlinePart,
  type Liveness,
  type ProgressSegment,
  type ReportingGap,
  type StuckItem,
  type Ticket,
  ticketTime,
} from "../shared/dashboard";
import { ownerKey, type AgentOwnerLookup, type AgentPresence } from "../adapter/client-core";
import type { TicketStatus } from "../shared/events";
import { minutesSince } from "../shared/format";
import { clientHeadline, formatClientMinutes, formatClientTimeOfDay, formatClientWorkDone, messages as m } from "./i18n";
import { markPanelOpened, type DashboardResult } from "../shared/rpc";
import { useDashboard } from "./dashboard-query";
import { DEFAULT_WORKING_INDICATOR, workingIndicatorSettings } from "../shared/settings";
import { TicketDialogs } from "./ticket-dialog";
import { ticketStateColor } from "./ticket-colors";
import { filterCounts, ticketRows, useTicketView, type TicketViewState } from "./ticket-filter";
import { FilterEmpty, TicketFilters, TicketSearch } from "./ticket-filters";
import { PressableRow } from "./row";
import { TabPanel, TabStrip } from "./tabs";
import { ShowMoreRow, usePaged } from "./show-more";
import { notePanelOpened } from "./panel-opened";
import { NARROW_MAX, NarrowProvider, useNarrow } from "./narrow";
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
      <ScrollView
        onLayout={(event) => setNarrow(event.nativeEvent.layout.width <= NARROW_MAX)}
        style={{ flex: 1, backgroundColor: colors.surface0 }}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        {query.isPending ? <LoadingMark color={colors.foregroundMuted} label={m.loadingProgress} style={{ padding: 12 }} /> : null}
        {query.error ? (
          <Text accessibilityRole="alert" selectable style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 18, padding: 12 }}>
            {m.readProgressError(errorText(query.error, m.unknownError))}
          </Text>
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
          {result && !result.configured ? <EmptyState colors={colors} hostId={host.id} workspaceId={workspaceId} file={result.file} gear={gear} /> : null}
        </Presence>
        {/* Keyed by run: a new run starts with fresh tabs, pages and dialogs. */}
        {result?.configured ? (
          <DashboardView
            key={result.runId ?? "none"}
            colors={colors}
            gear={gear}
            dashboard={result.dashboard}
            trimmed={result.trimmed}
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
function EmptyState({ colors, hostId, workspaceId, file, gear }: { colors: Colors; hostId: string; workspaceId: string; file: string; gear: React.ReactNode }) {
  const tools = useToolsState(hostId);
  const workspace = useWorkspace(workspaceId, (snapshot) => snapshot.name);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const copyStarter = async () => {
    try {
      await copyText(m.starterPrompt(workspace));
      toast.show(m.starterCopied, { variant: "success" });
    } catch {
      toast.error(m.starterCopyFailed);
    }
  };
  return (
    <View style={{ padding: 12, paddingTop: 20, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="ListChecks" size={18} color={colors.foregroundMuted} />
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "500" }}>
          {m.noProgress}
        </Text>
        <View style={{ flex: 1 }} />
        {gear}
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
              {`orca-progress start "Build the export feature"\norca-progress ticket add "Export button" --estimate 60`}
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
            <Text key={part.text} style={part.tone === "danger" ? { color: colors.statusDanger } : undefined}>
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
  trimmed,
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
  trimmed?: DashboardResult["trimmed"];
  runId?: number;
  compact: boolean;
  workspaceId: string;
  workspaceDirectory: string;
  file: string;
  navigation: PluginWorkspacePanelProps["navigation"];
}) {
  const headline = clientHeadline(dashboard);
  const now = useNow(15_000);
  const hasHistory = dashboard.activity.length + dashboard.questions.answered.length + dashboard.deliverables.length > 0;
  // With everything trimmed away the card must still appear: "showing 0 of 40" is
  // the honest answer, not "nothing has happened yet" (#150 review).
  const trimmedAway = Boolean(trimmed?.activity) || Boolean(trimmed?.history);
  // Deliverables with no review yet: the quiet cue on the tab, never a list of
  // its own, because a review belongs with the deliverable it is about.
  const pending = dashboard.deliverables.filter((deliverable) => !deliverable.review).length;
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
  // #55: the focused workspace's own name and branch, stated under the run
  // title. The Needs you view names every other workspace, never this one.
  const place = useWorkspace(workspaceId, (workspace) => ({ name: workspace.name, branch: workspace.branch ?? null }));
  return (
    <StaggerRoot>
      {/* Polling may change the elapsed time, but only a change of state is
          announced, and politely: a stall is a warning, not a failure (#59). */}
      <Announcer message={liveness === "stalled" && dashboard.updatedAt ? m.possiblyStalled : ""} />
      <Presence show order={0} raised>
        <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 4, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          {/* The gear's menu hangs from this row, so the row is raised above the header's own content below it. */}
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, zIndex: 3 }}>
            <Text accessibilityRole="header" style={{ flex: 1, color: colors.foreground, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>
              {dashboard.run?.title ?? "Progress"}
            </Text>
            {gear}
          </View>
          {/* #55: where this run is worked and when it started, once. */}
          <RunIdentity colors={colors} workspace={place} startedAt={dashboard.run?.startedAt ?? null} />
          {dashboard.run?.subtitle ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{dashboard.run.subtitle}</Text> : null}
          {headline.length ? <RunHeadline colors={colors} parts={headline} separator={m.listSeparator} /> : null}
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
                  <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
                    <Text style={{ color: colors.statusSuccess, fontWeight: "600" }}>{m.finished}</Text>{" "}
                    <When colors={colors} iso={dashboard.run.finished.at} now={now} />
                  </Text>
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
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
                {m.lastUpdated}
                <When colors={colors} iso={dashboard.updatedAt} now={now} />
              </Text>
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
              borderWidth: 1,
              borderColor: colors.statusWarning,
              borderRadius: 6,
            }}
          >
            {/* Optical: centers the 14px icon on the first 18px line. */}
            <View style={{ paddingTop: 2 }}>
              <Icon name="TriangleAlert" size={14} color={colors.statusWarning} />
            </View>
            <Text style={{ flex: 1, color: colors.statusWarning, fontSize: 12, lineHeight: 18 }}>
              {m.staleWarning(unbroken(formatClientMinutes(minutesSince(dashboard.updatedAt, now))))}
            </Text>
          </View>
        ) : null}
      </Presence>
      <Presence show={Boolean(dashboard.issues.length)} order={1}>
        {dashboard.issues.length ? <IssuesNotice colors={colors} issues={dashboard.issues} file={file} /> : null}
      </Presence>
      <Presence show={Boolean(dashboard.progress.totalMin > 0)} order={2}>
        {dashboard.progress.totalMin > 0 ? <ProgressBar colors={colors} progress={dashboard.progress} liveness={liveness} /> : null}
      </Presence>
      {/* Owner request: the sections always stack in one column, in this order: questions,
          Tickets, then Activity / Answered / Deliverables. A wide panel does not put the
          history beside the tickets. #53: a deliverable's review lives with the deliverable,
          in the Deliverables tab below, not in a second list at the top of the panel
          (#84 collapses the card, not the review). */}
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
        <View style={{ alignSelf: "stretch", minWidth: 0 }}>
          <Presence show={hasHistory || trimmedAway} order={5}>
            {hasHistory || trimmedAway ? (
              <HistoryCard
                colors={colors}
                workspaceId={workspaceId}
                run={dashboard.run?.startedAt ?? null}
                tabs={[
                  {
                    id: "activity",
                    label: m.activity,
                    icon: "Activity",
                    count: dashboard.activity.length,
                    empty: trimmed?.activity ? m.runActivityShown(0, trimmed.activity.total) : m.noActivity,
                    content: (
                      <ActivityList
                        colors={colors}
                        activity={dashboard.activity}
                        trimmed={trimmed?.activity}
                        history={trimmed?.history}
                        textCut={Boolean(trimmed?.text)}
                        now={now}
                      />
                    ),
                  },
                  {
                    id: "answered",
                    label: m.answered,
                    icon: "CircleCheck",
                    count: dashboard.questions.answered.length,
                    empty: m.noAnswers,
                    content: <AnsweredQuestionsList colors={colors} questions={dashboard.questions.answered} now={now} context={attachmentContext} />,
                  },
                  {
                    id: "deliverables",
                    label: m.deliverables,
                    icon: "Package",
                    count: dashboard.deliverables.length,
                    // A quiet cue, not a list: the tab says how many deliverables
                    // are still waiting for a first look, to a reader too (#53 review).
                    pending: pending ? m.pendingReviews(pending) : undefined,
                    empty: m.noDeliverables,
                    content: (
                      <DeliverablesList
                        colors={colors}
                        deliverables={dashboard.deliverables}
                        runId={runId}
                        now={now}
                        workspaceId={workspaceId}
                        workspaceDirectory={workspaceDirectory}
                        navigation={navigation}
                      />
                    ),
                  },
                ]}
              />
            ) : null}
          </Presence>
        </View>
      </View>
    </StaggerRoot>
  );
}

type HistoryTab = "activity" | "answered" | "deliverables";
type HistoryTabEntry = {
  id: HistoryTab;
  label: string;
  icon: string;
  count: number;
  empty: string;
  content: React.ReactNode;
  // Something in this tab waits for the reader, said in the tab's description.
  pending?: string;
};
// Below this width the tab icons drop, so all three labels fit in the Explorer pane.
const TAB_ICONS_MIN = 370;

// The tab chosen per workspace, kept for the app session so reopening the
// panel shows the same one.
const historyTabs = new Map<string, HistoryTab>();

// The drawer's open state and how much of the card was last seen, per workspace
// and run. A poll keeps the state; a new run starts closed with nothing unseen.
interface HistoryDrawerState {
  workspace: string;
  run: string | null;
  open: boolean;
  seen: number;
}

const historyDrawers = new Map<string, HistoryDrawerState>();

function historyDrawer(workspaceId: string, run: string | null, total: number): HistoryDrawerState {
  const held = historyDrawers.get(workspaceId);
  if (!held || held.run !== run) return { workspace: workspaceId, run, open: false, seen: total };
  return held;
}

function useHistoryDrawer(workspaceId: string, run: string | null, total: number) {
  const held = historyDrawer(workspaceId, run, total);
  const [state, setState] = useState<HistoryDrawerState>(() => ({ ...held }));
  // The store is the truth across polls; the state only tells React to draw.
  // A different workspace with the same run must not inherit the old state.
  const drawn = state.workspace === workspaceId && state.run === held.run ? state : held;
  // Opening acknowledges everything shown; while it stays open, a poll's new
  // items are already in view, so closing it starts from the latest total.
  if (drawn.open && drawn.seen !== total) {
    const next = { ...drawn, seen: total };
    historyDrawers.set(workspaceId, next);
    setState(next);
  }
  const set = (open: boolean) => {
    const next = { workspace: workspaceId, run: held.run, open, seen: total };
    historyDrawers.set(workspaceId, next);
    setState(next);
  };
  return {
    open: drawn.open,
    unseen: drawn.open ? 0 : Math.max(0, total - drawn.seen),
    toggle: () => set(!drawn.open),
    openDrawer: () => set(true),
  };
}

// Activity, answered questions and deliverables share one card: they're rarely
// wanted at once. It starts closed; its header row keeps the tabs and gains a
// chevron that opens the drawer (#84).
export function HistoryCard({ colors, workspaceId, run = null, tabs }: { colors: Colors; workspaceId: string; run?: string | null; tabs: HistoryTabEntry[] }) {
  const [tab, setTab] = useState<HistoryTab>(() => historyTabs.get(workspaceId) ?? "activity");
  const [showIcons, setShowIcons] = useState(true);
  const narrow = useNarrow();
  const total = tabs.reduce((sum, entry) => sum + entry.count, 0);
  const drawer = useHistoryDrawer(workspaceId, run, total);
  const choose = (next: HistoryTab) => {
    historyTabs.set(workspaceId, next);
    setTab(next);
    // Choosing a tab while the card is closed shows it: the press is the intent.
    if (!drawer.open) drawer.openDrawer();
  };
  const current = tabs.find((entry) => entry.id === tab) ?? tabs[0];
  // The tab names its panel and the panel names the tab back (W3C APG, #59).
  const idBase = `progress-history-${workspaceId}`;
  return (
    <View
      onLayout={(event) => setShowIcons(event.nativeEvent.layout.width >= TAB_ICONS_MIN)}
      style={{ margin: 12, marginBottom: 0, ...raised(colors), borderRadius: 6, overflow: "hidden" }}
    >
      <View style={{ position: "relative" }}>
        <TabStrip
          colors={colors}
          narrow={narrow}
          tabs={tabs.map((entry) => ({ ...entry, icon: showIcons ? entry.icon : null }))}
          selected={current.id}
          onSelect={choose}
          idBase={idBase}
          style={{ paddingHorizontal: narrow ? 8 : 10, paddingRight: 38 }}
        />
        <View style={{ position: "absolute", top: 0, bottom: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 6 }}>
          {drawer.unseen > 0 ? (
            <View
              accessibilityLabel={`${drawer.unseen} ${m.noteKinds.new}`}
              style={{ minWidth: 16, paddingHorizontal: 4, borderRadius: 8, alignItems: "center", backgroundColor: colors.accent }}
            >
              <Text style={{ color: colors.accentForeground, fontSize: 10, lineHeight: 14, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{drawer.unseen}</Text>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={m.toggleFinished(drawer.open, current.label)}
            aria-expanded={drawer.open}
            onPress={drawer.toggle}
            hitSlop={8}
            style={({ pressed }) => ({ minWidth: 28, minHeight: 28, alignItems: "center", justifyContent: "center", borderRadius: 4, backgroundColor: pressed ? colors.surface1 : "transparent" })}
          >
            <Icon name={drawer.open ? "ChevronUp" : "ChevronDown"} size={14} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      </View>
      <Drawer open={drawer.open}>
        <TabPanel idBase={idBase} selected={current.id}>
          {current.count === 0 ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: 10, paddingVertical: 8 }}>{current.empty}</Text>
          ) : (
            current.content
          )}
        </TabPanel>
      </Drawer>
    </View>
  );
}

// Newest first, 10 at a time (see usePaged).
function ActivityList({
  colors,
  activity,
  trimmed,
  history,
  textCut,
  now,
}: {
  colors: Colors;
  activity: Activity[];
  trimmed?: { shown: number; total: number };
  history?: { shown: number; total: number };
  textCut?: boolean;
  now: number;
}) {
  const paged = usePaged(activity);
  return (
    <View>
      {/* A long run's live reply is trimmed to fit Orca's budget (#150 review);
          say so rather than let the list look complete. */}
      {trimmed ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, opacity: 0.8, paddingHorizontal: 10, paddingTop: 8 }}>
          {m.runActivityShown(trimmed.shown, trimmed.total)}
          {history ? ` ${m.runHistoryTrimmed(history.shown, history.total)}` : ""}
          {textCut ? ` ${m.runTextTrimmed}` : ""}
        </Text>
      ) : null}
      {paged.shown.map((entry, index) => (
        <View key={entry.id} style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 1, borderTopWidth: index ? 1 : 0, borderTopColor: colors.border }}>
          {/* Muted: a log to glance at, not something to act on. */}
          <Text selectable style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
            {entry.text}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, opacity: 0.8 }}>
            <When colors={colors} iso={entry.at} now={now} />
          </Text>
        </View>
      ))}
      <ShowMoreRow colors={colors} total={activity.length} paged={paged} />
    </View>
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

function ProgressBar({ colors, progress, liveness }: { colors: Colors; progress: Dashboard["progress"]; liveness: Liveness }) {
  const narrow = useNarrow();
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
          <Text style={{ color: colors.foreground, fontWeight: "600" }}>{progress.percent}%</Text> {narrow ? m.workDoneShort : m.workDoneLong}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
          {formatClientWorkDone(progress.doneMin, progress.totalMin, progress.tookMin)}
        </Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: progress.percent }}
        style={{ flexDirection: "row", gap: 2, height: 8, borderRadius: 4, overflow: "hidden" }}
      >
        {progress.segments.map((segment) => (
          <Segment key={segment.id} colors={colors} segment={segment} liveness={liveness} />
        ))}
      </View>
    </View>
  );
}

function Segment({ colors, segment, liveness }: { colors: Colors; segment: ProgressSegment; liveness: Liveness }) {
  const working = segment.status === "working";
  const color =
    segment.status === "done"
      ? colors.accent
      : working
        ? colors.accent
        : segment.status === "blocked" && !segment.waiting
          ? colors.statusDanger
          : colors.surface2;
  return (
    <View style={{ flex: segment.estimateMin, backgroundColor: color, opacity: working ? 0.45 : 1, overflow: "hidden" }}>
      {working && liveness === "running" ? <ProgressShimmer /> : null}
    </View>
  );
}

const STUCK_ICON: Record<StuckItem["kind"], string> = { blocked: "Ban", manual: "Flag" };

function StuckSection({ colors, items, now }: { colors: Colors; items: StuckItem[]; now: number }) {
  const narrow = useNarrow();
  return (
    <View style={{ margin: 12, marginBottom: 0, borderWidth: 1, borderColor: colors.statusDanger, borderRadius: 6, overflow: "hidden" }}>
      <SectionTitle
        colors={colors}
        icon="OctagonAlert"
        title={m.stuck}
        color={colors.statusDanger}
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
  // A ticket's write-up opens from its row the same way it opens in the dialog (#74).
  const opener = useAttachmentOpener({ workspaceId, workspaceDirectory, navigation });
  const openSource = (ticket: Ticket) => {
    const attachment = ticketSourceAttachment(ticket);
    if (attachment) void opener.open(attachment);
  };
  // The tabs name the list they switch, and the list names the chosen tab back (W3C APG).
  const idBase = `ticket-filters-${workspaceId}`;
  const { shown: matched, folded, rest } = ticketRows(dashboard.tickets, view.query, view.filter);
  // Working tickets quiet for longer than their estimate: uncertainty about the
  // reporting, kept apart from the stuck list and shown on their own row (#48).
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

// Sits on the ticket rows' columns: status icon, label, estimate, then the
// chevron, which points the way the list will move, like "Show 10 older".
function FinishedRow({ colors, tickets, onPress }: { colors: Colors; tickets: Ticket[]; onPress(): void }) {
  const done = tickets.filter((ticket) => ticket.status === "done").length;
  const skipped = tickets.length - done;
  const label = [done ? m.doneCount(done) : "", skipped ? m.skippedCount(skipped) : ""].filter(Boolean).join(m.listSeparator);
  const estimateMin = tickets.reduce((sum, ticket) => sum + (ticket.status === "done" ? ticket.estimateMin : 0), 0);
  // A shortcut to Done: the row always points the way the list will move.
  const chevron = "ChevronRight";
  const narrow = useNarrow();
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={m.toggleFinished(false, label)}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      <View style={{ width: 16, paddingTop: 2, alignItems: "center" }}>
        <Icon name={done ? "Check" : "CircleSlash"} size={14} color={done ? ticketStateColor(colors, "finished") : colors.foregroundMuted} />
      </View>
      <Text style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
        {label}
      </Text>
      {/* Narrow ticket rows drop their chevron, so this total would sit off their estimate column. */}
      {narrow ? null : (
        <>
          <View style={{ width: 12 }} />
          <Text
            style={{
              minWidth: 44,
              flexShrink: 0,
              textAlign: "right",
              color: colors.foregroundMuted,
              fontSize: 12,
              lineHeight: 18,
              fontVariant: ["tabular-nums"],
            }}
          >
            {estimateMin ? formatClientMinutes(estimateMin) : ""}
          </Text>
        </>
      )}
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
  const muted = ticket.status === "skipped";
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
  // #85: the real time is measured from signs of life; a live owner is one.
  const live = presence === "working";
  const chat = snapshot?.title || null;
  const chatWorkspace = place?.id ?? pluginWorkspaceId(ticket.owner?.workspaceId);
  const named = Boolean(worktree || ticket.source);
  const github = githubSource(ticket.source);
  const rowLabel = [
    m.details(ticket.id),
    statusLabel,
    ...ticketSpokenParts({ m, ticket, now, reporting, live }),
    ...(chat ? [m.chatNamed(chat)] : []),
    ...(worktree ? [m.workingIn(worktree.name)] : []),
    ...(ticket.source ? [sourceOpens(ticket.source, ownRoot ?? "") ? m.openSource(sourceName(ticket.source)) : sourceName(ticket.source)] : []),
    ...(ticket.waitingFor ? [m.waitsFor(taskLabel(ticket.waitingFor.id))] : []),
    ...(!named && ticket.note ? [ticket.note] : []),
  ]
    .filter(Boolean)
    .join(", ");
  // Line 2: the state, the owner's chat, a permission wait and the issue, joined.
  // Only the chat may shrink, so the issue stays in view on a narrow panel.
  const state = ticket.waitingFor
    ? { text: m.waitsFor(taskLabel(ticket.waitingFor.id)), color: colors.foregroundMuted }
    : ticket.status === "blocked"
      ? { text: ticket.note ? m.blockedReason(ticket.note) : m.status.blocked, color: ticketStateColor(colors, "blocked") }
      : ticket.status === "skipped"
        ? { text: ticket.note ? m.skippedReason(ticket.note) : m.status.skipped, color: colors.foregroundMuted }
        : working && ticket.stage
          ? { text: ticket.stage, color: colors.foregroundMuted }
          : null;
  const line2: React.ReactNode[] = [];
  // The state gives way too (a long blocked reason), after the chat title, so the issue
  // number at the end of the line always fits (#181 review).
  if (state) line2.push(<Text key="state" numberOfLines={1} style={{ ...lineStyle, flexShrink: 1, minWidth: 0, color: state.color }}>{state.text}</Text>);
  if (presence === "unavailable") {
    line2.push(
      <Text key="chat" numberOfLines={1} style={{ ...lineStyle, flexShrink: 1, minWidth: 0, fontStyle: "italic", color: colors.foregroundMuted }}>
        {m.rowAgentUnavailable}
      </Text>,
    );
  } else if (chat) {
    line2.push(
      chatWorkspace ? (
        <RowLink
          key="chat"
          colors={colors}
          text={chat}
          icon="ArrowUpRight"
          iconSide="after"
          shrink
          accessibilityLabel={m.openWorkspace}
          onPress={() => void showWorkspace(chatWorkspace)}
        />
      ) : (
        <Text key="chat" numberOfLines={1} style={{ ...lineStyle, flexShrink: 3, minWidth: 0, color: colors.foregroundMuted }}>
          {chat}
        </Text>
      ),
    );
  }
  if (presence === "permission") {
    line2.push(
      <Text key="permission" numberOfLines={1} style={{ ...lineStyle, flexShrink: 1, minWidth: 0, color: colors.statusWarning }}>
        {m.rowWaitingForPermission}
      </Text>,
    );
  }
  if (ticket.source && !sourceOpens(ticket.source, ownRoot ?? "")) {
    // A file outside the workspace: named, but not a press, since nothing would open.
    line2.push(
      <Text key="source" numberOfLines={1} style={{ ...lineStyle, flexShrink: 2, minWidth: 0, color: colors.foregroundMuted }}>
        {sourceName(ticket.source)}
      </Text>,
    );
  } else if (ticket.source) {
    line2.push(
      <RowLink
        key="source"
        colors={colors}
        text={sourceName(ticket.source)}
        icon="CircleDot"
        iconSide="before"
        // The row opens the ticket; this press opens the source and must not also reach the row.
        accessibilityLabel={github ? (github.kind === "pull" ? m.openPullOnGitHub(github.number) : m.openIssueOnGitHub(github.number)) : m.openSource(sourceName(ticket.source))}
        onPress={() => onOpenSource?.()}
      />,
    );
  }
  // Line 3: the time, which only a working, blocked or done task has.
  const facts = ticketFacts({ m, ticket, now, reporting });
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
        <IconSwap
          swapKey={
            ticket.waitingFor || ticket.status === "not_started"
              ? "waiting"
              : ticket.status === "working"
                ? `working-${presence ?? liveness}`
                : ticket.status
          }
          size={14}
        >
          <StatusIcon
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
            color: muted ? colors.foregroundMuted : colors.foreground,
            fontSize: 13,
            lineHeight: 18,
            textDecorationLine: muted ? "line-through" : "none",
          }}
        >
          {taskTitle(ticket)}
        </Text>
        {line2.length ? <View style={rowLineStyle}>{withSeparators(line2, colors)}</View> : null}
        {facts.length ? (
          <View style={rowLineStyle}>
            {withSeparators(
              facts.map((fact, index) => (
                <Text key={`fact-${index}`} numberOfLines={1} style={{ ...lineStyle, flexShrink: 0, color: fact.warn ? colors.statusWarning : colors.foregroundMuted }}>
                  {fact.text}
                </Text>
              )),
              colors,
            )}
          </View>
        ) : null}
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

const lineStyle = { fontSize: 12, lineHeight: 17 } as const;
const rowLineStyle = { flexDirection: "row", alignItems: "center", minWidth: 0, overflow: "hidden" } as const;

// The parts of a row's line, joined by the muted separator. Each part keeps its own
// key; the separators take the first part's place in order.
function withSeparators(parts: React.ReactNode[], colors: Colors): React.ReactNode[] {
  // The dot carries its own margins: a one-line text drops the spaces at its edges, so
  // " · " drew as a bare dot touching its neighbours (owner report).
  return parts.flatMap((part, index) =>
    index
      ? [<Text key={`sep-${index}`} numberOfLines={1} style={{ ...lineStyle, flexShrink: 0, marginHorizontal: 5, color: colors.foregroundMuted }}>{m.metaSeparator}</Text>, part]
      : [part],
  );
}

// The row's spoken facts (its label): the same times as its third line, with exact
// clock times, and the estimate (#85, #74). Only a working or done task says them.
export function ticketSpokenParts({
  m,
  ticket,
  now,
  reporting,
  live,
}: {
  m: ProgressMessages;
  ticket: Ticket;
  now: number;
  reporting?: ReportingGap;
  // The ticket's owner agent is running now, which keeps its active clock going.
  live?: boolean;
}): string[] {
  const duration = (iso: string) => unbroken(formatClientMinutes(minutesSince(iso, now)));
  const clock = (iso: string) => formatClientTimeOfDay(iso, now);
  const spoken: string[] = [];
  const working = ticket.status === "working";
  if (!working && ticket.status !== "done") return spoken;
  const time = ticketTime(ticket, now, { live });
  if (working && ticket.stage && ticket.stageSince) spoken.push(m.stageClock(ticket.stage, clock(ticket.stageSince), duration(ticket.stageSince)));
  // Active time and the estimate together, one number that can't be read as the
  // estimate or as wall-clock hours. A done ticket says what it took against it (#85).
  const active = time.activeMin < 1 ? m.zeroMinutes : formatClientMinutes(time.activeMin);
  spoken.push(ticket.estimateMin > 0 ? m.workedEstimate(active, formatClientMinutes(ticket.estimateMin)) : m.actualOnly(active));
  if (time.elapsedMin - time.activeMin >= 1) spoken.push(m.elapsedAside(formatClientMinutes(time.elapsedMin)));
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
}): { text: string; warn: boolean }[] {
  const duration = (iso: string) => unbroken(formatClientMinutes(minutesSince(iso, now)));
  if (ticket.status === "done") {
    const time = ticketTime(ticket, now);
    const took = time.activeMin < 1 ? m.zeroMinutes : formatClientMinutes(time.activeMin);
    return [
      { text: m.tookOnly(took), warn: false },
      { text: m.doneAt(formatClientTimeOfDay(ticket.statusSince, now)), warn: false },
    ];
  }
  if (ticket.status !== "working" && ticket.status !== "blocked") return [];
  const facts: { text: string; warn: boolean }[] = [];
  if (ticket.workingSince) facts.push({ text: m.elapsedAside(duration(ticket.workingSince)), warn: false });
  if (reporting) facts.push({ text: m.noUpdateFor(duration(reporting.since)), warn: true });
  else if (ticket.lastUpdateAt) facts.push({ text: m.updatedAgo(duration(ticket.lastUpdateAt)), warn: false });
  return facts;
}

// What the owner is doing, on the row's left (#74). The owner's mark is the slot's
// mark (owner request); a working owner gets the chosen badge at its corner (#103),
// read live from Orca's own setting, and a waiting one its clock. Idle is the plain
// mark. The words are on the row's status column, so the badge is never the only signal.
function OwnerState({
  presence,
  colors,
  label,
  agentKind,
}: {
  presence: AgentPresence;
  colors: Colors;
  label: string;
  // The owner's brand: the mark on the left, and "Agent's own" (#103).
  agentKind?: string | null;
}) {
  const settings = useSettings(workingIndicatorSettings);
  const style = settings.status === "ready" ? settings.values.workingIndicator : DEFAULT_WORKING_INDICATOR;
  switch (ownerIndicator(presence)) {
    case "dots":
      return ownerMark({ colors, agentKind, badge: <WorkingIndicator style={style} colors={colors} surface="surface1" agentKind={agentKind} /> });
    case "clock":
      return ownerMark({ colors, agentKind, badge: <ClockBadge colors={colors} surface="surface1" /> });
    case "ring":
      return ownerMark({ colors, agentKind });
    default:
      // A session Orca can't place: a still dot, with no claim that it works.
      return <StillDot color={colors.foregroundMuted} label={label} size={14} />;
  }
}

function StatusIcon({
  colors,
  status,
  liveness,
  waiting,
  presence,
  agentKind,
}: {
  colors: Colors;
  status: TicketStatus;
  liveness: Liveness;
  waiting: boolean;
  // What the ticket's owner is doing, when it has one (#74).
  presence: AgentPresence | null;
  // The owner's brand, for the "Agent's own" working style (#103).
  agentKind?: string | null;
}) {
  if (waiting) return <StillDot color={colors.foregroundMuted} label={m.waiting} size={14} />;
  switch (status) {
    case "done":
      return <Icon name="Check" size={14} color={ticketStateColor(colors, "finished")} />;
    case "working": {
      // A live owner: only what it is doing here. Its own mark belongs on the
      // row's third line, beside where it works (#74, extra 3).
      if (presence && ownerHasMark(presence))
        return <OwnerState presence={presence} colors={colors} label={m.status[status]} agentKind={agentKind} />;
      // A session Orca has lost: the same plain dot (owner request), and its words say
      // the agent is unavailable.
      if (presence === "unavailable") {
        return <StillDot color={colors.foregroundMuted} label={agentActivityLabel(m, presence)} size={14} />;
      }
      // A session Orca cannot place says nothing about the agent, so it gets a
      // plain still dot: never an animation, and never "working" inferred
      // (extras 2 and 3; #74 fix round 1, I1).
      if (presence === "unknown") {
        return <StillDot color={colors.foregroundMuted} label={m.status[status]} size={14} />;
      }
      // No owner recorded at all: the run's own activity is all there is.
      return <WorkingIcon liveness={liveness} colors={colors} surface="surface1" size={14} />;
    }
    case "blocked":
      return <Icon name="Ban" size={14} color={ticketStateColor(colors, "blocked")} />;
    case "skipped":
      return <Icon name="CircleSlash" size={14} color={colors.foregroundMuted} />;
    default:
      // Every step still ahead gets the same dot; "Waits for" says which ones are held up.
      return <StillDot color={colors.foregroundMuted} label={m.waiting} size={14} />;
  }
}
