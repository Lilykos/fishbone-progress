// Orca (#50): browsing the runs this worktree already recorded. The selector
// lists a summary per run; one run opens read-only with its own tickets,
// questions and deliverables. Nothing here answers a question, opens a
// deliverable, or otherwise touches the current run: the only requests are
// `progress.runs` and `progress.run.get`, and the run being inspected is chosen
// by the user, so the panel's polls never replace it.
import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, openPage } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import React, { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import type { Activity, Deliverable } from "../shared/dashboard";
import {
  type Attachment,
  absolutePath,
  deliverableAttachment,
  followPageLink,
  isHostOpenable,
  isHtmlPage,
  isPreviewable,
  isPage,
  PageLink,
  pageLinkRef,
  pageTarget,
  useAttachmentOpener,
} from "./attachments";
import { StackedDialog } from "./dialog-stack";
import { galleryFiles } from "./preview";
import { ReviewState } from "./review";
import { getRun, listRuns, type RunFileState, type RunResult, type RunSummary } from "../shared/rpc";
import { errorText } from "./errors";
import { formatClientClock, formatClientMinutes } from "./i18n";
import { ProgressLanguageProvider, useProgressLanguage } from "./language";
import { PressScale } from "./motion";
import { CopyRecapButton } from "./recap";
import { PressableRow } from "./row";
import { SectionTitle } from "./section-title";
import { ShowMoreRow, usePaged } from "./show-more";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// A past run's list and dashboard change only when a new run starts, so they
// are read when opened instead of on a timer.
const RUNS_STALE_MS = 5_000;
const RUN_STALE_MS = 60_000;

const muted = (colors: Colors) => ({ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }) as const;

// The quiet row under the dashboard: earlier runs are still here, and the
// browser opens in a dialog so the current run stays the main view.
export function RunHistoryRow({
  colors,
  workspaceId,
  directory,
  currentStartedAt,
}: {
  colors: Colors;
  workspaceId: string;
  directory: string;
  currentStartedAt: string | null;
}) {
  const { messages: m } = useProgressLanguage();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4, marginHorizontal: 12, marginTop: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, flex: 1, minWidth: 180 }}>
        <View style={{ paddingTop: 2 }}>
          <Icon name="History" size={13} color={colors.foregroundMuted} />
        </View>
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.runsHint}</Text>
      </View>
      <PressScale
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed, hovered }) => ({
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: 4,
          backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
        })}
      >
        <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.browseRuns}</Text>
      </PressScale>
      <RunBrowser colors={colors} workspaceId={workspaceId} directory={directory} open={open} onClose={() => setOpen(false)} currentStartedAt={currentStartedAt} />
    </View>
  );
}

