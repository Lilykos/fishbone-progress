// The owner's review of what an agent produced (#53). Completion and acceptance
// are different things, so a deliverable is Ready to review until the owner says
// otherwise; the panel only names the deliverable and the verdict, and the worker
// records it. Recording a review never messages or starts an agent and never
// completes a ticket: it is the owner's own record, not work.
import { type PluginWorkspacePanelProps, orcaFrame } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { DeliverableReview } from "../shared/dashboard";
import { MAX_REVIEW_COMMENT_CHARS, type ReviewState as ReviewStateName } from "../shared/events";
import type { ReviewReply } from "../shared/rpc";
import { errorText } from "./errors";
import { messages as m } from "./i18n";
import type { ProgressMessages } from "./messages";
import { PressScale } from "./motion";
import { raised, tint, stateInk } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// What a state is called, in the reader's words. No review line at all is Ready
// to review, which is also how every log written before #53 reads.
export function reviewLabel(m: ProgressMessages, state: ReviewStateName | undefined): string {
  if (state === "reviewed") return m.reviewReviewed;
  if (state === "changes_requested") return m.reviewChanges;
  return m.reviewReady;
}

function reviewTone(colors: Colors, state: ReviewStateName | undefined): string {
  if (state === "reviewed") return colors.statusSuccess;
  if (state === "changes_requested") return colors.statusWarning;
  return colors.foregroundMuted;
}

// One deliverable's verdict, with the comment the owner asked for. Read-only:
// the archived run browser draws the same words for a run that is over.
export function ReviewState({ colors, review, compact = false }: { colors: Colors; review?: DeliverableReview; compact?: boolean }) {
  const tone = reviewTone(colors, review?.state);
  // A verdict's word is small text, so it takes its state's ink; Ready stays the muted foreground.
  const ink = review?.state === "reviewed" || review?.state === "changes_requested" ? stateInk(tone, colors) : tone;
  return (
    <View style={{ gap: compact ? 0 : 1, alignItems: "flex-start" }}>
      <Text
        style={{
          color: ink,
          fontSize: 11,
          lineHeight: 16,
          fontWeight: "600",
          paddingHorizontal: 5,
          paddingVertical: 1,
          borderRadius: 4,
          overflow: "hidden",
          backgroundColor: tint(tone, colors),
        }}
      >
        {reviewLabel(m, review?.state)}
      </Text>
      {review?.comment ? (
        <Text selectable numberOfLines={compact ? 1 : 2} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
          {review.comment}
        </Text>
      ) : null}
    </View>
  );
}

