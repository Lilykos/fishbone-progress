// The Orca plugin worker: runs upstream's index.server.ts through the adapter.
import { createServerContext, registerOrcaRequests, resolveWorkspace, type OrcaServerApi, type PluginCleanup } from "@getpaseo/plugin/server";
import contribute from "../index.server.ts";
import { pluginRoot } from "../server/launcher.ts";
import { openPanel } from "./open-panel.ts";
import { createAttentionWatcher, look, statusFor, RefusedHostCall, type AttentionWorkspace, type Look, type WorkspaceAttention, type WorkspaceList } from "./attention.ts";
import { getNeedsYou, type NeedsYouReport } from "../shared/rpc.ts";
import { handleGetAttention } from "../server/dashboard.ts";
import { readProgress } from "../server/progress-file.ts";
import { findRoot } from "../server/paths.ts";
import { findStore } from "../server/store.ts";
import { migrateStateOnStart } from "../server/state-folder.ts";

type LaunchEvent = { workspaceId: string | null; env: Record<string, string> };
type Hooks = { on(name: "agent.launch.before", handler: (event: LaunchEvent, next: (event?: LaunchEvent) => unknown) => unknown): { dispose(): void } };

let stop: PluginCleanup | void;
let attentionTimer: ReturnType<typeof setInterval> | undefined;
// The last report a panel request built, so several panels don't multiply the
// same scan. Short: a couple of seconds old is stale enough to look again.
const NEEDS_YOU_CACHE_MS = 2_000;
// #97 round 2: the panel request keeps the status bar current even while the
// timer's own host calls are refused, at most once every few seconds.
const STATUS_UPDATE_MS = 3_000;
let statusAt = 0;
// #97 round 3: the panel's direct statusBar.update is not the watcher's host
// wrapper, so name its refusal once here as well.
const statusRefused = new Set<string>();
let needsYou: { at: number; report: NeedsYouReport } | null = null;
// A look already running, so panels that poll together share it rather than
// each scanning every workspace.
let needsYouLook: Promise<NeedsYouReport> | null = null;
// What deactivate undoes (#14): Orca's subscriptions, and a look in flight.
let disposables: { dispose(): void }[] = [];
let looking: Promise<void> | null = null;
let stopping = false;

function keep(registration: unknown) {
  if (registration && typeof (registration as { dispose?: unknown }).dispose === "function") disposables.push(registration as { dispose(): void });
}

const ATTENTION_POLL_MS = 3_000;
// #97 round 2: a refused timer look retries after ten minutes, not every poll.
const ATTENTION_BACKOFF_MS = 10 * 60_000;
let attentionRetryAt = 0;

type Storage = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
type Events = { on(event: "workspace.changed", handler: () => void): { dispose(): void } };

// Orca's workspace.list row, as far as the attention look needs it.
type WorkspaceRow = {
  id: string;
  name: string;
  path: string;
  branch?: string | null;
  hostId: string | null;
  status?: { state?: AttentionWorkspace["state"]; lastActivityAt?: number | null };
};

// Every workspace Orca lists, with what its row says: branch, agent state and
// whether it runs on another computer (#49). A cut list is passed on as
// truncated, so the report never looks complete when it isn't.
async function workspacesOf(orca: OrcaServerApi): Promise<WorkspaceList> {
  const list = (await orca.host.call("workspace.list", { includeStatus: true })) as
    | { workspaces?: WorkspaceRow[]; truncated?: boolean; statusTruncated?: boolean }
    | null;
  return {
    workspaces: (list?.workspaces ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      directory: row.path,
      branch: row.branch ?? null,
      state: row.status?.state,
      lastActivityAt: row.status?.lastActivityAt ?? null,
      remote: row.hostId !== null && row.hostId !== "local",
    })),
    truncated: Boolean(list?.truncated || list?.statusTruncated),
  };
}

// The focused workspace, or null when none is focused. The panel's request and
// the timer use the same host call; the timer's is logged when refused.
async function focusedOf(orca: OrcaServerApi): Promise<string | null> {
  return ((await orca.host.call("workspace.readContext", {})) as { workspaceId?: string } | null)?.workspaceId ?? null;
}

// #97 round 2: the panel's request updates the status bar from the same look.
// It runs inside the request, where Orca accepts the worker's host calls; the
// throttle keeps several panels and a fast poll from calling it repeatedly.
async function updateStatus(orca: OrcaServerApi, result: Look): Promise<void> {
  const now = Date.now();
  if (now - statusAt < STATUS_UPDATE_MS) return;
  statusAt = now;
  try {
    await orca.host.call("statusBar.update", { id: "tidemark", ...statusFor(result) });
    // #97 round 4: a success resets the dedupe, so a later refusal logs again.
    statusRefused.clear();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const key = `statusBar.update\u0000${message}`;
    if (statusRefused.has(key)) return;
    statusRefused.add(key);
    orca.log(`attention: statusBar.update refused: ${message}`);
  }
}

