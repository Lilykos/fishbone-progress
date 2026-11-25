// Added for Orca: next to upstream's Copy button on a question's option, Send
// types the same reply into the terminal of the agent that asked, and presses
// Enter. It shows only while that agent is live. The worker finds the agent
// and builds the reply from the log; the panel only names the option.
import { useMutation, useQuery } from "@tanstack/react-query";
import { orcaFrame, type PluginTheme } from "@getpaseo/plugin/client";
import { useOrcaWorkspaceId } from "./orca-workspace";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text } from "react-native";
import type { Question } from "../shared/dashboard";
import { useProgressLanguage } from "./language";
import { PressScale } from "./motion";
import { raised } from "./surfaces";

type Colors = PluginTheme["colors"];

const WORDS = {
  en: {
    send: (id: string, letter: string) => `Send ${id} ${letter}`,
    sendLabel: (id: string, letter: string, title: string) => `Send ${id} ${letter} to ${title}`,
    sent: (id: string, letter: string) => `Sent ${id} ${letter} to the agent`,
    failed: "Couldn't type the answer into the agent's terminal. Copy it instead.",
    agent: "the agent",
  },
  "zh-CN": {
    send: (id: string, letter: string) => `发送 ${id} ${letter}`,
    sendLabel: (id: string, letter: string, title: string) => `将 ${id} ${letter} 发送给 ${title}`,
    sent: (id: string, letter: string) => `已将 ${id} ${letter} 发送给智能体`,
    failed: "无法将回答输入到智能体的终端。请改用复制。",
    agent: "智能体",
  },
};

type SendChoiceProps = {
  question: Pick<Question, "id" | "title">;
  letter: string;
  colors: Colors;
  button?: { rest: string; pressed: string };
};

export function SendChoice(props: SendChoiceProps) {
  const workspaceId = useOrcaWorkspaceId();
  return workspaceId ? <SendChoiceIn {...props} workspaceId={workspaceId} /> : null;
}

function SendChoiceIn({ question, letter, colors, button = { rest: colors.surface1, pressed: colors.surface2 }, workspaceId }: SendChoiceProps & { workspaceId: string }) {
  const { locale } = useProgressLanguage();
  const words = WORDS[locale === "zh-CN" ? "zh-CN" : "en"];
  const toast = useToast();
  const target = useQuery({
    queryKey: ["adapter", "answer-target", workspaceId, question.id],
    queryFn: async () => (await orcaFrame().plugin.request("adapter.answer-target", { workspaceId, questionId: question.id })) as { terminalId: string; title: string | null } | null,
    refetchInterval: 5_000,
  });
  const send = useMutation({
    mutationFn: async () => (await orcaFrame().plugin.request("adapter.send-answer", { workspaceId, questionId: question.id, letter })) as { sent: boolean },
    onSuccess: (result) => (result.sent ? toast.show(words.sent(question.id, letter), { variant: "success" }) : toast.error(words.failed)),
    onError: () => toast.error(words.failed),
  });
  if (!target.data) return null;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={words.sendLabel(question.id, letter, target.data.title ?? words.agent)}
      disabled={send.isPending}
      onPress={() => send.mutate()}
      hitSlop={4}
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
        opacity: send.isPending ? 0.7 : 1,
      })}
    >
      <Icon name="Terminal" size={12} color={colors.foreground} />
      <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16 }}>{words.send(question.id, letter)}</Text>
    </PressScale>
  );
}
