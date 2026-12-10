// Orca stand-in for `@getpaseo/plugin/client`: the hooks and types upstream's
// client imports, over an Orca HTML panel's global `orca`. The React-free
// parts live in client-core.ts.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore, type ComponentType } from "react";
import type { ZodType } from "zod";
import { callPluginRpc, type PluginRpcContract, type SettingsDefinition } from "./plugin.ts";
import {
  createSettingsStore,
  orcaFrame,
  ownerKey,
  type AgentOwnerLookup,
  type AgentSnapshot,
  type SettingsState,
  type WorkspaceSnapshot,
} from "./client-core.ts";

export type { SettingsState } from "./client-core.ts";
export type { AgentOwnerLookup } from "./client-core.ts";
export { orcaFrame } from "./client-core.ts";


// Upstream's theme colors, as Orca's theme variables. Each has the value
// Orca's dark theme would give as a fallback, in case Orca renames one. Orca has no
// status colours, so those are the fishbone family's (panel/fishbone-tokens.css),
// with the same values as fallbacks (client/contrast.test.ts keeps them equal).
export interface PluginTheme {
  readonly colors: {
    readonly surface0: string;
    readonly surface1: string;
    readonly surface2: string;
    readonly border: string;
    readonly foreground: string;
    readonly foregroundMuted: string;
    readonly accent: string;
    readonly accentForeground: string;
    readonly statusSuccess: string;
    readonly statusWarning: string;
    readonly statusDanger: string;
  };
}
export const orcaTheme: PluginTheme = {
  colors: {
    surface0: "var(--orca-background)",
    surface1: "var(--orca-card, var(--orca-background))",
    surface2: "var(--orca-muted, var(--orca-card))",
    border: "var(--orca-border)",
    foreground: "var(--orca-foreground)",
    foregroundMuted: "var(--orca-muted-foreground)",
    accent: "var(--orca-primary)",
    accentForeground: "var(--orca-primary-foreground)",
    statusSuccess: "var(--fb-success, #30a46c)",
    statusWarning: "var(--fb-warning, #e2a336)",
    statusDanger: "var(--fb-danger, var(--orca-destructive, #e5484d))",
  },
};

export interface PluginHostProps {
  theme: PluginTheme;
  host: { id: string; label: string };
  layout: { compact: boolean; platform: "ios" | "android" | "web"; width?: number; height?: number };
}
export interface PluginNavigation {
  // #309: upstream's optional `openBrowser` is deliberately absent here.
  // The Orca host (adapter/host.tsx) never supplied it — links open through
  // `openExternalUrl` (`shell.openExternal`) instead — so the type member
  // and its one caller branch (`client/attachments.tsx`) were unreachable
  // under Orca and are removed rather than left as a silent dead path.
  // A terminal claim names its terminal instead of a session (#168).
  readonly openAgent: (input: { readonly agentId?: string; readonly terminalId?: string; readonly agentKind?: string; readonly serverId?: string }) => void;
  readonly openWorkspace: (input: { readonly workspaceId: string; readonly serverId?: string }) => void;
}
export interface PluginSurfaceProps extends PluginHostProps {
  readonly navigation?: PluginNavigation;
}
export interface PluginTab {
  setModified(modified: boolean): void;
  readonly state: unknown;
  setState(state: unknown): void;
}
export interface PluginPanelProps<Params> extends PluginSurfaceProps {
  workspaceId: string;
  readonly params: Readonly<Params>;
  revision: number;
  tab: PluginTab;
}
export type PluginWorkspacePanelParams = Record<string, never>;
export interface PluginWorkspacePanelProps extends PluginPanelProps<PluginWorkspacePanelParams> {
  context: "workspace";
}
export interface PluginFile {
  readonly path: string;
  readonly workspaceId: string;
  readonly size: number;
}
export interface PluginFilePanelProps extends PluginPanelProps<{ readonly path: string }> {
  file: PluginFile;
}
export interface PluginTimelineItemProps<Data = unknown> extends PluginHostProps {
  agentId: string;
  item: { type: "plugin"; kind: string; version: number; data: Data };
  timestamp: Date;
}
// SDK stand-in, retained for upstream compat (#309): the shape of a
// timeline transformer contribution. Nothing in this repo registers one
// and `addTimelineTransformer` below takes `unknown`, so this type is
// definition-only today; it stays because it names the Paseo SDK surface
// the adapter stands in for, not because any caller uses it.
export type PluginTimelineTransformerContribution<Item = unknown> = { id: string; query: unknown; transform(item: unknown): Item | null | undefined };
export type PluginIcon = string | { svg: string };

