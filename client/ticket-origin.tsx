import { orcaFrame, type PluginWorkspacePanelProps, useAgentQuery, useWorkspace } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View } from "react-native";
import type { Ticket } from "../shared/dashboard";
import type { FileLink } from "../shared/events";
import { AgentMark } from "./agent-mark";
import { useProgressLanguage } from "./language";
import { PressableRow } from "./row";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
// Where a ticket is worked. `id` is the workspace Orca names it by now, when
// Orca still lists it.
type Place = { name: string; path: string; id?: string };

// A GitHub issue or pull request URL reads as its number on the row (#47 for
// issue 47); any other write-up or link keeps a link glyph (#74).
export function sourceShort(source: FileLink | undefined): string | null {
  if (!source?.url) return null;
  const match = /^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/]+\/(?:issues|pull)\/(\d+)(?:[/?#]|$)/i.exec(source.url);
  return match ? `#${match[1]}` : null;
}

// The last part of a worktree path, which is what Orca names its worktrees.
export function worktreeName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.at(-1) || path;
}

export function trimPath(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

// Whether a ticket says anything about where it is worked.
export function hasPlace(ticket: Ticket): boolean {
  return Boolean(ticket.owner?.workspaceId || ticket.owner?.path);
}

// The workspace ids this panel can ask Orca about: the ones its own workspace API
// answers for. A #96 claim records Orca's CLI form (`<setup>::<path>`) as data,
// which that API does not know, so it is never turned into a request — the worker
// hands back the id it resolved instead (#96 F2). A claim recorded before that,
// or from an environment naming the plugin's own id, still resolves.
export function pluginWorkspaceId(workspaceId: string | undefined): string | undefined {
  return workspaceId && !workspaceId.includes("::") ? workspaceId : undefined;
}

// Where a claimed ticket is worked, as Orca knows it now: a renamed worktree
// shows its new name. A workspace Orca no longer lists falls back to the path
// the claim recorded, so a removed worktree still says where the work happened.
// A ticket with no claim asks Orca for no workspace at all (#74).
//
// The live session wins (#89): a worker runs in its own worktree, and the claim
// can name the coordinator's checkout, or no workspace at all, when the command
// was run from there. Orca's answer about where the session actually is beats
// both, and is the only id the row ever offers to open (#96 F2).
export function useOwnerPlace(ticket: Ticket): Place | null {
  // The whole owner record, not just its Orca id: that id is not the one Orca's
  // plugin API reports a live agent by (#96).
  const session = useAgentQuery(ticket.owner ?? "").snapshot?.workspace;
  const workspaceId = pluginWorkspaceId(ticket.owner?.workspaceId);
  const recorded = ticket.owner?.path;
  const claim = useWorkspace(workspaceId ?? "", (workspace) => ({ name: workspace.name, path: workspace.directory }), {
    enabled: Boolean(workspaceId),
  });
  if (session) return { id: session.id, name: session.name, path: session.path };
  if (workspaceId) return claim ? { id: workspaceId, name: claim.name, path: claim.path } : recorded ? { name: worktreeName(recorded), path: recorded } : null;
  return recorded ? { name: worktreeName(recorded), path: recorded } : null;
}

// The worktree to name on the row: only when it isn't the one this panel shows,
// so a ticket in the coordinator's checkout doesn't repeat itself on every row.
export function elsewhere(place: Place | null, ownRoot: string): Place | null {
  return place && trimPath(place.path) !== trimPath(ownRoot) ? place : null;
}

// Line 3 of a working row: the owner's mark, the worktree it is worked in and
// the ticket's write-up, each only when there is one (#74, extra 3).
export function TicketOrigin({
  colors,
  ticket,
  place,
  agentKind,
  ownRoot,
  onOpenSource,
}: {
  colors: Colors;
  ticket: Ticket;
  // Resolved by the row, so its spoken label and this line agree.
  place: Place | null;
  // The owner's agent kind, when Orca knows it and the owner is live.
  agentKind?: string | null;
  // The worktree this panel's dashboard is read from.
  ownRoot: string;
  onOpenSource?(): void;
}) {
  const { messages: m } = useProgressLanguage();
  const worktree = elsewhere(place, ownRoot);
  const short = sourceShort(ticket.source);
  const dry = !agentKind && !worktree && !ticket.source;
  if (dry) return null;
  const parts: React.ReactNode[] = [];
  const separate = () => parts.push(<Text key={`sep-${parts.length}`} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.metaSeparator}</Text>);
  if (agentKind)
    parts.push(
      <View key="mark" style={{ flexDirection: "row", alignItems: "center" }}>
        <AgentMark kind={agentKind} color={colors.foregroundMuted} size={12} />
      </View>,
    );
  if (worktree) {
    if (parts.length) separate();
    parts.push(
      <Text key="worktree" numberOfLines={1} style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {worktree.name}
      </Text>,
    );
  }
  if (ticket.source) {
    if (parts.length) separate();
    parts.push(
      <PressableRow
        key="source"
        colors={colors}
        accessibilityRole="link"
        accessibilityLabel={m.openSource(short ?? m.sourceLink)}
        hitSlop={4}
        // The row opens the ticket; this press opens the source, and must not
        // also reach the row's own press handler.
        onPress={(event) => {
          stopPress(event);
          onOpenSource?.();
        }}
        style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 2, marginHorizontal: -2, borderRadius: 4 }}
      >
        {short ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontVariant: ["tabular-nums"] }}>{short}</Text>
        ) : (
          <Icon name="ExternalLink" size={11} color={colors.foregroundMuted} />
        )}
      </PressableRow>,
    );
  }
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" }}>{parts}</View>;
}

