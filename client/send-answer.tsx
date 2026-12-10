// Added for Orca: answering in the panel (#47). One primary action records the
// user's choice in the worktree's log, then asks the worker to type it into the
// terminal of the agent that asked. The panel only names the question and the
// choice; the worker builds the reply from the log.
//
// Three things are kept apart, because only the last one means the agent acted:
// the answer is saved, Orca accepted the text for the terminal, and the agent
// recorded the answer itself with `fishbone-progress question answer`. A closed
// asking agent is explained rather than replaced by another terminal.
//
// #54: most agents in Orca are native chats, and a chat has no terminal (and no
// Orca plugin route that puts text in one). A chat's answer is still saved
// durably, is never claimed as delivered, and its reply is offered as copy — the
// panel says that plainly instead of hiding or disabling the action.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orcaFrame, type PluginTheme } from "@getpaseo/plugin/client";
import { copyText, Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Text, View } from "react-native";
import type { Question } from "../shared/dashboard";
import { answerReply, type AnswerUnavailable } from "../adapter/client-core";
import { MAX_ANSWER_CHARS } from "../shared/events";
import { messages as m } from "./i18n";
import { PressScale } from "./motion";
import { useOrcaWorkspaceId } from "./orca-workspace";
import { When } from "./when";
import { raised, stateInk } from "./surfaces";

type Colors = PluginTheme["colors"];

// Why the answer can't be typed into a terminal, as the worker explains it.
export type { AnswerUnavailable };
type Target = { available: true; terminalId: string; title: string | null } | { available: false; reason: AnswerUnavailable };

type RecordResult =
  | { state: "recorded"; answer: { choice: string; source: "panel" } }
  | { state: "unchanged" }
  | { state: "conflict"; recorded: { choice: string; source: "panel" | "agent" } }
  | { state: "invalid"; message: string };

type DeliveryResult =
  | { state: "accepted" }
  | { state: "already" }
  // Another panel (or the popover) is typing this answer right now.
  | { state: "in_progress" }
  | { state: "failed"; reason: string }
  | { state: "unavailable"; reason: AnswerUnavailable };

// #164: Orca refused to type into a terminal outside the focused workspace. The
// answer is still saved, so this is shown as its own line, not as a failure.
const refusedOutsideFocus = (delivery: DeliveryResult | null | undefined) => delivery?.state === "unavailable" && delivery.reason === "outside_focus";

type AnswerFlowProps = {
  question: Question;
  colors: Colors;
  // The letter the user picked, or their own words, held by the question's detail.
  selected: string | null;
  text: string;
  onText(value: string): void;
  // The user asked to change an answer they recorded, before the agent confirmed it.
  changing: boolean;
  onChanging(value: boolean): void;
  button?: { rest: string; pressed: string };
};

// Outside Orca (upstream's tests, the status bar popover) there is no workspace
// to record into, so this draws nothing.
export function AnswerFlow(props: AnswerFlowProps) {
  const workspaceId = useOrcaWorkspaceId();
  return workspaceId ? <AnswerFlowIn {...props} workspaceId={workspaceId} /> : null;
}