// Upstream's composer pills (client/pills.tsx). The host draws them as a strip
// at the top of the panel, since Orca has no message box to put them over.
export interface PluginButtonIconProps extends PluginHostProps {
  size: number;
  color: string;
  workspaceId: string;
  agentId?: string;
}
export interface PluginButtonContentProps extends PluginHostProps {
  workspaceId: string;
  agentId?: string;
  close(): void;
  openPanel(id: string, options?: { workspaceId?: string; location?: string }): void;
}
export type PluginButton = {
  label: string;
  icon?: string | ComponentType<PluginButtonIconProps>;
  tone?: string;
  content?: ComponentType<PluginButtonContentProps>;
  onPress?(): void;
  [key: string]: unknown;
};
// What addComposerPill returns: a handle to change or remove the pill.
export type PluginButtonRegistration = { update(button: Partial<PluginButton>): void; remove(): void };

// The client context upstream's index.client.tsx contributes to; adapter/host.tsx implements it.
export interface PluginClientContext {
  addWorkspacePanel(contribution: {
    id: string;
    title: string;
    icon: PluginIcon;
    locations?: readonly string[];
    Component: ComponentType<PluginWorkspacePanelProps>;
  }): () => void;
  addCommandCenterItem(contribution: { id: string; title: string; icon?: PluginIcon; keywords?: string[]; context?: string; onSelect(input: { openPanel(id: string, options?: object): void }): void }): () => void;
  // SDK stand-in, intentionally no-op under Orca (#309): accepted so
  // upstream's contribution calls type-check and run, remembered nowhere
  // (adapter/host.tsx). Orca's panel contributes no file editors.
  addFilePanel(contribution: { id: string; title: string; icon?: PluginIcon; files: { extensions: string[] }; Component: ComponentType<PluginFilePanelProps> }): () => void;
  addSettingsScreen(contribution: { id: string; title: string; icon?: PluginIcon; Component: ComponentType<PluginSurfaceProps> }): () => void;
  // SDK stand-ins, intentionally no-op under Orca (#309): Orca agents run
  // in terminals, so there is no chat timeline to transform or draw rows
  // in. Nothing in production registers either.
  addTimelineTransformer(contribution: unknown): () => void;
  // PluginTimelineItemProps<any>: the item type is the contributor's, erased at this SDK surface (#310).
  addTimelineRenderer(contribution: { kind: string; version: number; schema: unknown; Component: ComponentType<PluginTimelineItemProps<any>> }): () => void;
  addComposerPill(contribution: { id: string; workspaceId: string; agentId?: string; button: PluginButton }): PluginButtonRegistration;
  openPanel(id: string, options: { workspaceId: string; location?: string }): void;
  openSettings(id?: string): void;
  rpc<C extends PluginRpcContract>(contract: C, input: unknown): Promise<unknown>;
  [key: string]: unknown;
}

function request(name: string, input: unknown): Promise<unknown> {
  return orcaFrame().plugin.request(name, input);
}

export function useRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(contract: PluginRpcContract<InputSchema, OutputSchema>) {
  return useCallback((input: Parameters<typeof callPluginRpc<InputSchema, OutputSchema>>[2]) => callPluginRpc(contract, request, input), [contract]);
}

// createSettingsStore<any>: stores are keyed by definition identity, the schema type is erased (#310).
const settingsStores = new Map<string, ReturnType<typeof createSettingsStore<any>>>();

export function useSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): SettingsState<Schema> {
  let store = settingsStores.get(definition.id);
  if (!store) {
    store = createSettingsStore(orcaFrame(), definition);
    settingsStores.set(definition.id, store);
    void store.load();
  }
  return useSyncExternalStore(store.subscribe, store.get) as SettingsState<Schema>;
}

// #309: upstream's `useFocusedWorkspace` hook is deleted — it had zero
// callers in production or tests (the panel host tracks focus itself in
// adapter/host.tsx). Its machinery is NOT deleted: `createFocusStore`
// (client-core.ts) is still built by adapter/host.tsx and tested in
// adapter/client.test.ts. (`useSettings` above shares only the `emitter`
// helper with it, via the separate `createSettingsStore`.)

const SNAPSHOT_POLL_MS = 3_000;

// `enabled: false` is for a caller that has no workspace to ask about yet (a
// ticket with no claim, #74): it asks Orca for nothing until it does.
export function useWorkspace<T>(workspaceId: string, select: (workspace: WorkspaceSnapshot) => T, options?: { enabled?: boolean }): T | null {
  const query = useQuery({
    queryKey: ["adapter", "workspace", workspaceId],
    queryFn: async () => (await request("adapter.workspace", { workspaceId })) as WorkspaceSnapshot | null,
    refetchInterval: SNAPSHOT_POLL_MS,
    enabled: options?.enabled ?? true,
  });
  return query.data ? select(query.data) : null;
}