// The dialog: the run list, or the one run the user chose. The choice lives
// here and is cleared only when the dialog closes, so a poll of the current run
// cannot swap the run under the reader.
export function RunBrowser({
  colors,
  workspaceId,
  directory,
  open,
  onClose,
  currentStartedAt,
}: {
  colors: Colors;
  workspaceId: string;
  directory: string;
  open: boolean;
  onClose(): void;
  currentStartedAt: string | null;
}) {
  const { messages: m } = useProgressLanguage();
  const [chosen, setChosen] = useState<number | null>(null);
  // A deliverable of the shown run a reader opened: the same preview dialog the
  // live run uses, read from that run's own record.
  const [preview, setPreview] = useState<{ attachment: Attachment; group: Attachment[] } | null>(null);
  const list = useRpc(listRuns);
  const listed = useQuery({
    queryKey: ["progress", "runs", workspaceId, directory],
    queryFn: () => list({ workspaceId, workspaceDirectory: directory }),
    // Only the selector asks; an open run stays exactly as it was read.
    enabled: open && chosen === null,
    staleTime: RUNS_STALE_MS,
  });
  const load = useRpc(getRun);
  const detail = useQuery({
    queryKey: ["progress", "run", workspaceId, directory, chosen],
    queryFn: () => load({ workspaceId, workspaceDirectory: directory, runId: chosen! }),
    enabled: open && chosen !== null,
    staleTime: RUN_STALE_MS,
  });
  return (
    <>
      <Modal
        title={m.runsTitle}
        icon={<Icon name="History" size={16} color={colors.foregroundMuted} />}
        open={open}
        onOpenChange={(next) => {
          if (next) return;
          setChosen(null);
          setPreview(null);
          onClose();
        }}
      >
        <Modal.Content>
          <ProgressLanguageProvider>
            {chosen === null ? (
              <RunList
                colors={colors}
                runs={listed.data?.runs ?? []}
                truncated={listed.data?.truncated ?? false}
                isPending={listed.isPending}
                error={listed.error}
                currentStartedAt={currentStartedAt}
                onChoose={setChosen}
              />
            ) : (
              <RunDetail
                colors={colors}
                workspaceId={workspaceId}
                runId={chosen ?? 1}
                directory={directory}
                // #52: the recap says "archived" only for a run that is not the live one.
                historical={detail.data ? detail.data.run.startedAt !== currentStartedAt : true}
                result={detail.data ?? null}
                isPending={detail.isPending}
                error={detail.error}
                onOpenDeliverable={(attachment, group) => setPreview({ attachment, group })}
                onBack={() => {
                  setPreview(null);
                  setChosen(null);
                }}
              />
            )}
          </ProgressLanguageProvider>
        </Modal.Content>
      </Modal>
    {/* Over the browser, not inside it: its own layer, so closing it returns to
        the run the reader was on. */}
    {chosen === null ? null : (
      <StackedDialog
        colors={colors}
        root={preview ? { kind: "preview", attachment: preview.attachment, group: preview.group, fullScreen: false } : null}
        onClose={() => setPreview(null)}
        now={Date.now()}
        context={{ workspaceId, workspaceDirectory: directory, runId: chosen }}
      />
    )}
    </>
  );
}

