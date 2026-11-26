// Orca stand-in for `@getpaseo/plugin/client`: the hooks and types upstream's
// client imports, over an Orca HTML panel's global `orca`. The React-free
// parts live in client-core.ts.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useSyncExternalStore, type ComponentType } from "react";
import type { ZodType } from "zod";
import { callPluginRpc, type PluginRpcContract, type SettingsDefinition } from "./plugin.ts";
import {
  createFocusStore,
  createSettingsStore,
  orcaFrame,
  type AgentOwnerLookup,
  type AgentSnapshot,
  type SettingsState,
  type WorkspaceSnapshot,
} from "./client-core.ts";

export type { SettingsState } from "./client-core.ts";
export type { AgentOwnerLookup } from "./client-core.ts";
export { orcaFrame } from "./client-core.ts";


// Upstream's theme colors, as Orca's theme variables. Each has the value
// Orca's dark theme would give as a fallback, in case Orca renames one.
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
    statusSuccess: "var(--orca-success, #30a46c)",
    statusWarning: "var(--orca-warning, #e2a336)",
    statusDanger: "var(--orca-destructive, #e5484d)",
  },
};

export interface PluginHostProps {
  theme: PluginTheme;
  host: { id: string; label: string };
  layout: { compact: boolean; platform: "ios" | "android" | "web"; width?: number; height?: number };
}
export interface PluginNavigation {
  readonly openBrowser?: (input: { readonly url: string; readonly workspaceId: string; readonly serverId?: string }) => void;
  readonly openAgent: (input: { readonly agentId: string; readonly serverId?: string }) => void;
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
export type PluginTimelineTransformerContribution<Item = unknown> = { id: string; query: unknown; transform(item: any): Item | null | undefined };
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
  addFilePanel(contribution: { id: string; title: string; icon?: PluginIcon; files: { extensions: string[] }; Component: ComponentType<PluginFilePanelProps> }): () => void;
  addSettingsScreen(contribution: { id: string; title: string; icon?: PluginIcon; Component: ComponentType<PluginSurfaceProps> }): () => void;
  addTimelineTransformer(contribution: unknown): () => void;
  addTimelineRenderer(contribution: { kind: string; version: number; schema: unknown; Component: ComponentType<PluginTimelineItemProps<any>> }): () => void;
  addComposerPill(contribution: { id: string; workspaceId: string; agentId?: string; button: PluginButton }): PluginButtonRegistration;
  paseo: { agents: PaseoDirectory; workspaces: PaseoDirectory };
  openPanel(id: string, options: { workspaceId: string; location?: string }): void;
  openSettings(id?: string): void;
  rpc<C extends PluginRpcContract>(contract: C, input: unknown): Promise<any>;
  [key: string]: any;
}

function request(name: string, input: unknown): Promise<unknown> {
  return orcaFrame().plugin.request(name, input);
}

export function useRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(contract: PluginRpcContract<InputSchema, OutputSchema>) {
  return useCallback((input: Parameters<typeof callPluginRpc<InputSchema, OutputSchema>>[2]) => callPluginRpc(contract, request, input), [contract]);
}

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

let focusStore: ReturnType<typeof createFocusStore> | undefined;

// The workspace focused in Orca, by id; the panel host shows its progress.
export function useFocusedWorkspace(): string | null {
  if (!focusStore) {
    focusStore = createFocusStore(orcaFrame());
    void focusStore.load();
  }
  return useSyncExternalStore(focusStore.subscribe, focusStore.get);
}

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
    agentId: owner.agentId,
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
    queryKey: ["adapter", "agent", lookup.agentId, lookup.workspaceId ?? "", lookup.agentKind ?? "", lookup.nativeAgentId ?? ""],
    queryFn: async () => (await request("adapter.agent", agentInput(lookup))) as AgentSnapshot | { ambiguous: true } | null,
    refetchInterval: SNAPSHOT_POLL_MS * 2,
    // A ticket without a recorded agent has nothing to ask about.
    enabled: Boolean(lookup.agentId),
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
  return answered(lookupOf(owner).agentId, useQuery(agentQuery(owner)));
}

// The run's working tickets can change between polls, which `useQueries` allows.
export function useAgentQueries(owners: Array<string | AgentOwnerLookup>): AgentQuery[] {
  const queries = useQueries({ queries: owners.map(agentQuery) });
  return queries.map((query, index) => answered(lookupOf(owners[index]).agentId, query));
}

export async function openExternalUrl(url: string): Promise<void> {
  await orcaFrame().host.call("shell.openExternal", { url });
}

// The bytes of files Orca opened in this plugin's custom editor, by path; the
// editor host registers them (adapter/host.tsx, mountFile).
const fileBytes = new Map<string, { bytes: ArrayBuffer; type: string }>();
export function registerFileBytes(path: string, bytes: ArrayBuffer, type: string) {
  fileBytes.set(path, { bytes, type });
}

export function useFileUrl(file: PluginFile): { status: "loading" } | { status: "error"; error: Error } | { status: "ready"; url: string } {
  const entry = fileBytes.get(file.path);
  const url = useMemo(() => (entry ? URL.createObjectURL(new Blob([entry.bytes], { type: entry.type })) : null), [entry]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  if (!url) return { status: "error", error: new Error("This file isn't open in Orca.") };
  return { status: "ready", url };
}

// Types only: upstream's client/directory.ts derives Paseo's client types
// from it. Nothing in Orca calls it.
type PaseoDirectory = {
  subscribe(handler: (update: any) => void): () => void;
  list(options?: any): Promise<{ entries: any[]; pageInfo: { hasMore: boolean; nextCursor?: string | null }; subscription?: { subscribe(observer: { snapshot(snapshot: any): void; update(message: any): void; error?(error: unknown): void }): () => void; release(): Promise<void> } }>;
};
export declare function getPaseoClient(serverId: string): { agents: PaseoDirectory; workspaces: PaseoDirectory };
