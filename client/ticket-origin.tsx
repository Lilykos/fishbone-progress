import { orcaFrame, type PluginWorkspacePanelProps, useAgentQuery, useWorkspace, useWorkspaceByPath } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import type { Ticket } from "../shared/dashboard";
import type { FileLink } from "../shared/events";
import { messages as m } from "./i18n";
import { PressableRow } from "./row";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
// Where a ticket is worked. `id` is the workspace Orca names it by now, when
// Orca still lists it.
export type Place = { name: string; path: string; id?: string };

// The GitHub issue or pull request a source URL names, if it is one.
export function githubSource(source: FileLink | undefined): { kind: "issue" | "pull"; number: string } | null {
  if (!source?.url) return null;
  const match = /^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/]+\/(issues|pull)\/(\d+)(?:[/?#]|$)/i.exec(source.url);
  return match ? { kind: match[1]!.toLowerCase() === "pull" ? "pull" : "issue", number: match[2]! } : null;
}

// What a row calls a ticket's source (owner report: a bare "source" said nothing): an
// issue or PR by its number, else the source's own label, else its file name or the
// link's host and last path part.
export function sourceName(source: FileLink): string {
  const github = githubSource(source);
  if (github) return `#${github.number}`;
  if (source.label?.trim()) return source.label.trim();
  if (source.path) return worktreeName(source.path);
  try {
    const url = new URL(source.url!);
    const last = url.pathname.split("/").filter(Boolean).at(-1);
    return last ? `${url.host}/…/${last}` : url.host;
  } catch {
    return source.url ?? "";
  }
}

// Whether the panel can open a ticket's source: a link always, a file only inside the
// workspace this dashboard is read from, since the worker opens nothing outside it.
// Deliberately not the worker's `isInside` (#296): this only decides whether the row
// offers to open -- the panel has no filesystem to resolve links or fold case with,
// and the worker re-checks every path it is handed -- so a spelling this test misses
// merely hides a link the worker would have refused anyway, never opens one.
export function sourceOpens(source: FileLink, ownRoot: string): boolean {
  if (source.url || !source.path) return true;
  // A relative path stays in the workspace unless it climbs out of it, which the worker refuses.
  if (!/^([\\/]|[A-Za-z]:)/.test(source.path)) return !source.path.split(/[\\/]/).includes("..");
  const root = trimPath(ownRoot);
  return Boolean(root) && (source.path === root || source.path.startsWith(`${root}/`) || source.path.startsWith(`${root}\\`));
}

// The last part of a worktree path, which is what Orca names its worktrees.
export function worktreeName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.at(-1) || path;
}

function trimPath(path: string): string {
  return path.replace(/[\\/]+$/, "");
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
// #279: a claim that recorded only its path (Orca's CLI named no workspace when it
// ran) links when Orca lists that path as a local workspace, and the worker is asked
// for it whatever the live session says, so a poll that momentarily finds no session
// still shows the same link.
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
  const listed = useWorkspaceByPath(workspaceId ? undefined : recorded);
  if (session) {
    // #163: a Claude Code subagent shares its parent's session, so Orca reports the
    // parent's workspace. Its claim recorded its own checkout inside that workspace;
    // name that, and keep the workspace Orca knows as the one to open.
    // Display only, like `sourceOpens`: naming the subagent's own checkout under
    // the session workspace's path, never a containment decision.
    if (recorded && trimPath(recorded).startsWith(`${trimPath(session.path)}/.claude/worktrees/`)) {
      return { id: session.id, name: worktreeName(recorded), path: recorded };
    }
    return { id: session.id, name: session.name, path: session.path };
  }
  if (workspaceId) return claim ? { id: workspaceId, name: claim.name, path: claim.path } : recorded ? { name: worktreeName(recorded), path: recorded } : null;
  if (listed) return { id: listed.id, name: listed.name, path: listed.path };
  return recorded ? { name: worktreeName(recorded), path: recorded } : null;
}

