import { type PluginWorkspacePanelProps, useAgentQueries, useRpc, useWorkspace } from "@getpaseo/plugin/client";
import { Announcer, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { SetupChecklist } from "./launcher";
import { WhatsNewBanner } from "./whats-new";
import { HistoryDialog, useHistorySave } from "./history";
import { copyRecap } from "./recap";
import { Dropdown, type DropdownItem } from "./dropdown";
import { RunBrowser } from "./run-browser";
import { QuestionsSection } from "./questions";
import { WorkingIcon } from "./spinner";
import { ownerPresence, ownerRunState } from "./agent-mark";
import { IconSwap, Presence, StaggerRoot } from "./motion";
import { ProgressBar } from "./progress-bar-view";
import { SectionTitle } from "./section-title";
import { NeedsYouSection } from "./needs-you";
import { BrandHeader, ErrorCallout, LoadingSkeleton } from "./brand-header";
import { DatedLine, RunIdentity, RunStarted } from "./run-identity";
import { BrandLockup } from "./wordmark";
import { headerSurface, raised, stateInk, stateRing, stateTint } from "./surfaces";
import { unbroken, When } from "./when";
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { livenessOf, statusLineState, type Dashboard, type FileIssue, type HeadlinePart } from "../shared/dashboard";
import { ownerKey, type AgentOwnerLookup } from "../adapter/client-core";
import { minutesSince } from "../shared/format";
import { clientHeadline, formatClientMinutes, messages as m } from "./i18n";
import { markPanelOpened } from "../shared/rpc";
import { useDashboard } from "./dashboard-query";
import { TicketDialogs } from "./ticket-dialog";
import { labelColor } from "./ticket-colors";
import { useTicketView } from "./ticket-filter";
import { TicketSearch } from "./ticket-filters";
import { notePanelOpened } from "./panel-opened";
import { NARROW_MAX, NarrowProvider, TIGHT_MAX, TightProvider } from "./narrow";
import { errorText } from "./errors";
import { ITEM_LABEL } from "../shared/task.ts";
import { EmptyState } from "./empty-state";
import { StatusLine } from "./status-line";
import { StuckSection } from "./stuck-section";
import { TicketList } from "./ticket-row";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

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
// Exported for tests.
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
  const states = owners.map((owner, index) => ownerRunState(ownerPresence(ownerKey(ownerLookups[index]!), owner)));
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
          {/* The lockup (the logo, the fishbone wordmark and the gear), then the run's title and the
              workspace's name on the line below it (owner-approved wordmark). */}
          <View style={{ gap: 6, zIndex: 3 }}>
            <BrandLockup colors={colors} gear={gear} heading={!dashboard.run?.title?.trim()} />
            {/* #55: where this run is worked, once, after its title. */}
            <RunIdentity colors={colors} title={dashboard.run?.title ?? null} workspace={place} />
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
