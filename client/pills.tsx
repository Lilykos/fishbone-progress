import { useRpc, type PluginButtonContentProps, type PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { type AttentionResult, getAttention } from "../shared/rpc";
import { isIdle, pillFor } from "./pill-state";
import { onPanelOpened } from "./panel-opened";
import { IconSwap } from "./motion";
import { Spinner } from "./spinner";
import { messages } from "./i18n";
import { ProgressLanguageProvider } from "./language";
import { AttentionPopover } from "./pill-popover";

export function progressPanel(): { id: "progress"; location: "explorer" } {
  return { id: "progress", location: "explorer" };
}

export function useFocusedPill(workspaceId: string | null, workspace: { directory: string; status: string; local?: boolean } | null | undefined) {
  const queryClient = useQueryClient();
  const get = useRpc(getAttention);
  const opened = useRef(0);
  const queryKey = ["progress", "pill", workspaceId, workspace?.directory];
  const query = useQuery({
    queryKey,
    enabled: Boolean(workspaceId && workspace?.directory && workspace.local !== false),
    gcTime: 0,
    queryFn: async () => {
      const before = opened.current;
      const result = await get({ workspaceId: workspaceId!, workspaceDirectory: workspace!.directory });
      return opened.current === before ? result : { ...result, panelOpened: true };
    },
    refetchInterval: (state) => state.state.data && isIdle(state.state.data) ? 30_000 : 5_000,
    retry: 1,
  });
  useEffect(() => onPanelOpened((id) => {
    if (id !== workspaceId) return;
    opened.current++;
    queryClient.setQueryData<AttentionResult>(queryKey, (report) => report ? { ...report, panelOpened: true } : undefined);
  }), [workspaceId, workspace?.directory, queryClient]);
  if (workspace?.local === false) return null;
  const pill = pillFor(query.data, { phone: Platform.OS !== "web", running: workspace?.status === "running" }, messages);
  if (!pill) return null;
  const icon = pill.icon;
  function PillIcon(props: PluginButtonIconProps) {
    return <ProgressLanguageProvider><IconSwap swapKey={icon} size={props.size}>{icon === "stuck" ? <Icon name="OctagonAlert" size={props.size} color={props.theme.colors.statusDanger} /> : icon === "questions" ? <Icon name="MessageCircleQuestion" size={props.size} color={props.color} /> : icon === "working" ? <Spinner color={props.color} size={props.size} /> : <Icon name="ListChecks" size={props.size} color={props.color} />}</IconSwap></ProgressLanguageProvider>;
  }
  return {
    title: pill.mode === "attention" ? messages.needsYou : messages.openProgress,
    label: pill.label,
    icon: PillIcon,
    behavior: pill.mode === "attention" ? { kind: "popover" as const, Content: PillContent } : { kind: "action" as const, onPress() {} },
  };
}

function PillContent(props: PluginButtonContentProps) {
  return <ProgressLanguageProvider><AttentionPopover {...props} openPanel={() => props.openPanel("progress", { workspaceId: props.workspaceId, location: "explorer" })} /></ProgressLanguageProvider>;
}
