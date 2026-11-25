// The Orca plugin worker: runs upstream's index.server.ts through the adapter.
import { createServerContext, registerOrcaRequests, resolveWorkspace, type OrcaServerApi, type PluginCleanup } from "@getpaseo/plugin/server";
import contribute from "../index.server.ts";
import { pluginRoot } from "../server/launcher.ts";
import { openPanel } from "./open-panel.ts";

type LaunchEvent = { workspaceId: string | null; env: Record<string, string> };
type Hooks = { on(name: "agent.launch.before", handler: (event: LaunchEvent, next: (event?: LaunchEvent) => unknown) => unknown): { dispose(): void } };

let stop: PluginCleanup | void;

export default function activate(orca: OrcaServerApi & { hooks?: Hooks; commands?: { register(id: string, handler: () => unknown): unknown } }): void {
  stop = contribute(createServerContext(orca));
  registerOrcaRequests(orca);
  // Upstream's Command Center item, "Open Progress".
  orca.commands?.register("progress.open", () => openPanel(pluginRoot()));
  // Paseo names an agent's workspace in PASEO_AGENT_CWD; this does the same for
  // agents Orca starts, so a subagent in its own checkout still records on its
  // agent's dashboard (server/paths.ts, progressRoot).
  orca.hooks?.on("agent.launch.before", async (event, next) => {
    if (!event.workspaceId) return next();
    const workspace = await resolveWorkspace(orca, event.workspaceId);
    if ("unavailable" in workspace) return next();
    return next({ ...event, env: { ...event.env, ORCA_PROGRESS_AGENT_CWD: workspace.directory } });
  });
}

export async function deactivate(): Promise<void> {
  await stop?.();
}
