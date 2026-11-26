// The Orca plugin worker: runs upstream's index.server.ts through the adapter.
import { createServerContext, registerOrcaRequests, resolveWorkspace, type OrcaServerApi, type PluginCleanup } from "@getpaseo/plugin/server";
import contribute from "../index.server.ts";
import { pluginRoot } from "../server/launcher.ts";
import { openPanel } from "./open-panel.ts";
import { createAttentionWatcher, type WorkspaceAttention } from "./attention.ts";
import { handleGetAttention } from "../server/dashboard.ts";
import { readProgress } from "../server/progress-file.ts";
import { findRoot } from "../server/paths.ts";
import { findStore } from "../server/store.ts";

type LaunchEvent = { workspaceId: string | null; env: Record<string, string> };
type Hooks = { on(name: "agent.launch.before", handler: (event: LaunchEvent, next: (event?: LaunchEvent) => unknown) => unknown): { dispose(): void } };

let stop: PluginCleanup | void;
let attentionTimer: ReturnType<typeof setInterval> | undefined;
// What deactivate undoes (#14): Orca's subscriptions, and a look in flight.
let disposables: { dispose(): void }[] = [];
let looking: Promise<void> | null = null;
let stopping = false;

function keep(registration: unknown) {
  if (registration && typeof (registration as { dispose?: unknown }).dispose === "function") disposables.push(registration as { dispose(): void });
}

const ATTENTION_POLL_MS = 3_000;

type Storage = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
type Events = { on(event: "workspace.changed", handler: () => void): { dispose(): void } };

// One workspace's open questions, stuck count and run state, as upstream's pills read them.
async function attentionOf(directory: string): Promise<WorkspaceAttention | null> {
  const report = await handleGetAttention({ workspaceId: "", workspaceDirectory: directory }, {});
  if (!report.configured) return null;
  const { dashboard } = await readProgress(findStore(findRoot(directory)).directory);
  return { configured: true, run: report.run, stuck: report.stuck, questions: dashboard.questions.open.map(({ id, question }) => ({ id, question })) };
}

export default function activate(
  orca: OrcaServerApi & { hooks?: Hooks; commands?: { register(id: string, handler: () => unknown): unknown }; storage?: Storage; events?: Events },
): void {
  stopping = false;
  stop = contribute(createServerContext(orca));
  registerOrcaRequests(orca);
  // Upstream's Command Center item, "Open Progress".
  keep(orca.commands?.register("progress.open", () => openPanel(pluginRoot())));
  // Paseo's composer pills, outside the panel: the status bar and notifications.
  if (orca.storage) {
    const watcher = createAttentionWatcher({
      focused: async () => ((await orca.host.call("workspace.readContext", {})) as { workspaceId?: string } | null)?.workspaceId ?? null,
      workspaces: async () => {
        const list = (await orca.host.call("workspace.list", {})) as { workspaces?: { id: string; name: string; path: string; hostId: string | null }[] } | null;
        return (list?.workspaces ?? []).filter((row) => row.hostId === null || row.hostId === "local").map((row) => ({ id: row.id, name: row.name, directory: row.path }));
      },
      read: attentionOf,
      notify: async (notification) => void (await orca.host.call("notifications.show", notification)),
      status: async (item) => void (await orca.host.call("statusBar.update", { id: "progress", ...item })),
      setting: (key) => orca.settings.get(key),
      storage: orca.storage,
    });
    const look = () => {
      if (looking || stopping) return;
      looking = watcher
        .tick()
        .catch((error) => orca.log(`attention: ${error instanceof Error ? error.message : error}`))
        .finally(() => (looking = null));
    };
    look();
    attentionTimer = setInterval(look, ATTENTION_POLL_MS);
    keep(orca.events?.on("workspace.changed", look));
  }
  // Paseo names an agent's workspace in PASEO_AGENT_CWD; this does the same for
  // agents Orca starts, so a subagent in its own checkout still records on its
  // agent's dashboard (server/paths.ts, progressRoot).
  keep(orca.hooks?.on("agent.launch.before", async (event, next) => {
    if (!event.workspaceId) return next();
    // Never in an agent's way: any failure here starts it unchanged.
    const workspace = await resolveWorkspace(orca, event.workspaceId).catch(() => null);
    if (!workspace || "unavailable" in workspace) return next();
    return next({ ...event, env: { ...event.env, ORCA_PROGRESS_AGENT_CWD: workspace.directory } });
  }));
}

export async function deactivate(): Promise<void> {
  stopping = true;
  if (attentionTimer) clearInterval(attentionTimer);
  attentionTimer = undefined;
  for (const registration of disposables.splice(0)) {
    try {
      registration.dispose();
    } catch {
      // Orca may have dropped it already.
    }
  }
  await looking;
  await stop?.();
}