// One workspace's open questions, blockers and run state, as upstream's pills read them.
async function attentionOf(directory: string): Promise<WorkspaceAttention | null> {
  const report = await handleGetAttention({ workspaceId: "", workspaceDirectory: directory }, {});
  if (!report.configured) return null;
  const { dashboard } = await readProgress(findStore(findRoot(directory)).directory);
  return {
    configured: true,
    run: report.run,
    stuck: report.stuck,
    questions: dashboard.questions.open.map(({ id, question, askedAt }) => ({ id, question, askedAt })),
    // Both blocked tickets and blockers the agent flagged are explicit waits.
    blockers: dashboard.stuck.map(({ key, title, since }) => ({ id: key, title, since })),
  };
}

export default function activate(
  orca: OrcaServerApi & { hooks?: Hooks; commands?: { register(id: string, handler: () => unknown): unknown }; storage?: Storage; events?: Events },
): void {
  stopping = false;
  needsYou = null;
  statusAt = 0;
  statusRefused.clear();
  attentionRetryAt = 0;
  // #252: move ~/.local/state/orca-progress to ~/.local/state/tidemark once,
  // before anything reads the state; say in the plugin log when it couldn't.
  const migration = migrateStateOnStart();
  if (migration?.message) orca.log(`state folder: ${migration.message}`);
  const server = createServerContext(orca);
  stop = contribute(server);
  registerOrcaRequests(orca);
  // #49: the panel's Needs you view asks for a report. It is built inside this
  // request: host calls made while serving a panel request succeed, where the
  // timer's calls are refused (#97), so the view never depends on the timer.
  // A short cache keeps several panels from multiplying the same scan.
  server.handle(getNeedsYou, async () => {
    if (needsYou && Date.now() - needsYou.at < NEEDS_YOU_CACHE_MS) return needsYou.report;
    if (!needsYouLook) {
      // #97 round 3: a refused focused-workspace read keeps the last good
      // status bar text; the report still goes out with the elsewhere counts.
      let focusedFailed = false;
      const running = look({
        focused: async () => {
          try {
            return await focusedOf(orca);
          } catch {
            focusedFailed = true;
            return null;
          }
        },
        workspaces: () => workspacesOf(orca),
        read: attentionOf,
      })
        .then((result) => {
          if (!stopping) {
            needsYou = { at: Date.now(), report: result.report };
            // Fire-and-forget: the panel's reply never waits for (or fails
            // with) the status bar host call.
            if (!focusedFailed) void updateStatus(orca, result).catch(() => {});
          }
          return result.report;
        })
        .finally(() => {
          if (needsYouLook === running) needsYouLook = null;
        });
      needsYouLook = running;
    }
    return needsYouLook;
  });
  // Upstream's Command Center item, "Open Tidemark".
  keep(orca.commands?.register("tidemark.open", () => openPanel(pluginRoot())));
  // Paseo's composer pills, outside the panel: the status bar and notifications.
  if (orca.storage) {
    const looked = createAttentionWatcher({
      focused: () => focusedOf(orca),
      workspaces: () => workspacesOf(orca),
      read: attentionOf,
      notify: async (notification) => void (await orca.host.call("notifications.show", notification)),
      status: async (item) => void (await orca.host.call("statusBar.update", { id: "tidemark", ...item })),
      setting: (key) => orca.settings.get(key),
      storage: orca.storage,
      log: (message) => orca.log(message),
    });
    const poll = () => {
      if (looking || stopping || Date.now() < attentionRetryAt) return;
      looking = looked
        .tick()
        .then(() => {
          attentionRetryAt = 0;
        })
        .catch((error) => {
          if (error instanceof RefusedHostCall) {
            // #97 round 2: the host refused the timer's calls. The watcher
            // named the call once; try again in ten minutes, not every poll.
            attentionRetryAt = Date.now() + ATTENTION_BACKOFF_MS;
            return;
          }
          orca.log(`attention: ${error instanceof Error ? error.message : error}`);
        })
        .finally(() => (looking = null));
    };
    poll();
    attentionTimer = setInterval(poll, ATTENTION_POLL_MS);
    keep(orca.events?.on("workspace.changed", poll));
  }
  // Paseo names an agent's workspace in PASEO_AGENT_CWD; this does the same for
  // agents Orca starts, so a subagent in its own checkout still records on its
  // agent's dashboard (server/paths.ts, progressRoot). It is named
  // PROGRESS_AGENT_CWD, not ORCA_-prefixed: the ORCA_ name was the only key in
  // the change Orca ignored (`Invalid key in record`, #162). It deliberately does not choose a
  // dashboard (#90 fix round 1): ORCA_PROGRESS_DASHBOARD is the coordinator's
  // own choice and is passed in the worker's brief with `--dashboard`, so
  // inheriting a value here could silently send a worker to the coordinator's
  // log. Whatever env Orca already gives the launch is left exactly as it is.
  keep(orca.hooks?.on("agent.launch.before", async (event, next) => {
    if (!event.workspaceId) return next();
    // Never in an agent's way: any failure here starts it unchanged.
    const workspace = await resolveWorkspace(orca, event.workspaceId, { fromOrcaEvent: true }).catch(() => null);
    if (!workspace || "unavailable" in workspace) return next();
    return next({ ...event, env: { ...event.env, PROGRESS_AGENT_CWD: workspace.directory } });
  }));
}

export async function deactivate(): Promise<void> {
  stopping = true;
  needsYou = null;
  needsYouLook = null;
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