// The worktree to name on the row: only when it isn't the one this panel shows,
// so a ticket in the coordinator's checkout doesn't repeat itself on every row.
export function elsewhere(place: Place | null, ownRoot: string): Place | null {
  return place && trimPath(place.path) !== trimPath(ownRoot) ? place : null;
}

// Asks Orca's worker to show that workspace, the way clicking it in the sidebar
// does. Only a press calls it, never a render (#74). False when Orca no longer
// lists the workspace, or the request fails.
export async function showWorkspace(workspaceId: string): Promise<boolean> {
  try {
    const reply = (await orcaFrame().plugin.request("adapter.open-workspace", { workspaceId })) as { opened?: boolean } | null;
    return reply?.opened === true;
  } catch {
    return false;
  }
}

// A link on a ticket row's second line (the mock-up's `.lnk`): muted text with a
// small icon, brighter under the pointer, with #59's focus ring. The press is
// swallowed, so the row's own press (which opens the ticket) never also fires.
export function RowLink({
  colors,
  text,
  icon,
  iconSide,
  accessibilityLabel,
  onPress,
  shrink,
  strong,
}: {
  colors: Colors;
  text: string;
  icon: "ArrowUpRight" | "CircleDot";
  iconSide: "before" | "after";
  accessibilityLabel: string;
  onPress(): void;
  // The chat title shrinks to make room; the issue number never does.
  shrink?: boolean;
  // The dialog's header line: larger, and in the foreground colour.
  strong?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const tint = strong || hovered ? colors.foreground : colors.foregroundMuted;
  const glyph = (
    <View style={{ flexShrink: 0 }}>
      <Icon name={icon} size={11} color={tint} />
    </View>
  );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
      onPress={(event) => {
        stopPress(event);
        onPress();
      }}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexShrink: shrink ? 3 : 0,
        minWidth: 0,
        gap: 3,
        paddingHorizontal: 2,
        marginHorizontal: -2,
        borderRadius: 4,
        cursor: "pointer" as unknown as ViewStyle["cursor"],
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineColor: colors.accent,
        outlineOffset: 2,
      }}
    >
      {iconSide === "before" ? glyph : null}
      <Text
        numberOfLines={1}
        style={{
          flexShrink: shrink ? 1 : 0,
          minWidth: 0,
          color: tint,
          fontSize: strong ? 13 : 12,
          lineHeight: strong ? 18 : 17,
          textDecorationLine: hovered ? "underline" : "none",
        }}
      >
        {text}
      </Text>
      {iconSide === "after" ? glyph : null}
    </Pressable>
  );
}

// A ticket's worktree in the dialog's details: its short name, an explicit way to
// show it when Orca still lists that workspace, and the full selectable path. The
// dialog labels it "Worktree". Nothing here switches the owner's window by itself (#74).
// Exported for tests.
export function TicketWhere({ colors, ticket, place }: { colors: Colors; ticket: Ticket; place: Place | null }) {
  if (!place) return null;
  // Only an id the worker or the plugin's own workspace API resolved: the raw id
  // a #96 claim recorded is Orca's CLI form, which the plugin can't open (#96 F2).
  const openId = place.id ?? pluginWorkspaceId(ticket.owner?.workspaceId);
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 12, lineHeight: 17 }}>
          {place.name}
        </Text>
        {openId ? <OpenWorkspace colors={colors} workspaceId={openId} /> : null}
      </View>
      <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {place.path}
      </Text>
    </View>
  );
}

// Asks Orca's worker to show that workspace, the way clicking it in the sidebar
// does. Only a press reaches it, never a render.
function OpenWorkspace({ colors, workspaceId }: { colors: Colors; workspaceId: string }) {
  const [state, setState] = React.useState<"idle" | "opening" | "gone">("idle");
  const open = async () => {
    setState("opening");
    setState((await showWorkspace(workspaceId)) ? "idle" : "gone");
  };
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={m.openWorkspace}
      hitSlop={4}
      disabled={state === "opening"}
      onPress={() => void open()}
      style={{ paddingHorizontal: 4, paddingVertical: 14, borderRadius: 4 }}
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
