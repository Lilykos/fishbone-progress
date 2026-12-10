import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { PressScale } from "./motion";
import { raised } from "./surfaces";
import {
  getLauncherStatus,
  getSkillStatus,
  getToolsStatus,
  installLauncher,
  installSkill,
  removeSetup,
  type LauncherStatus,
  type SkillStatus,
  type ToolsState,
} from "../shared/rpc";
import { messages, messages as m, type ProgressMessages } from "./i18n";
import { errorText } from "./errors";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

function launcherQueryKey(hostId: string) {
  return ["progress", "launcher", hostId];
}

function skillQueryKey(hostId: string) {
  return ["progress", "skill", hostId];
}

// What the banner says, or null when agents can already run the command.
// Exported for tests.
export function launcherNotice(status: LauncherStatus, m: ProgressMessages = messages): { text: string; action?: string } | null {
  switch (status.state) {
    case "missing":
      return { text: m.launcherMissing(status.path), action: m.installCommand };
    case "outdated":
      return { text: m.launcherOutdated(status.path), action: m.updateCommand };
    case "foreign":
      return { text: m.launcherForeign(status.path) };
    case "current":
      return status.onPath ? null : { text: m.launcherOffPath(status.path) };
  }
}

// With Paseo tools on, the command is only a fallback: the banner offers an
// install or update and stays quiet otherwise.
// Exported for tests.
export function setupNotice(status: LauncherStatus, tools: ToolsState, m: ProgressMessages = messages): { text: string; action?: string } | null {
  const notice = launcherNotice(status, m);
  if (tools !== "on") return notice;
  return notice?.action ? { text: m.toolsOn, action: notice.action } : null;
}

// Whether agents get the Progress tools, or null until known. A Paseo that
// can't say reads as 0.13: the command is how agents record progress.
export function useToolsState(hostId: string): ToolsState | null {
  const fetchStatus = useRpc(getToolsStatus);
  const status = useQuery({ queryKey: ["progress", "tools", hostId], queryFn: () => fetchStatus({}), staleTime: 60_000, retry: false });
  return status.data?.state ?? (status.isError ? "unsupported" : null);
}

// What the skill banner says, or null when every agent folder has the skill.
// Exported for tests.
export function skillNotice(status: SkillStatus, m: ProgressMessages = messages): { text: string; action?: string } | null {
  const folders = (state: string) => [...new Set(status.targets.filter((target) => target.state === state).map((target) => folderOf(target.path)))];
  const skipped = folders("foreign").length ? m.skillSkipped(folders("foreign").join(m.listSeparator)) : "";
  // Orca (#1): skillshare installs it for every agent it manages.
  if (status.manager === "skillshare") {
    const source = folderOf(status.targets[0]?.path ?? "");
    if (status.state === "missing") return { text: m.skillshareMissing(source), action: m.installSkill };
    if (status.state === "outdated") return { text: m.skillshareOutdated(source), action: m.updateSkill };
    if (status.state === "foreign") return { text: m.skillshareForeign(source) };
    return null;
  }
  switch (status.state) {
    case "missing":
      return { text: m.skillMissing(folders("missing").join(m.listSeparator), skipped), action: m.installSkill };
    case "outdated":
      return { text: m.skillOutdated(folders("outdated").join(m.listSeparator), skipped), action: m.updateSkill };
    case "foreign":
      return { text: m.skillForeign };
    case "current":
      return null;
  }
}

type SetupRowKind = "command" | "skill" | "sync" | "read";

// One row of the setup checklist: what is wrong, and the repair that fixes it.
// A row without an action (a foreign file) is reported but never replaced.
export type SetupRow = { id: SetupRowKind; icon: string; title: string; text: string; action?: string; repair?: "command" | "skill" | "reload" };

// The agent folder a skill path is in: the skill is named fishbone-progress.
function folderOf(path: string) {
  return path.replace(/[\\/]fishbone-progress$/, "");
}

// #57: the one place that decides what setup needs attention. Empty when the
// command, the skill source and its sync are all healthy.
export function setupRows(
  launcher: LauncherStatus | null,
  tools: ToolsState | null,
  skill: SkillStatus | null,
  m: ProgressMessages = messages,
): SetupRow[] {
  const rows: SetupRow[] = [];
  if (launcher) {
    // The tools state decides whether the command is the fallback (#1); until
    // it is known, judge the command on its own.
    const notice = tools ? setupNotice(launcher, tools, m) : launcherNotice(launcher, m);
    if (notice) {
      rows.push({ id: "command", icon: "Terminal", title: m.commandRow, text: notice.text, action: notice.action, repair: notice.action ? "command" : undefined });
    }
  }
  if (skill) rows.push(...skillRows(skill, m));
  return rows;
}

function skillRows(status: SkillStatus, m: ProgressMessages): SetupRow[] {
  if (status.manager !== "skillshare") {
    const notice = skillNotice(status, m);
    if (!notice) return [];
    return [{ id: "skill", icon: "Sparkles", title: m.skillRow, text: notice.text, action: notice.action, repair: notice.action ? "skill" : undefined }];
  }
  // #42 carries the source first and the skillshare targets it reached after
  // it, so source health and target sync are separate, separately repairable rows.
  const [source, ...targets] = status.targets;
  const rows: SetupRow[] = [];
  if (source && source.state !== "current") {
    const folder = folderOf(source.path);
    const text = source.state === "missing" ? m.skillshareMissing(folder) : source.state === "foreign" ? m.skillshareForeign(folder) : m.skillshareOutdated(folder);
    const action = source.state === "missing" ? m.installSkill : source.state === "outdated" ? m.updateSkill : undefined;
    rows.push({ id: "skill", icon: "Sparkles", title: m.skillRow, text, action, repair: action ? "skill" : undefined });
  }
  if (targets.length) {
    rows.push({
      id: "sync",
      icon: "Package",
      title: m.syncRow,
      text: m.skillshareUnsynced(folderOf(source?.path ?? ""), targets.map((target) => target.path).join(m.listSeparator)),
      action: m.syncSkill,
      repair: "skill",
    });
  }
  return rows;
}