// Every run, newest first: its title, when it started, how it ended, and how
// much of its work is still unfinished.
export function RunList({
  colors,
  runs,
  truncated,
  currentStartedAt,
  isPending = false,
  error = null,
  onChoose,
}: {
  colors: Colors;
  runs: RunSummary[];
  truncated: boolean;
  currentStartedAt: string | null;
  isPending?: boolean;
  error?: unknown;
  onChoose(runId: number): void;
}) {
  const { messages: m } = useProgressLanguage();
  return (
    <View style={{ gap: 2 }}>
      <Text style={muted(colors)}>{m.runsIntro}</Text>
      {isPending ? (
        <ActivityIndicator color={colors.foregroundMuted} accessibilityLabel={m.loading} style={{ alignSelf: "flex-start", padding: 8 }} />
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17, paddingHorizontal: 4 }}>
          {errorText(error, m.runsFailure)}
        </Text>
      ) : null}
      {!isPending && !error && runs.length === 0 ? (
        <Text style={{ ...muted(colors), paddingHorizontal: 4, paddingVertical: 6 }}>{m.noRuns}</Text>
      ) : null}
      {runs.map((run) => (
        <PressableRow
          key={run.id}
          colors={colors}
          accessibilityRole="button"
          accessibilityLabel={m.openItem(run.title)}
          onPress={() => onChoose(run.id)}
          style={{ gap: 2, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text numberOfLines={2} style={{ flex: 1, color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
              {run.title}
            </Text>
            {currentStartedAt && run.startedAt === currentStartedAt ? badge(colors, m.currentRun) : null}
          </View>
          <Text style={muted(colors)}>
            {formatClientClock(run.startedAt)}
            {m.listSeparator}
            {m.runTickets(run.unfinished, run.tickets, run.itemLabel)}
          </Text>
          <Text numberOfLines={2} style={{ color: run.finishedAt ? colors.foregroundMuted : colors.foreground, fontSize: 12, lineHeight: 17 }}>
            {run.finishedAt ? `${m.runOutcome}${m.colon}${run.outcome ?? ""}` : m.runUnfinishedLabel}
            {run.questions ? `${m.listSeparator}${m.questionCount(run.questions)}` : ""}
          </Text>
        </PressableRow>
      ))}
      {truncated ? <Text style={{ ...muted(colors), paddingHorizontal: 4, paddingVertical: 6 }}>{m.runsTruncated(runs.length)}</Text> : null}
    </View>
  );
}

// One earlier run, read-only. Its tickets, decisions and deliverables are
// drawn from that run's own dashboard, and a deliverable whose file is still
// there can be looked at with the same preview the live run uses — read from
// that run's record, so the recovered report is inspectable again. Nothing here
// writes to any run: the preview, the host open and the copy only read.
export function RunDetail({
  colors,
  workspaceId,
  runId,
  directory,
  historical,
  result,
  isPending,
  error,
  onOpenDeliverable,
  onBack,
}: {
  colors: Colors;
  // The workspace the run was recorded in: its attachments are what a report
  // recorded elsewhere was copied into.
  workspaceId: string;
  // The run being shown; its deliverable ids live in it, not in the live run.
  runId: number;
  // The workspace the run was recorded in, named in the copied recap (#52).
  directory: string;
  // Opens a deliverable of this run that is still there, with the files beside
  // it so the preview can step through them.
  onOpenDeliverable(attachment: Attachment, group: Attachment[]): void;
  // True when the run is not the live one, so its recap says it is archived.
  historical: boolean;
  result: RunResult | null;
  isPending: boolean;
  error: unknown;
  onBack(): void;
}) {
  const { messages: m } = useProgressLanguage();
  const run = result?.run;
  const dashboard = result?.dashboard;
  const files = result?.files ?? [];
  const questions = dashboard ? [...dashboard.questions.open, ...dashboard.questions.answered] : [];
  const opener = useAttachmentOpener({ workspaceId, workspaceDirectory: directory, runId });
  const present = (dashboard?.deliverables ?? [])
    .filter((deliverable) => files.find((entry) => entry.id === deliverable.id)?.state === "present")
    .map((deliverable) => deliverableAttachment(deliverable));
  // The live rows' behaviour, read from this run: a previewable file opens in
  // the preview dialog, a page in the panel's static page preview, and a
  // host-openable one goes to its app. A file that is gone offers nothing (#50).
  const openArchived = (attachment: Attachment) => {
    // An HTML page is read by this run's reference, so a report repaired into
    // the dashboard's attachments opens from its copy, not from the path the run
    // recorded (#112 review). A PDF opens in its own app from the same validated
    // copy, because the path it recorded may be outside the workspace. A phone
    // keeps the row's own link for an HTML page.
    if (isHtmlPage(attachment)) {
      const link = pageLinkRef(attachment);
      if (link && !followPageLink(link)) return;
      openPage(pageTarget(attachment, directory, runId));
      return;
    }
    if (isPage(attachment)) {
      void opener.openOnHost(attachment);
      return;
    }
    if (isPreviewable(attachment)) {
      onOpenDeliverable(attachment, galleryFiles(present));
      return;
    }
    if (isHostOpenable(attachment)) void opener.openOnHost(attachment);
  };
  return (
    <View style={{ gap: 8 }}>
      <PressScale
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed, hovered }) => ({
          alignSelf: "flex-start",
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 5,
          borderRadius: 6,
          backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
        })}
      >
        <Icon name="ArrowLeft" size={14} color={colors.foreground} />
        <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.allRuns}</Text>
      </PressScale>
      {isPending ? <ActivityIndicator color={colors.foregroundMuted} accessibilityLabel={m.loading} style={{ alignSelf: "flex-start", padding: 8 }} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17, paddingHorizontal: 4 }}>
          {errorText(error, m.runFailure)}
        </Text>
      ) : null}
      {run && dashboard ? (
        <View style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text accessibilityRole="header" style={{ flex: 1, color: colors.foreground, fontSize: 15, lineHeight: 21, fontWeight: "600" }}>
                {run.title}
              </Text>
              {badge(colors, m.readOnly)}
            </View>
            {run.subtitle ? <Text style={muted(colors)}>{run.subtitle}</Text> : null}
            <Text style={muted(colors)}>
              {m.runStarted(formatClientClock(run.startedAt))}
              {run.finishedAt ? `${m.listSeparator}${m.runFinished(formatClientClock(run.finishedAt))}` : ""}
            </Text>
            <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 18 }}>
              {run.finishedAt ? `${m.runOutcome}${m.colon}${run.outcome ?? ""}` : m.runUnfinishedLabel}
              {m.listSeparator}
              {m.runTickets(run.unfinished, run.tickets, run.itemLabel)}
            </Text>
            <Text style={muted(colors)}>{m.runReadOnlyNote}</Text>
            {/* #52: the recap of this archived run, copied for another agent. */}
            <View style={{ flexDirection: "row", paddingTop: 2 }}>
              <CopyRecapButton colors={colors} dashboard={dashboard} workspace={directory} historical={historical} files={files} />
            </View>
          </View>

          <Card colors={colors} icon="ListChecks" title={m.itemHeading(run.itemLabel)}>
            {result?.trimmed?.history ? (
              <Text style={{ ...muted(colors), paddingHorizontal: 10, paddingVertical: 6 }}>
                {m.runHistoryTrimmed(result.trimmed.history.shown, result.trimmed.history.total)}
              </Text>
            ) : null}
            {dashboard.tickets.length === 0 ? (
              <EmptyRow colors={colors} text={m.noItems(run.itemLabel)} />
            ) : (
              dashboard.tickets.map((ticket, index) => (
                <View key={ticket.id} style={rowStyle(colors, index)}>
                  <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18 }}>{ticket.title}</Text>
                  <Text style={muted(colors)}>
                    {m.status[ticket.status]}
                    {ticket.stage ? `${m.listSeparator}${m.stageLabel(ticket.stage)}` : ""}
                    {m.listSeparator}
                    {formatClientMinutes(ticket.estimateMin)}
                  </Text>
                  {ticket.note ? <Text style={muted(colors)}>{ticket.note}</Text> : null}
                </View>
              ))
            )}
          </Card>

          {questions.length ? (
            <Card colors={colors} icon="MessageCircleQuestion" title={m.questions}>
              {questions.map((question, index) => (
                <View key={question.id} style={rowStyle(colors, index)}>
                  <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>{question.title}</Text>
                  <Text style={muted(colors)}>{question.question}</Text>
                  {question.options.map((option) => (
                    <Text key={option.letter} style={muted(colors)}>
                      {`${option.letter}${m.colon}${option.label}`}
                      {option.letter === question.recommended ? `${m.listSeparator}${m.recommended}` : ""}
                    </Text>
                  ))}
                  {question.answer ? (
                    <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17 }}>
                      {m.answerRecorded}
                      {question.answer.choice}
                      {question.answer.words ? ` (“${question.answer.words}”)` : ""}
                    </Text>
                  ) : (
                    // Nobody can answer a closed run here, so it is a record, not a wait.
                    <Text style={muted(colors)}>{m.runNoAnswer}</Text>
                  )}
                </View>
              ))}
            </Card>
          ) : null}

          <Card colors={colors} icon="Package" title={m.deliverables}>
            {dashboard.deliverables.length === 0 ? (
              <EmptyRow colors={colors} text={m.noDeliverables} />
            ) : (
              dashboard.deliverables.map((deliverable, index) => {
                const file = files.find((entry) => entry.id === deliverable.id);
                return deliverableRow({ colors, m, deliverable, file, index, directory, onOpen: file?.state === "present" ? openArchived : undefined });
              })
            )}
          </Card>

          <Card colors={colors} icon="Activity" title={m.activity}>
            {dashboard.activity.length === 0 ? (
              <EmptyRow colors={colors} text={m.noActivity} />
            ) : (
              <ActivityRows colors={colors} activity={dashboard.activity} shownTotal={result?.activityTotal ?? dashboard.activity.length} />
            )}
          </Card>
        </View>
      ) : null}
    </View>
  );
}

