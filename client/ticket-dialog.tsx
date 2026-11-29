import { type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Dashboard, type Liveness, type Ticket, ticketTime } from "../shared/dashboard";
import { formatClientMinutes, formatClientTimeOfDay, timelineLabel, messages as m } from "./i18n";
import { type Link, ticketStory, type TimelineStep } from "../shared/ticket-story";
import { type Attachment, AttachmentList, deliverableAttachment, ticketSourceAttachment } from "./attachments";
import type { AgentOwnerLookup } from "../adapter/client-core";
import { ownerHasMark, useOwnerPresence } from "./agent-mark";
import { StackedDialog } from "./dialog-stack";
import { githubSource, showWorkspace, useOwnerPlace, worktreeName } from "./ticket-origin";
import { IconSwap } from "./motion";
import { QuestionState } from "./questions";
import { PressableRow } from "./row";
import { type TabEntry, TabPanel, TabStrip } from "./tabs";
import { ticketLines, ticketMarkKey, TicketStatusIcon } from "./ticket-lines";
import { ReviewControls } from "./review";
import { ITEM_LABEL } from "../shared/task.ts";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type AttachmentContext = { workspaceId: string; workspaceDirectory: string; runId?: number; navigation?: PluginWorkspacePanelProps["navigation"] };

// A ticket's story, opened from its row: its header repeats the row's own two lines
// (without the source, which the Issue button carries), then its latest note, its
// facts, and its activity. Its questions and previews open in the same dialog (see StackedDialog).
export function TicketDialogs({
  colors,
  dashboard,
  openId,
  setOpenId,
  now,
  liveness,
  compact,
  context,
}: {
  colors: Colors;
  dashboard: Dashboard;
  openId: string | null;
  setOpenId(id: string | null): void;
  now: number;
  liveness: Liveness;
  compact: boolean;
  context: AttachmentContext;
}) {
  return (
    <StackedDialog
      colors={colors}
      root={openId ? { kind: "ticket", id: openId } : null}
      onClose={() => setOpenId(null)}
      questions={[...dashboard.questions.open, ...dashboard.questions.answered]}
      dashboard={dashboard}
      now={now}
      liveness={liveness}
      compact={compact}
      context={context}
    />
  );
}