// The command's status and its click-only install.
export function useLauncher(hostId: string) {
  const fetchStatus = useRpc(getLauncherStatus);
  const install = useRpc(installLauncher);
  const queryClient = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: launcherQueryKey(hostId), queryFn: () => fetchStatus({}), staleTime: 60_000 });
  const mutation = useMutation({
    mutationFn: () => install({}),
    onSuccess: (next) => {
      queryClient.setQueryData(launcherQueryKey(hostId), next);
      toast.show(m.launcherInstalled(next.path), { variant: "success" });
    },
    onError: (error) => toast.error(errorText(error, m.installCommandFailure)),
  });
  return { status: status.data ?? null, pending: mutation.isPending, error: status.error, reload: () => status.refetch(), install: () => mutation.mutate() };
}

// The skill's status and its click-only install or sync.
export function useSkill(hostId: string) {
  const fetchStatus = useRpc(getSkillStatus);
  const install = useRpc(installSkill);
  const queryClient = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: skillQueryKey(hostId), queryFn: () => fetchStatus({}), staleTime: 60_000 });
  const mutation = useMutation({
    // The same repair RPC: only the toast differs between installing and syncing.
    mutationFn: (_sync: boolean) => install({}),
    onSuccess: (next, sync) => {
      queryClient.setQueryData(skillQueryKey(hostId), next);
      toast.show(sync ? m.skillSynced : m.skillInstalled, { variant: "success" });
    },
    onError: (error) => toast.error(errorText(error, m.installSkillFailure)),
  });
  return {
    status: status.data ?? null,
    error: status.error,
    reload: () => status.refetch(),
    pending: mutation.isPending,
    install: (sync = false) => mutation.mutate(sync),
  };
}

// #291: whether Install wrote anything Remove can take away: the command in
// PATH, or the skill (in the agent folders, or skillshare's source).
export function setupInstalled(launcher: LauncherStatus | null, skill: SkillStatus | null): boolean {
  const written = (state?: string) => state === "current" || state === "outdated";
  return Boolean(launcher && written(launcher.state)) || Boolean(skill && (written(skill.state) || skill.targets.some((target) => written(target.state))));
}

// #291: one Remove for what Install wrote outside the plugin, which the
// directory's review asks for. The worker deletes only the files it wrote and
// answers with each piece's state after, so the setup rows show Install again.
export function useSetupRemoval(hostId: string) {
  const remove = useRpc(removeSetup);
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => remove({}),
    onSuccess: (next) => {
      queryClient.setQueryData(launcherQueryKey(hostId), next.launcher);
      queryClient.setQueryData(skillQueryKey(hostId), next.skill);
      if (next.removed.length) toast.show(m.setupRemoved(next.removed.length), { variant: "success" });
      else toast.show(m.setupNothingRemoved);
    },
    onError: (error) => toast.error(errorText(error, m.removeSetupFailure)),
  });
  return { remove: () => mutation.mutate(), removing: mutation.isPending };
}

// The panel's one setup card: every row that needs work, with its repair.
// Healthy setup draws nothing, as the separate banners did before it.
export function SetupChecklist({ colors, hostId }: { colors: Colors; hostId: string }) {
  const launcher = useLauncher(hostId);
  const tools = useToolsState(hostId);
  const skill = useSkill(hostId);
  const rows = setupRows(launcher.status, tools, skill.status, m);
  const failed = launcher.error ?? skill.error;
  const reload = () => void Promise.all([launcher.reload(), skill.reload()]);
  // #57: a read that failed is not a healthy setup. Say so, with a way back.
  if (!rows.length && failed) {
    rows.push({ id: "read", icon: "TriangleAlert", title: m.setupUnreachable, text: m.setupUnreadable(errorText(failed, m.unknownError)), action: m.reload, repair: "reload" });
  }
  if (!rows.length) return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, padding: 10, gap: 10, borderRadius: 12, ...raised(colors), backgroundColor: colors.surface1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="Wrench" size={14} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{m.setup}</Text>
      </View>
      {rows.map((row) => (
        <SetupRowView
          key={row.id}
          colors={colors}
          row={row}
          pending={row.repair === "command" ? launcher.pending : row.repair === "skill" ? skill.pending : false}
          onPress={() => (row.repair === "command" ? launcher.install() : row.repair === "reload" ? reload() : skill.install(row.id === "sync"))}
        />
      ))}
    </View>
  );
}

function SetupRowView({ colors, row, pending, onPress }: { colors: Colors; row: SetupRow; pending: boolean; onPress(): void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
      {/* Held on the first line: the text wraps to several lines in the Explorer pane. */}
      <View style={{ alignSelf: "flex-start", height: 17, justifyContent: "center" }}>
        <Icon name={row.icon} size={14} color={colors.foregroundMuted} />
      </View>
      <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{row.title}</Text>
        <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
          {row.text}
        </Text>
      </View>
      {row.action ? (
        <PressScale
          accessibilityRole="button"
          disabled={pending}
          onPress={onPress}
          style={({ pressed, hovered }) => ({
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 4,
            backgroundColor: colors.accent,
            opacity: pressed || pending ? 0.7 : hovered ? 0.85 : 1,
          })}
        >
          <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{pending ? m.installing : row.action}</Text>
        </PressScale>
      ) : null}
    </View>
  );
}
