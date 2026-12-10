// #49: what waits in the other local workspaces, shown in the panel so a
// decision made elsewhere is not lost. The worker's one attention look supplies
// the report; this only draws it. A click opens a workspace; nothing switches
// on its own.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { getNeedsYou, type NeedsYouItem, type NeedsYouReport, type NeedsYouWorkspace } from "../shared/rpc";
import { formatClientAgo, messages as m } from "./i18n";
import { rowTint } from "./row";
import { SectionTitle } from "./section-title";
import { stateInk } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

const NEEDS_YOU_POLL_MS = 5_000;
// Nothing waiting: all-workspace scans are cheap but not free, so a quiet panel
// looks every half minute (#150 review).
const NEEDS_YOU_IDLE_MS = 30_000;

const ICON: Record<NeedsYouItem["kind"], string> = {
  question: "MessageCircleQuestion",
  blocker: "OctagonAlert",
  permission: "Hourglass",
};

const TONE: Record<NeedsYouItem["kind"], "danger" | "warning"> = {
  question: "warning",
  blocker: "danger",
  permission: "warning",
};

// A workspace's place in the queue: what waits, how long, and whether its work
// is still going. A read failure is shown as unknown, never as resolved.
function WorkspaceBlock({
  colors,
  workspace,
  now,
  onOpen,
}: {
  colors: Colors;
  workspace: NeedsYouWorkspace;
  now: number;
  onOpen(workspaceId: string): void;
}) {
  // A failed read knows nothing about the work, so it says nothing about it.
  const work = workspace.work === undefined ? null : workspace.work === "continuing" ? m.workContinuing : m.workStopped;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={m.needsYouOpen(workspace.name)}
        onPress={() => onOpen(workspace.workspaceId)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 6,
          backgroundColor: rowTint(colors, { pressed, hovered: Boolean(hovered) }),
        })}
      >
        <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17, fontWeight: "600" }}>{workspace.name}</Text>
        {workspace.branch ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }} numberOfLines={1}>
            {workspace.branch}
          </Text>
        ) : null}
        {work ? <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>{work}</Text> : null}
        <View style={{ flex: 1 }} />
        <Icon name="ArrowRight" size={12} color={colors.foregroundMuted} />
      </Pressable>
      {workspace.state === "error" ? (
        <Text accessibilityRole="alert" style={{ color: stateInk(colors.statusDanger, colors), fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingBottom: 6 }}>
          {m.needsYouReadError}
        </Text>
      ) : null}
      {workspace.items.map((item) => {
        const title = item.kind === "permission" ? m.needsYouPermission : (item.title ?? "");
        const since = item.since ? formatClientAgo(item.since, now) : null;
        return (
          <Pressable
            key={`${item.kind}:${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={m.needsYouOpen(workspace.name)}
            onPress={() => onOpen(workspace.workspaceId)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
              flexDirection: "row",
              alignItems: "flex-start",
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 4,
              backgroundColor: rowTint(colors, { pressed, hovered: Boolean(hovered) }),
            })}
          >
            <Icon name={ICON[item.kind]} size={12} color={TONE[item.kind] === "danger" ? colors.statusDanger : colors.statusWarning} />
            <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17, flex: 1 }}>{title}</Text>
            {since ? <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>{since}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

// The report, drawn. Exported without the polling hook so tests can render a
// known report directly. Null or an absent `at` means the look has not finished:
// that is unknown, not "nothing needs you".
// Exported for tests.
export function NeedsYouView({
  colors,
  report,
  workspaceId,
  now,
  failed = false,
  onOpen,
}: {
  colors: Colors;
  report: NeedsYouReport | null;
  workspaceId: string;
  now: number;
  failed?: boolean;
  onOpen(workspaceId: string): void;
}) {
  const unknown = !report || report.at === null;
  const others = (report?.workspaces ?? []).filter((workspace) => workspace.workspaceId !== workspaceId && (workspace.state === "error" || workspace.items.length > 0));
  const remote = report?.remote ?? 0;
  // A cut workspace list means some workspaces were not checked: say so rather
  // than draw an empty view that looks resolved (#49 fix round 1).
  const truncated = Boolean(report?.truncated);
  if (unknown && !failed) {
    return (
      <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 12, paddingVertical: 8 }}>{m.needsYouChecking}</Text>
    );
  }
  if (!others.length && !remote && !failed && !truncated) return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <SectionTitle colors={colors} icon="MessageCircleQuestion" title={m.needsYouHeading}>
        {others.length ? <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>{others.reduce((total, workspace) => total + workspace.items.length, 0)}</Text> : null}
      </SectionTitle>
      {/* #55: what this section covers, said once. It is stacked above the run,
          not a tab, so a decision elsewhere is never hidden (#49). */}
      <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingBottom: 4 }}>{m.needsYouScope}</Text>
      {failed ? (
        <Text accessibilityRole="alert" style={{ color: stateInk(colors.statusDanger, colors), fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingBottom: 6 }}>
          {m.needsYouUnavailable}
        </Text>
      ) : null}
      {others.map((workspace) => (
        <WorkspaceBlock key={workspace.workspaceId} colors={colors} workspace={workspace} now={now} onOpen={onOpen} />
      ))}
      {truncated ? (
        <Text accessibilityRole="alert" style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingTop: 6 }}>
          {m.needsYouTruncated}
        </Text>
      ) : null}
      {remote ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingTop: 6 }}>{m.needsYouRemote(remote)}</Text>
      ) : null}
    </View>
  );
}

// The panel's entry point: polls the worker's last look and draws it. A failed
// poll keeps the last report but says the check failed, so stale items never
// look freshly confirmed.
export function NeedsYouSection({
  colors,
  workspaceId,
  navigation,
}: {
  colors: Colors;
  workspaceId: string;
  navigation?: PluginWorkspacePanelProps["navigation"];
}) {
  const [report, setReport] = useState<NeedsYouReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const rpc = useRpc(getNeedsYou);
  useEffect(() => {
    let live = true;
    // One look at a time, and only the newest may write (#150 review): a slow look
    // that started earlier must not put an old report back after a newer one drew,
    // nor a stale failure after a newer success cleared it.
    let inFlight = false;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest: NeedsYouReport | null = null;
    const schedule = () => {
      // A quiet panel looks every half minute; anything waiting keeps the panel
      // current at the fast cadence. The worker scans every local workspace for
      // this, so the quiet case should not do it twelve times a minute.
      timer = setTimeout(() => void look(), latest?.count ? NEEDS_YOU_POLL_MS : NEEDS_YOU_IDLE_MS);
    };
    const look = async () => {
      if (!live || inFlight) return;
      inFlight = true;
      const mine = ++generation;
      setNow(Date.now());
      try {
        const next = await rpc({});
        if (live && mine === generation) {
          latest = next;
          setReport(next);
          setFailed(false);
        }
      } catch {
        if (live && mine === generation) setFailed(true);
      } finally {
        inFlight = false;
        if (live) {
          clearTimeout(timer);
          schedule();
        }
      }
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rpc]);
  return (
    <NeedsYouView
      colors={colors}
      report={report}
      workspaceId={workspaceId}
      now={now}
      failed={failed}
      onOpen={(id) => navigation?.openWorkspace({ workspaceId: id })}
    />
  );
}