function AnswerFlowIn({ question, colors, selected, text, onText, changing, onChanging, button = { rest: colors.surface1, pressed: colors.surface2 }, workspaceId }: AnswerFlowProps & { workspaceId: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  // Which half of the request is running, so the panel never says "recording"
  // while it is typing.
  const [stage, setStage] = useState<"idle" | "recording" | "delivering">("idle");
  const [accepted, setAccepted] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The last send was refused because its terminal is in another workspace (#164).
  const [refused, setRefused] = useState(false);
  const [conflict, setConflict] = useState<{ wanted: string; recorded: string } | null>(null);
  const target = useQuery({
    queryKey: ["adapter", "answer-target", workspaceId, question.id],
    queryFn: async () => (await orcaFrame().plugin.request("adapter.answer-target", { workspaceId, questionId: question.id })) as Target,
    refetchInterval: 5_000,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["progress", "dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["adapter", "answer-target", workspaceId, question.id] });
  };
  const deliver = useMutation({
    mutationFn: async () => (await orcaFrame().plugin.request("adapter.deliver-answer", { workspaceId, questionId: question.id })) as DeliveryResult,
    onSuccess: (result) => {
      setProblem(result.state === "failed" ? result.reason : null);
      setRefused(refusedOutsideFocus(result));
      if (result.state === "accepted" || result.state === "already") setAccepted(true);
      refresh();
    },
    onError: () => setProblem(m.answerDeliveryUnknown),
  });
  const record = useMutation({
    mutationFn: async (replace: boolean) => {
      const draft = selected ? { option: selected } : { text: text.trim() };
      setStage("recording");
      const recorded = (await orcaFrame().plugin.request("adapter.record-answer", {
        workspaceId,
        questionId: question.id,
        ...draft,
        // A recorded answer is only ever replaced by the user's own second, deliberate action.
        ...(replace || question.answer ? { replace: true } : {}),
      })) as RecordResult;
      // Saved first, then typed: a crash in between leaves the answer recorded.
      if (recorded.state !== "recorded" || !target.data?.available) return { recorded, delivery: null };
      setStage("delivering");
      // The record is already durable: a reject here is a delivery failure, never
      // "nothing was saved" (the #150 review).
      let delivery: DeliveryResult;
      try {
        delivery = (await orcaFrame().plugin.request("adapter.deliver-answer", { workspaceId, questionId: question.id })) as DeliveryResult;
      } catch {
        delivery = { state: "failed", reason: m.answerDeliveryUnknown };
      }
      return { recorded, delivery };
    },
    onSuccess: ({ recorded, delivery }) => {
      setStage("idle");
      setRefused(refusedOutsideFocus(delivery));
      if (recorded.state === "invalid") toast.error(recorded.message);
      if (recorded.state === "conflict") setConflict({ wanted: selected ?? text.trim(), recorded: recorded.recorded.choice });
      if (recorded.state === "recorded") {
        setConflict(null);
        setProblem(null);
        toast.show(m.answerSavedToast(question.id, recorded.answer.choice), { variant: "success" });
      }
      if (delivery && (delivery.state === "accepted" || delivery.state === "already")) setAccepted(true);
      if (delivery?.state === "failed") setProblem(delivery.reason);
      refresh();
    },
    onError: () => {
      setStage("idle");
      toast.error(m.answerFailure);
    },
  });

  const busy = record.isPending;
  const answer = question.answer;
  // Nothing supported can type this answer anywhere: the asking agent is a native
  // chat, this Orca has no plugin route that types into a terminal at all, or the
  // agent found isn't confirmed to be the one that asked (#54, fix 3). Either way
  // the answer is saved here and copied by the user, so the chat wording is kept
  // apart from the neutral one.
  const chatOnly = target.data?.available === false && target.data.reason === "chat_unsupported";
  // A lookup that itself failed says nothing about where the agent runs, so the
  // saved answer is offered to copy rather than stranded with a dead button.
  const targetUnknown = target.isError;
  const copyOnly =
    targetUnknown ||
    (target.data?.available === false &&
      (target.data.reason === "chat_unsupported" || target.data.reason === "no_host_route" || target.data.reason === "unconfirmed"));
  const copyAnswer = async () => {
    if (!answer) return;
    try {
      await copyText(answerReply(question, answer.choice));
      toast.show(m.copiedChoice(question.id, answer.choice), { variant: "success" });
    } catch {
      toast.error(m.copyFailure);
    }
  };
  if (answer && !changing) {
    const delivery = accepted ? { state: "accepted" as const } : answer.delivery;
    // An answer the agent recorded needs no delivery line: the summary says it.
    if (answer.source !== "panel" && !delivery) return null;
    const failed = delivery?.state === "failed" ? delivery.reason : problem;
    // Why the saved answer can't be typed anywhere, in the words for that reason.
    const unavailable = targetUnknown
      ? m.answerTargetUnknown
      : !delivery && target.data && !target.data.available
        ? chatOnly
          ? `${m.answerNoTarget.chat_unsupported} ${m.answerChatNoSend}`
          : `${m.answerNoTarget[target.data.reason]} ${m.answerCopyInstead}`
        : null;
    return (
      <View style={{ gap: 4 }}>
        <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17 }}>
          {delivery?.state === "accepted" ? m.answerDelivered : stage === "delivering" ? m.answerDelivering : failed ? m.answerDeliverFailed(failed) : m.answerSaved}
          {chatOnly || delivery?.state === "accepted" || stage === "delivering" || failed ? null : (
            <Text style={{ color: colors.foregroundMuted }}>{` ${m.answerNotDelivered}`}</Text>
          )}
        </Text>
        {answer.acknowledgedAt ? (
          <Text style={{ color: stateInk(colors.statusSuccess, colors), fontSize: 12, lineHeight: 17 }}>
            {m.answerAcknowledged}
            <When colors={colors} iso={answer.acknowledgedAt} now={Date.now()} />
          </Text>
        ) : delivery?.state === "accepted" ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.answerWaitingForAgent}</Text>
        ) : null}
        {refused ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{`${m.answerNoTarget.outside_focus} ${m.answerOpenWorkspace}`}</Text>
        ) : unavailable ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{unavailable}</Text>
        ) : null}
        {/* #303: each chip's transparent outer padding (9-11px) makes its target 44px tall around the unchanged tinted box inside. */}
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          {copyOnly || refused ? (
            <PressScale
              accessibilityRole="button"
              onPress={() => void copyAnswer()}
              hitSlop={4}
              outerStyle={{ paddingVertical: 10 }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 4,
                ...raised(colors),
                backgroundColor: pressed ? button.pressed : button.rest,
              })}
            >
              <Icon name="Copy" size={12} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16 }}>{m.answerCopy}</Text>
            </PressScale>
          ) : null}
          {copyOnly || delivery?.state === "accepted" ? null : (
            <PressScale
              accessibilityRole="button"
              disabled={deliver.isPending || !target.data?.available}
              onPress={() => deliver.mutate()}
              hitSlop={4}
              outerStyle={{ paddingVertical: 11 }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingLeft: 6,
                paddingRight: 8,
                paddingVertical: 3,
                borderRadius: 4,
                ...raised(colors),
                backgroundColor: pressed ? button.pressed : button.rest,
                opacity: deliver.isPending || !target.data?.available ? 0.7 : 1,
              })}
            >
              <Icon name="Terminal" size={12} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16 }}>{deliver.isPending ? m.answerDelivering : delivery ? m.answerRetry : m.answerDeliver}</Text>
            </PressScale>
          )}
          {/* The user's own answer, not one the agent recorded, and only until the agent confirmed it. */}
          {answer.source === "panel" && !answer.acknowledgedAt ? (
            <PressScale
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onChanging(true)}
              hitSlop={4}
              outerStyle={{ paddingVertical: 10 }}
              style={({ pressed }) => ({
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 4,
                ...raised(colors),
                backgroundColor: pressed ? button.pressed : button.rest,
              })}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16 }}>{m.answerChange}</Text>
            </PressScale>
          ) : null}
        </View>
      </View>
    );
  }

  const canRecord = Boolean(selected || text.trim());
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.answerOther}</Text>
        <TextInput
          value={text}
          onChangeText={onText}
          maxLength={MAX_ANSWER_CHARS}
          multiline={false}
          accessibilityLabel={m.answerYourOwn}
          placeholder={m.answerPlaceholder}
          placeholderTextColor={colors.foregroundMuted}
          style={{
            color: colors.foreground,
            fontSize: 13,
            lineHeight: 18,
            paddingHorizontal: 8,
            paddingVertical: 6,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
          }}
        />
      </View>
      {conflict ? (
        <View style={{ gap: 4 }}>
          <Text style={{ color: stateInk(colors.statusDanger, colors), fontSize: 12, lineHeight: 17 }}>{m.answerConflict(question.id, conflict.recorded)}</Text>
          <PressScale
            accessibilityRole="button"
            disabled={busy}
            onPress={() => record.mutate(true)}
            hitSlop={4}
            outerStyle={{ paddingVertical: 10 }}
            style={({ pressed }) => ({
              alignSelf: "flex-start",
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 4,
              ...raised(colors),
              backgroundColor: pressed ? button.pressed : button.rest,
            })}
          >
            <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16 }}>{m.answerReplace(conflict.wanted)}</Text>
          </PressScale>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <PressScale
          accessibilityRole="button"
          disabled={!canRecord || busy}
          onPress={() => record.mutate(false)}
          hitSlop={4}
          outerStyle={{ paddingVertical: 9 }}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: pressed ? colors.accent : canRecord && !busy ? colors.accent : colors.surface2,
            opacity: canRecord && !busy ? 1 : 0.6,
          })}
        >
          <Icon name="Check" size={12} color={colors.accentForeground} />
          <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>
            {busy ? (stage === "delivering" ? m.answerDelivering : m.recordingAnswer) : m.recordAnswer}
          </Text>
        </PressScale>
        {changing ? (
          <PressScale
            accessibilityRole="button"
            onPress={() => onChanging(false)}
            hitSlop={4}
            outerStyle={{ paddingVertical: 10 }}
            style={({ pressed }) => ({ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, backgroundColor: pressed ? button.pressed : "transparent" })}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{m.cancel}</Text>
          </PressScale>
        ) : null}
        {target.data && !target.data.available ? (
          <Text style={{ flex: 1, minWidth: 120, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
            {m.answerNoTarget[target.data.reason]}{chatOnly ? ` ${m.answerChatNoSend}` : ` ${m.answerCopyInstead}`}
          </Text>
        ) : target.data?.available ? (
          <Text style={{ flex: 1, minWidth: 120, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
            {m.answerTarget(target.data.title ?? m.agent)}
          </Text>
        ) : null}
      </View>
      {problem ? <Text style={{ color: stateInk(colors.statusDanger, colors), fontSize: 12, lineHeight: 17 }}>{m.answerDeliverFailed(problem)}</Text> : null}
    </View>
  );
}