export function TicketStoryView({
  colors,
  dashboard,
  ticket,
  now,
  liveness,
  compact,
  context,
  onOpenAttachment,
  onOpenQuestion,
  onOpenAgent,
  onLeave,
}: {
  colors: Colors;
  dashboard: Dashboard;
  ticket: Ticket;
  now: number;
  liveness: Liveness;
  // Paseo's phone-sized layout.
  compact: boolean;
  context: AttachmentContext;
  onOpenAttachment(attachment: Attachment, group: Attachment[]): void;
  onOpenQuestion(id: string): void;
  // Undefined where Paseo can't navigate to an agent. The owner names its session, or its terminal for a terminal claim (#168).
  onOpenAgent?(owner: AgentOwnerLookup): void;
  // Closes the dialog, for a press that opens something outside it.
  onLeave?(): void;
}) {
  const story = ticketStory(
    ticket,
    {
      deliverables: dashboard.deliverables,
      questions: [...dashboard.questions.open, ...dashboard.questions.answered].sort((a, b) => Date.parse(a.askedAt) - Date.parse(b.askedAt)),
      activity: [...dashboard.activity].reverse(),
    },
    now,
  );
  const byTime = [...story.questions, ...story.activity].some((item) => item.link === "by-time");
  const source = ticketSourceAttachment(ticket);
  const place = useOwnerPlace(ticket);
  // The owner's live state, read the way the row reads it, so the header's lines
  // and mark are the row's own (#74, #181).
  const owner = useOwnerPresence(ticket.owner);
  // Who is on the ticket: its claimed owner where there is one, else whoever
  // last wrote it (#74, #48).
  const who = ticket.owner ?? (ticket.agentId ? { agentId: ticket.agentId } : undefined);
  const reporting = dashboard.reporting.find((gap) => gap.ticketId === ticket.id);
  const lines = ticketLines({
    colors,
    ticket,
    now,
    reporting,
    ownRoot: context.workspaceDirectory,
    presence: owner.presence,
    snapshot: owner.snapshot,
    place,
    large: true,
    omitSource: true,
    onOpenChat:
      onOpenAgent && who
        ? () => onOpenAgent(who)
        : place?.id && onLeave
          ? () => {
              // The workspace opens with the dialog out of the way, as the chat press does (#184 review).
              onLeave();
              void showWorkspace(place.id!);
            }
          : undefined,
  });
  // Activity: the story's steps (each status or stage change), with the notes
  // logged while each one was current (the activity feed and the ticket's own
  // notes), grouped under it, newest first.
  const steps = story.timeline;
  // A note that is only a worktree's name (a "main" an older workflow asked workers to
  // write) says nothing here: it is left out of the list and never quoted (#185 review).
  const workspaceNames = [
    place?.name,
    place ? worktreeName(place.path) : undefined,
    ticket.owner?.path ? worktreeName(ticket.owner.path) : undefined,
    worktreeName(context.workspaceDirectory),
  ].flatMap((name) => (name?.trim() ? [name.trim().toLowerCase()] : []));
  const nameOnly = (text: string) => workspaceNames.includes(text.trim().toLowerCase());
  const notes: Array<{ at: string; text: string; link?: Link }> = [
    ...story.activity.map((entry) => ({ at: entry.at, text: entry.text, link: entry.link })),
    ...ticket.history.flatMap((change) => (change.note && !nameOnly(change.note) ? [{ at: change.at, text: change.note }] : [])),
  ];
  const under = new Map<number, typeof notes>();
  for (const note of notes) {
    const index = stepIndexAt(steps, note.at);
    under.set(index, [...(under.get(index) ?? []), note]);
  }
  const lastIndex = steps.length - 1;
  const chat = owner.snapshot?.title || null;
  // The facts under the header: when the task first started working, its estimate, and once done
  // what it took (the row's own active time). A cell with nothing to say is left out.
  const started = ticket.history.find((change) => change.status === "working")?.at ?? ticket.workingSince;
  const tookMin = ticket.status === "done" ? ticketTime(ticket, now).activeMin : null;
  const cells: Array<{ label: string; value: string }> = [
    ...(started ? [{ label: m.factStarted, value: formatClientTimeOfDay(started, now) }] : []),
    ...(ticket.estimateMin > 0 ? [{ label: m.factEstimate, value: formatClientMinutes(ticket.estimateMin) }] : []),
    ...(tookMin !== null ? [{ label: m.factTook, value: tookMin < 1 ? m.zeroMinutes : formatClientMinutes(tookMin) }] : []),
  ];
  const github = source ? githubSource(source) : null;
  const activityNotes = (index: number) => [...(under.get(index) ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const activityContent = (
    <View testID="activity-list" style={{ gap: 2 }}>
      {steps.length
        ? steps
            .map((_, index) => index)
            .reverse()
            .map((index) => {
              const step = steps[index];
              const current = index === lastIndex;
              const waiting = current && Boolean(ticket.waitingFor);
              // The current step names the chat that holds the ticket, as the row's does.
              const detail = current && step.status === "working" && chat ? m.claimedBy(chat) : null;
              return (
                <View key={`${step.at}-${index}`}>
                  <View testID="activity-step" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: stepDot(colors, step, waiting) }} />
                    <Text testID="activity-label" style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
                      {step.label.kind === "stage" ? step.label.stage : timelineLabel(m, step.label)}
                    </Text>
                    {detail ? (
                      <Text numberOfLines={1} style={{ flexShrink: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
                        {detail}
                      </Text>
                    ) : null}
                    <View style={{ flex: 1 }} />
                    <Text numberOfLines={1} style={{ flexShrink: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontVariant: ["tabular-nums"] }}>
                      {formatClientTimeOfDay(step.at, now)}
                    </Text>
                  </View>
                  {activityNotes(index).length ? (
                    <View style={{ marginLeft: 3, paddingLeft: 13, paddingBottom: 4, borderLeftWidth: 1, borderLeftColor: colors.border }}>
                      {activityNotes(index).map((note, noteIndex) => (
                        <ActivityNote key={`${note.at}-${noteIndex}`} colors={colors} note={note} now={now} />
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })
        : notes
            .slice()
            .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
            .map((note, noteIndex) => <ActivityNote key={`${note.at}-${noteIndex}`} colors={colors} note={note} now={now} />)}
    </View>
  );
  // Only tabs with something in them. Activity leads, then Deliverables and Questions.
  const tabs: Array<TabEntry<StoryTab> & { content: React.ReactNode }> = [
    ...(steps.length || notes.length
      ? [{ id: "activity" as const, label: m.activity, icon: "Activity", count: notes.length || undefined, content: activityContent }]
      : []),
    ...(story.deliverables.length
      ? [
          {
            id: "deliverables" as const,
            label: m.deliverables,
            icon: "Package",
            count: story.deliverables.length,
            // Each deliverable's review sits under the list (#53): the panel's own
            // Deliverables card is gone, so this is where the owner reviews them.
            content: (
              <View style={{ gap: 8 }}>
                <AttachmentList
                  colors={colors}
                  attachments={story.deliverables.map(deliverableAttachment)}
                  root={context.workspaceDirectory}
                  onOpen={onOpenAttachment}
                />
                {story.deliverables.map((deliverable) => (
                  <ReviewControls
                    key={deliverable.id}
                    colors={colors}
                    workspaceId={context.workspaceId}
                    deliverableId={deliverable.id}
                    title={deliverable.title}
                    addedAt={deliverable.addedAt}
                    review={deliverable.review}
                  />
                ))}
              </View>
            ),
          },
        ]
      : []),
    ...(story.questions.length
      ? [
          {
            id: "questions" as const,
            label: m.questions,
            icon: "MessageCircleQuestion",
            count: story.questions.length,
            content: (
              <View>
                {story.questions.map((question) => {
                  const chosen = question.answer ? question.options.find((option) => option.letter === question.answer!.choice) : undefined;
                  return (
                    <PressableRow
                      key={question.id}
                      colors={colors}
                      onSurface1
                      accessibilityRole="button"
                      accessibilityLabel={m.openItem(question.id)}
                      onPress={() => onOpenQuestion(question.id)}
                      style={{ flexDirection: "row", gap: 8, paddingVertical: 4, paddingHorizontal: 4, marginHorizontal: -4, borderRadius: 4 }}
                    >
                      <Text
                        style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"], minWidth: 30 }}
                      >
                        {question.id}
                      </Text>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18 }}>
                          {question.title}
                          <LinkNote colors={colors} link={question.link} />
                        </Text>
                        {question.answer ? (
                          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
                            {m.answered} <Text style={{ color: colors.statusSuccess, fontWeight: "600" }}>{question.answer.choice}</Text>
                            {chosen ? <Text style={{ color: colors.foreground }}>: {chosen.label}</Text> : null}
                          </Text>
                        ) : (
                          <QuestionState colors={colors} question={question} />
                        )}
                      </View>
                      <View style={{ paddingTop: 2 }}>
                        <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} />
                      </View>
                    </PressableRow>
                  );
                })}
              </View>
            ),
          },
        ]
      : []),
  ];
  const tabKey = `${context.workspaceId}:${ticket.id}`;
  const [chosen, setChosen] = useState<StoryTab | undefined>(() => storyTabs.get(tabKey));
  const current = tabs.find((entry) => entry.id === chosen) ?? tabs[0];
  const choose = (id: StoryTab) => {
    storyTabs.set(tabKey, id);
    setChosen(id);
  };
  return (
    <View style={{ gap: 16 }}>
      {/* The header: the owner's mark, and the row's own two lines beside it. */}
      <View testID="ticket-dialog-header" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}>
          <IconSwap swapKey={ticketMarkKey(ticket, owner.presence, liveness)} size={20}>
            <TicketStatusIcon
              colors={colors}
              status={ticket.status}
              liveness={liveness}
              waiting={Boolean(ticket.waitingFor)}
              presence={owner.presence}
              agentKind={ownerHasMark(owner.presence) ? owner.snapshot?.agent : null}
              size={20}
            />
          </IconSwap>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          {lines.line2}
          {lines.line3}
        </View>
      </View>

      {cells.length || github ? (
        <View testID="ticket-dialog-facts" style={{ flexDirection: "row", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
          {cells.map((cell) => (
            <View key={cell.label} style={{ gap: 1 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 15 }}>{cell.label}</Text>
              <Text style={{ color: colors.foreground, fontSize: 12.5, lineHeight: 18, fontWeight: "500" }}>{cell.value}</Text>
            </View>
          ))}
          {source && github ? (
            // Opens the source the way the row's link does; the press never reaches the ticket.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={github.kind === "pull" ? m.openPullOnGitHub(github.number) : m.openIssueOnGitHub(github.number)}
              hitSlop={4}
              onPress={() => onOpenAttachment(source, [source])}
              style={{ marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 5, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7 }}
            >
              <Icon name="Github" size={13} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17 }}>{github.kind === "pull" ? m.pullButton(github.number) : m.issueButton(github.number)}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {current ? (
        <View style={{ gap: 12 }}>
          {tabs.length > 1 ? (
            <>
              <TabStrip
                colors={colors}
                tabs={tabs}
                selected={current.id}
                onSelect={choose}
                overflow={compact ? "scroll" : "fit"}
                idBase={`ticket-${ticket.id}-story`}
              />
              <TabPanel idBase={`ticket-${ticket.id}-story`} selected={current.id}>
                {current.content}
              </TabPanel>
            </>
          ) : (
            current.content
          )}
        </View>
      ) : null}

      {byTime && (current.id === "activity" || current.id === "questions") ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.byTimeHint(ticket.id, ITEM_LABEL)}</Text>
      ) : null}
    </View>
  );
}

type StoryTab = "activity" | "deliverables" | "questions";
// The tab chosen per ticket, kept for the app session, so coming back from a
// preview or reopening the ticket shows the same one.
const storyTabs = new Map<string, StoryTab>();

// The step a note belongs to: the last step that began at or before it (so a note
// logged at a handoff belongs to the step that just started). Before the first step, the first.
function stepIndexAt(steps: TimelineStep[], iso: string): number {
  const when = Date.parse(iso);
  let index = 0;
  steps.forEach((step, position) => {
    if (Date.parse(step.at) <= when) index = position;
  });
  return index;
}

// The status dot of a step: done is success, a live step is the accent, and anything
// not started, skipped or held back for another ticket is muted.
function stepDot(colors: Colors, step: TimelineStep, waiting: boolean): string {
  if (waiting) return colors.foregroundMuted;
  switch (step.status) {
    case "done":
      return colors.statusSuccess;
    case "working":
      return colors.accent;
    case "blocked":
      return colors.statusDanger;
    default:
      return colors.foregroundMuted;
  }
}

// Owner request: a note longer than this many words folds behind More.
const NOTE_WORDS = 30;

function ActivityNote({ colors, note, now }: { colors: Colors; note: { at: string; text: string; link?: Link }; now: number }) {
  const words = note.text.trim().split(/\s+/);
  const long = words.length > NOTE_WORDS;
  const [open, setOpen] = useState(false);
  const shown = long && !open ? `${words.slice(0, NOTE_WORDS).join(" ")}…` : note.text;
  return (
    <View testID="activity-note" style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 2 }}>
      <Text testID="activity-text" style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12.5, lineHeight: 18 }}>
        {shown}
        <LinkNote colors={colors} link={note.link} />
        {long ? " " : null}
        {long ? (
          <Text
            accessibilityRole="button"
            onPress={() => setOpen(!open)}
            // A nested press has no key handler of its own on the web: Enter and Space toggle it (#186 review).
            {...({
              onKeyDown: (event: { key: string; preventDefault(): void }) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setOpen(!open);
                }
              },
            } as object)}
            style={{ color: colors.foreground, fontWeight: "600" }}
          >
            {open ? m.noteLess : m.noteMore}
          </Text>
        ) : null}
      </Text>
      <Text numberOfLines={1} style={{ flexShrink: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 18, fontVariant: ["tabular-nums"] }}>
        {formatClientTimeOfDay(note.at, now)}
      </Text>
    </View>
  );
}

function LinkNote({ colors, link }: { colors: Colors; link?: Link }) {
  return link === "by-time" ? <Text style={{ color: colors.foregroundMuted, opacity: 0.7 }}>{m.byTime}</Text> : null;
}