// #279: the local workspace Orca lists at a path a claim recorded, asked of the
// worker and polled like useWorkspace. A failed answer keeps the last one, so a
// poll that fails does not drop the row's link.
export type ListedWorkspace = { id: string; name: string; path: string };
export function useWorkspaceByPath(path: string | undefined): ListedWorkspace | null {
  const query = useQuery({
    queryKey: ["adapter", "workspace-by-path", path ?? ""],
    queryFn: async () => (await request("adapter.workspace-by-path", { path })) as ListedWorkspace | null,
    refetchInterval: SNAPSHOT_POLL_MS,
    enabled: Boolean(path),
  });
  return query.data ?? null;
}

export function useAgent<T>(owner: string | AgentOwnerLookup, select: (agent: AgentSnapshot) => T): T | null {
  const { snapshot } = useAgentQuery(owner);
  return snapshot ? select(snapshot) : null;
}

// A ticket's agent, and whether Orca has answered yet. `snapshot` is null while
// `pending`, so a first poll is never mistaken for "no session" (#48).
// `ambiguous` is the worker saying the claim's workspace has several agents of its
// kind: no row, but not a gone session either (#96 N1).
export type AgentQuery = { pending: boolean; snapshot: AgentSnapshot | null; ambiguous: boolean };

function lookupOf(owner: string | AgentOwnerLookup): AgentOwnerLookup {
  return typeof owner === "string" ? { agentId: owner } : owner;
}

// The lookup exactly as the worker takes it (#96): a claim's workspace, kind and
// native session id only when they exist, so a pre-#96 claim asks as it did.
function agentInput(owner: AgentOwnerLookup) {
  return {
    ...(owner.agentId ? { agentId: owner.agentId } : {}),
    ...(owner.terminalId ? { terminalId: owner.terminalId } : {}),
    ...(owner.workspaceId ? { workspaceId: owner.workspaceId } : {}),
    ...(owner.agentKind ? { agentKind: owner.agentKind } : {}),
    ...(owner.nativeAgentId ? { nativeAgentId: owner.nativeAgentId } : {}),
  };
}

function agentQuery(owner: string | AgentOwnerLookup) {
  const lookup = lookupOf(owner);
  return {
    // One cache entry per distinct owner record: two tickets belonging to the
    // same session share a poll, and a re-claimed ticket asks again.
    queryKey: ["adapter", "agent", lookup.agentId ?? "", lookup.terminalId ?? "", lookup.workspaceId ?? "", lookup.agentKind ?? "", lookup.nativeAgentId ?? ""],
    queryFn: async () => (await request("adapter.agent", agentInput(lookup))) as AgentSnapshot | { ambiguous: true } | null,
    refetchInterval: SNAPSHOT_POLL_MS * 2,
    // A ticket without a recorded agent or terminal has nothing to ask about.
    enabled: Boolean(lookup.agentId || lookup.terminalId),
  };
}

// `{ ambiguous: true }` is the worker's uncertainty marker (#96 N1); everything
// else is a snapshot or nothing.
function answered(agentId: string, query: { isPending: boolean; data: unknown }): AgentQuery {
  const reply = query.data ?? null;
  const ambiguous = Boolean(reply) && typeof reply === "object" && (reply as { ambiguous?: unknown }).ambiguous === true;
  return {
    pending: Boolean(agentId) && query.isPending,
    // An uncertain answer is no snapshot at all, so no mark, workspace or agent
    // line is drawn from it.
    snapshot: !ambiguous && reply ? (reply as AgentSnapshot) : null,
    ambiguous: Boolean(agentId) && ambiguous,
  };
}

export function useAgentQuery(owner: string | AgentOwnerLookup): AgentQuery {
  return answered(ownerKey(lookupOf(owner)), useQuery(agentQuery(owner)));
}

// The run's working tickets can change between polls, which `useQueries` allows.
export function useAgentQueries(owners: Array<string | AgentOwnerLookup>): AgentQuery[] {
  const queries = useQueries({ queries: owners.map(agentQuery) });
  return queries.map((query, index) => answered(ownerKey(lookupOf(owners[index]!)), query));
}

export async function openExternalUrl(url: string): Promise<void> {
  await orcaFrame().host.call("shell.openExternal", { url });
}