// An archived deliverable shows where it was, says what happened when its file
// is gone or now leads outside the worktree, and opens what is still there.
function deliverableRow({
  colors,
  m,
  deliverable,
  file,
  index,
  directory,
  onOpen,
}: {
  colors: Colors;
  m: ReturnType<typeof useProgressLanguage>["messages"];
  deliverable: Deliverable;
  file: RunFileState | undefined;
  index: number;
  directory: string;
  onOpen?(attachment: Attachment): void;
}) {
  const attachment = deliverableAttachment(deliverable);
  const link = onOpen ? pageLinkRef(attachment) : null;
  const row = (
    <>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
        <View style={{ paddingTop: 2 }}>
          <Icon name={deliverable.url ? "Globe" : file?.folder ? "Folder" : "File"} size={13} color={colors.foregroundMuted} />
        </View>
        <Text style={{ flex: 1, color: colors.foreground, fontSize: 13, lineHeight: 18 }}>{deliverable.title}</Text>
      </View>
      {deliverable.path ? (
        <Text selectable style={muted(colors)}>
          {deliverable.path}
        </Text>
      ) : null}
      {deliverable.url ? (
        <Text selectable style={muted(colors)}>
          {deliverable.url}
        </Text>
      ) : null}
      {/* A file that moved or went away is the useful thing to say here. */}
      {file?.state === "missing" ? (
        <Text accessibilityRole="alert" style={{ color: colors.statusWarning, fontSize: 12, lineHeight: 17 }}>
          {m.runFileMissing(deliverable.path ?? "")}
        </Text>
      ) : null}
      {file?.state === "outside" ? (
        <Text accessibilityRole="alert" style={{ color: colors.statusWarning, fontSize: 12, lineHeight: 17 }}>
          {m.runFileOutside(deliverable.path ?? "")}
        </Text>
      ) : null}
      {/* #53: an old run keeps the review it was given, read-only. */}
      {deliverable.review ? <ReviewState colors={colors} review={deliverable.review} compact /> : null}
    </>
  );
  if (!onOpen) return <View key={deliverable.id} style={rowStyle(colors, index)}>{row}</View>;
  return (
    <View key={deliverable.id} style={rowStyle(colors, index)}>
      <PressableRow
        colors={colors}
        onSurface1
        accessibilityRole={deliverable.url ? "link" : "button"}
        accessibilityLabel={m.openItem(deliverable.title)}
        onPress={() => {
          if (link && !followPageLink(link)) return;
          onOpen(attachment);
        }}
        style={{ gap: 1 }}
      >
        {link ? <PageLink link={link} path={absolutePath(deliverable.path!, directory)} /> : null}
        {row}
      </PressableRow>
    </View>
  );
}