// Two presses and, for Changes requested, a short comment: the whole review.
// The buttons sit outside the deliverable's own row, so pressing one never opens
// the file as well. The Deliverables tab is where reviews live (#53).
//
// A row that needs a first look or has a changes request shows its actions at
// once. A reviewed row stays calm (owner direction, fix round 1): it keeps its
// state and puts its two actions behind a small Change press.
export function ReviewControls({
  colors,
  workspaceId,
  deliverableId,
  title,
  addedAt,
  review,
}: {
  colors: Colors;
  workspaceId: string;
  deliverableId: string;
  title: string;
  // When the panel saw this deliverable added, sent with the review so a stale
  // dashboard can't review a newer run's reused id (fix round 1, F2).
  addedAt: string;
  review?: DeliverableReview;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  // The comment field only appears when the owner asks for changes, so the row
  // stays one line for the usual answer.
  const [composing, setComposing] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A reviewed row waits behind one press; anything else shows its actions.
  const [revealed, setRevealed] = useState(review?.state !== "reviewed");
  const text = comment.trim();
  const record = async (state: ReviewStateName, comment?: string) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const reply = (await orcaFrame().plugin.request("adapter.record-review", {
        workspaceId,
        deliverableId,
        expectAddedAt: addedAt,
        state,
        ...(comment ? { comment } : {}),
      })) as ReviewReply | null;
      if (reply?.state !== "recorded") {
        setProblem(reply?.state === "invalid" ? reply.message : m.reviewFailure);
        return;
      }
      toast.show(m.reviewRecorded, { variant: "success" });
      setComposing(false);
      setComment("");
      // Reviewed goes quiet again; a changes request keeps its words in view.
      setRevealed(state === "changes_requested");
      // The log is the truth; read it again now instead of waiting for the poll.
      void queryClient.invalidateQueries({ queryKey: ["progress", "dashboard"] });
    } catch (error) {
      setProblem(m.reviewFailureWith(errorText(error, m.unknownError)));
    } finally {
      setBusy(false);
    }
  };
  if (!revealed) {
    // A reviewed row keeps its state and one quiet press to change it.
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <ReviewState colors={colors} review={review} />
        <ReviewButton
          colors={colors}
          label={m.reviewChange}
          accessibilityLabel={m.reviewChangeFor(title)}
          onPress={() => setRevealed(true)}
        />
      </View>
    );
  }
  return (
    <View style={{ gap: 4, alignItems: "flex-start" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <ReviewState colors={colors} review={review} />
        <ReviewButton
          colors={colors}
          label={m.reviewMarkReviewed}
          accessibilityLabel={m.reviewAsReviewed(title)}
          disabled={busy}
          onPress={() => void record("reviewed")}
        />
        <ReviewButton
          colors={colors}
          label={m.reviewRequestChanges}
          accessibilityLabel={m.reviewAsChanges(title)}
          disabled={busy}
          onPress={() => {
            setProblem(null);
            setComposing((open) => !open);
          }}
        />
      </View>
      {composing ? (
        <View style={{ gap: 4, alignSelf: "stretch" }}>
          <TextInput
            value={comment}
            onChangeText={setComment}
            maxLength={MAX_REVIEW_COMMENT_CHARS}
            multiline={false}
            accessibilityLabel={m.reviewComment(title)}
            placeholder={m.reviewCommentPlaceholder}
            placeholderTextColor={colors.foregroundMuted}
            style={{
              color: colors.foreground,
              fontSize: 12,
              lineHeight: 17,
              paddingHorizontal: 8,
              paddingVertical: 5,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
            }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontVariant: ["tabular-nums"] }}>
              {`${text.length}/${MAX_REVIEW_COMMENT_CHARS}`}
            </Text>
            <ReviewButton
              colors={colors}
              label={busy ? m.reviewRecording : m.reviewRecord}
              accessibilityLabel={m.reviewRecord}
              disabled={busy || !text}
              primary
              onPress={() => void record("changes_requested", text)}
            />
            <ReviewButton
              colors={colors}
              label={m.cancel}
              accessibilityLabel={m.cancelReviewComment(title)}
              onPress={() => {
                setComposing(false);
                setComment("");
                setProblem(null);
              }}
            />
          </View>
        </View>
      ) : null}
      {problem ? (
        <Text accessibilityRole="alert" selectable style={{ color: stateInk(colors.statusDanger, colors), fontSize: 11, lineHeight: 16 }}>
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

function ReviewButton({
  colors,
  label,
  accessibilityLabel,
  disabled = false,
  primary = false,
  onPress,
}: {
  colors: Colors;
  label: string;
  accessibilityLabel: string;
  disabled?: boolean;
  primary?: boolean;
  onPress(): void;
}) {
  // #303: transparent padding on the pressable around the unchanged tinted chip
  // (16px label, 3px above and below) makes the whole target 44px tall.
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      aria-disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      outerStyle={{ paddingVertical: 11 }}
      style={({ pressed }) => ({
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 4,
        ...raised(colors),
        backgroundColor: pressed ? colors.surface2 : primary ? colors.surface1 : colors.surface0,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Text style={{ color: primary ? colors.foreground : colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontWeight: "600" }}>{label}</Text>
    </PressScale>
  );
}
