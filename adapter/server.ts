// Orca stand-in for `@getpaseo/plugin/server`: runs upstream's index.server.ts
// inside an Orca plugin worker. RPC handlers become `orca.panels.handle`
// handlers, and registered settings read Orca's plugin settings.
//
// No `defineAgentTool` export: upstream's server/tool.ts checks for it and
// leaves the Progress agent tools off, because Orca plugins can't contribute
// tools to agents. Agents use the `orca-progress` command instead.
import type { output as ZodOutput, ZodType } from "zod";
import type { PluginRpcContract, SettingsDefinition } from "./plugin.ts";

type Disposable = { dispose(): void };

// The slice of Orca's worker API (`orca` in `activate(orca)`) the adapter calls.
export interface OrcaServerApi {
  panels: { handle(name: string, handler: (input: unknown, context: unknown) => unknown): Disposable };
  host: { call(method: string, params?: unknown): Promise<unknown> };
  settings: { get(key: string): Promise<unknown>; onDidChange(listener: (change: { key: string }) => void): Disposable };
  log(message: string): void;
}

export type PluginCleanup = () => void | Promise<void>;
// Upstream reads `paseo` only to ask whether Paseo's agent tools are on. There
// is no Paseo in Orca, so it is always undefined.
export interface PluginHandlerContext {
  paseo?: undefined;
}
export type PluginSettingsState<Schema extends ZodType> =
  | { status: "ready"; revision: string; values: ZodOutput<Schema> }
  | { status: "invalid"; revision: string; error: string };
export interface PluginSettings<Schema extends ZodType> {
  read(): Promise<PluginSettingsState<Schema>>;
  subscribe(listener: (state: PluginSettingsState<Schema>) => void | Promise<void>): PluginCleanup;
}
export interface PluginServerContext {
  handle<InputSchema extends ZodType, OutputSchema extends ZodType>(
    contract: PluginRpcContract<InputSchema, OutputSchema>,
    handler: (input: ZodOutput<InputSchema>, context: PluginHandlerContext) => unknown,
  ): void;
  registerSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): PluginSettings<Schema>;
  // Paseo's agent lifecycle hooks. Orca has no Paseo agent sessions, so nothing
  // ever fires them: upstream's tool.ts registers one, and it simply never runs.
  before(name: string, handler: (input: any) => unknown): PluginCleanup;
  after(name: string, handler: (input: any) => unknown): PluginCleanup;
}
export type PluginServerContribution = (server: PluginServerContext) => PluginCleanup | void;
// Types upstream's tool files name; nothing in Orca produces them.
export type AgentToolContext = never;
export type AgentToolDefinition = never;
export type AgentToolResult = never;
export type PluginSessionOpenRequest = never;

// Orca hands a thrown error's `code` to the panel when it is a host error code.
export class RequestError extends Error {
  readonly code: "invalid_params" | "unavailable";
  constructor(code: "invalid_params" | "unavailable", message: string) {
    super(message);
    this.code = code;
  }
}

type WorkspaceRow = { id: string; path: string; hostId: string | null };

// The directory of a workspace Orca lists on this computer. A panel names a
// workspace by id, and the worker never reads a path the panel sends.
export async function resolveWorkspace(orca: OrcaServerApi, workspaceId: string): Promise<{ directory: string } | { unavailable: "remote" | "unknown" }> {
  const list = (await orca.host.call("workspace.list", {})) as { workspaces?: WorkspaceRow[] } | undefined;
  const row = list?.workspaces?.find((workspace) => workspace.id === workspaceId);
  if (!row) return { unavailable: "unknown" };
  if (row.hostId !== null && row.hostId !== "local") return { unavailable: "remote" };
  return { directory: row.path };
}

const UNAVAILABLE = {
  unknown: "This isn't a workspace Orca knows on this computer.",
  remote: "Progress isn't available for remote workspaces yet.",
};

export function createServerContext(orca: OrcaServerApi): PluginServerContext {
  return {
    before: () => () => {},
    after: () => () => {},
    handle(contract, handler) {
      orca.panels.handle(contract.name, async (raw) => {
        const parsed = await contract.input.safeParseAsync(raw ?? {});
        if (!parsed.success) throw new RequestError("invalid_params", parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; "));
        const input = parsed.data as Record<string, unknown>;
        if (typeof input.workspaceId === "string") {
          const workspace = await resolveWorkspace(orca, input.workspaceId);
          if ("unavailable" in workspace) throw new RequestError("unavailable", UNAVAILABLE[workspace.unavailable]);
          input.workspaceDirectory = workspace.directory;
        }
        return handler(input as never, {});
      });
    },
    registerSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): PluginSettings<Schema> {
      const fields = Object.keys((definition.schema as unknown as { shape?: object }).shape ?? {});
      const prefix = `${definition.id}.`;
      const read = async (): Promise<PluginSettingsState<Schema>> => {
        const stored: Record<string, unknown> = {};
        for (const field of fields) {
          const value = await orca.settings.get(prefix + field);
          if (value !== undefined) stored[field] = value;
        }
        const revision = JSON.stringify(stored);
        const parsed = definition.schema.safeParse(stored);
        if (!parsed.success) return { status: "invalid", revision, error: parsed.error.message };
        return { status: "ready", revision: JSON.stringify(parsed.data), values: parsed.data };
      };
      return {
        read,
        subscribe(listener) {
          const subscription = orca.settings.onDidChange(({ key }) => {
            if (key.startsWith(prefix)) void read().then(listener);
          });
          return () => subscription.dispose();
        },
      };
    },
  };
}