// What the dialog says about where a ticket is worked: the short name, the full
// selectable path and, when Orca still lists that workspace, an explicit way to
// show it. Nothing here switches the owner's window by itself (#74).
export function TicketWhere({ colors, ticket, place }: { colors: Colors; ticket: Ticket; place: Place | null }) {
  const { messages: m } = useProgressLanguage();
  if (!place) return null;
  // Only an id the worker or the plugin's own workspace API resolved: the raw id
  // a #96 claim recorded is Orca's CLI form, which the plugin can't open (#96 F2).
  const openId = place.id ?? pluginWorkspaceId(ticket.owner?.workspaceId);
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="Folder" size={11} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.whereHeading}</Text>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 12, lineHeight: 17 }}>
          {place.name}
        </Text>
        {openId ? <OpenWorkspace colors={colors} workspaceId={openId} /> : null}
      </View>
      <Text selectable style={{ paddingStart: 17, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {place.path}
      </Text>
    </View>
  );
}

// Asks Orca's worker to show that workspace, the way clicking it in the sidebar
// does. Only a press reaches it, never a render.
function OpenWorkspace({ colors, workspaceId }: { colors: Colors; workspaceId: string }) {
  const { messages: m } = useProgressLanguage();
  const [state, setState] = React.useState<"idle" | "opening" | "gone">("idle");
  const open = async () => {
    setState("opening");
    try {
      const reply = (await orcaFrame().plugin.request("adapter.open-workspace", { workspaceId })) as { opened?: boolean } | null;
      setState(reply?.opened === true ? "idle" : "gone");
    } catch {
      setState("gone");
    }
  };
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={m.openWorkspace}
      hitSlop={4}
      disabled={state === "opening"}
      onPress={() => void open()}
      style={{ paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 }}
    >
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontWeight: "500" }}>{state === "gone" ? m.workspaceGone : m.openWorkspace}</Text>
    </PressableRow>
  );
}

// Keeps a press from reaching the pressable it sits inside.
function stopPress(event: unknown) {
  const pressed = event as { stopPropagation?(): void; nativeEvent?: { stopPropagation?(): void } } | undefined;
  pressed?.stopPropagation?.();
  pressed?.nativeEvent?.stopPropagation?.();
}