// Newest first, 10 at a time. A run with more updates than the reply carried
// says how many it has.
export function ActivityRows({ colors, activity, shownTotal }: { colors: Colors; activity: Activity[]; shownTotal: number }) {
  const { messages: m } = useProgressLanguage();
  const paged = usePaged(activity);
  return (
    <View>
      {shownTotal > activity.length ? <Text style={{ ...muted(colors), paddingHorizontal: 10, paddingVertical: 6 }}>{m.runActivityShown(activity.length, shownTotal)}</Text> : null}
      {paged.shown.map((entry, index) => (
        <View key={entry.id} style={rowStyle(colors, index)}>
          <Text selectable style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
            {entry.text}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, opacity: 0.8 }}>{formatClientClock(entry.at)}</Text>
        </View>
      ))}
      <ShowMoreRow colors={colors} total={activity.length} paged={paged} />
    </View>
  );
}

function rowStyle(colors: Colors, index: number) {
  return { gap: 1, paddingHorizontal: 10, paddingVertical: 7, borderTopWidth: index ? 1 : 0, borderTopColor: colors.border } as const;
}

function badge(colors: Colors, label: string) {
  return (
    <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.surface2 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

// A titled block inside the dialog, styled like the dashboard's cards.

function Card({ colors, icon, title, children }: { colors: Colors; icon: string; title: string; children: React.ReactNode }) {
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 6, overflow: "hidden" }}>
      <SectionTitle colors={colors} icon={icon} title={title} style={{ borderBottomWidth: 1, borderBottomColor: colors.border }} />
      {children}
    </View>
  );
}

function EmptyRow({ colors, text }: { colors: Colors; text: string }) {
  return <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: 10, paddingVertical: 8 }}>{text}</Text>;
}
