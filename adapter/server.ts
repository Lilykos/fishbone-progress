// Orca stand-in for `@getpaseo/plugin/server`: runs upstream's index.server.ts
// inside an Orca plugin worker. RPC handlers become `orca.panels.handle`
// handlers, and registered settings read Orca's plugin settings.
//
// Orca agents use the `fishbone-progress` command; it has no agent tool API.
import { realpath } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { canonicalForCompare, findRoot, isInside } from "../server/paths.ts";
import { appendProgress, readLatestRun, readProgress, type EventDraft } from "../server/progress-file.ts";
import { deliverableFilePath, readDeliverablePage, readVerifiedPage } from "../server/open.ts";
import { openVerified, type OpenedFile } from "../server/safe-open.ts";
import { attachmentsFolder } from "../server/snapshot.ts";
import { findStore, saveRunCopy } from "../server/store.ts";
import { planAnswer } from "../server/cli.ts";
import { messageOf } from "../client/errors.ts";
import type { Question } from "../shared/dashboard.ts";
import type { ProgressEvent } from "../shared/events.ts";
import { MAX_PAGE_BYTES, replyBytes, type PageRead, type PageReply } from "../shared/page.ts";
import { planReview, reviewRequest, type ReviewReply } from "../shared/rpc.ts";
import type { output as ZodOutput, ZodType } from "zod";
import type { PluginRpcContract, SettingsDefinition } from "./plugin.ts";
import { agentSnapshot, answerReply, focusedWorkspaceId, HOST_TIMED_OUT, isLocalWorkspace, timedHostCall, workspaceSnapshot, type AnswerUnavailable, type OrcaWorkspaceRow } from "./client-core.ts";

// The worker's workspace surface (#300): the one row type, local-host
// predicate, host-call bound and focused reader — defined with client-core
// (the panel side shares them) and re-exported here beside listWorkspaces.
export { focusedWorkspaceId, HOST_CALL_TIMEOUT_MS, isLocalWorkspace, type OrcaWorkspaceRow } from "./client-core.ts";

type Disposable = { dispose(): void };

// The slice of Orca's worker API (`orca` in `activate(orca)`) the adapter calls.
export interface OrcaServerApi {
  panels: { handle(name: string, handler: (input: unknown, context: unknown) => unknown): Disposable };
  host: {
    call(method: string, params?: unknown): Promise<unknown>;
    // Orca's own feature detection (host API 1.2): whether this Orca offers a
    // method on this surface. Missing on an older Orca, where a call is the only
    // way to find out.
    has?(method: string): boolean;
  };
  settings: { get(key: string): Promise<unknown>; onDidChange(listener: (change: { key: string }) => void): Disposable };
  log(message: string): void;
}

export type PluginCleanup = () => void | Promise<void>;
export interface PluginHandlerContext {
  paseo?: unknown;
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

}
// SDK stand-in surface (#309): the shape of a server contribution (what
// index.server.ts's default export is). No in-repo caller names this type —
// the worker wires the contribution by importing the default — so it is
// retained and labelled as part of the mirrored `@getpaseo/plugin/server`
// surface rather than deleted on scan evidence alone.
export type PluginServerContribution = (server: PluginServerContext) => PluginCleanup | void;
// Orca hands a thrown error's `code` to the panel when it is a host error code.
export class RequestError extends Error {
  readonly code: "invalid_params" | "unavailable";
  constructor(code: "invalid_params" | "unavailable", message: string) {
    super(message);
    this.code = code;
  }
}

// A path as the filesystem means it, compared by string so a claim's pane
// path meets the path `workspace.list` names (#96 F3): `canonicalForCompare`
// in server/paths.ts (#296), the one implementation -- cache included, and
// with no caching of a path that isn't there yet -- under the name the
// workspace lookups in this file already use.
const canonicalPath = canonicalForCompare;

export type WorkspaceListPayload = {
  workspaces: OrcaWorkspaceRow[];
  truncated: boolean;
  statusTruncated?: boolean;
  // The call never answered: workspaces is empty and truncated, so callers
  // read it as unknown rather than as a complete empty list.
  timedOut?: boolean;
};

// Every workspace Orca lists, normalized to the one row type: branch and
// hostId always present (null when Orca omits them). Unanswered degrades to
// an empty, truncated list; refused throws.
export async function listWorkspaces(
  orca: OrcaServerApi,
  { includeStatus = false }: { includeStatus?: boolean } = {},
): Promise<WorkspaceListPayload> {
  const listed = await timedHostCall(
    orca.host.call("workspace.list", includeStatus ? { includeStatus: true } : {}) as Promise<{
      workspaces?: Partial<OrcaWorkspaceRow>[];
      truncated?: boolean;
      statusTruncated?: boolean;
    } | null>,
  );
  if (listed === HOST_TIMED_OUT) return { workspaces: [], truncated: true, timedOut: true };
  return {
    workspaces: (listed?.workspaces ?? []).filter((row) => typeof row?.id === "string" && typeof row.path === "string").map((row) => ({ ...row, name: row.name ?? row.id, branch: row.branch ?? null, hostId: row.hostId ?? null }) as OrcaWorkspaceRow),
    truncated: Boolean(listed?.truncated),
    ...(listed?.statusTruncated ? { statusTruncated: true } : {}),
  };
}

// The directory of a workspace Orca lists on this computer. A panel names a
// workspace by id, and the worker never reads a path the panel sends.
//
// An Orca launch event names a worktree `<repoId>::<path>`, as Orca's CLI does,
// while workspace.list calls the same worktree `identity:…` (#162). With
// `fromOrcaEvent`, that form resolves to the listed local row with that path,
// so the directory is still one Orca lists. A panel never gets that form: its
// ids are the ones workspace.list names.
//
// A cut (or unanswered) list that doesn't name the workspace is "unknown" to
// retry, never proof of absence and never remote: only a listed remote row
// is remote (#300).
export async function resolveWorkspace(
  orca: OrcaServerApi,
  workspaceId: string,
  { fromOrcaEvent = false }: { fromOrcaEvent?: boolean } = {},
): Promise<{ directory: string } | { unavailable: "remote" } | { unavailable: "unknown"; truncated?: boolean }> {
  const list = await listWorkspaces(orca);
  const rows = list.workspaces;
  const at = fromOrcaEvent ? workspaceId.indexOf("::") : -1;
  const row =
    rows.find((workspace) => workspace.id === workspaceId) ??
    (at >= 0 ? rows.find((workspace) => isLocalWorkspace(workspace) && canonicalPath(workspace.path) === canonicalPath(workspaceId.slice(at + 2))) : undefined);
  if (!row) return list.truncated ? { unavailable: "unknown", truncated: true } : { unavailable: "unknown" };
  if (!isLocalWorkspace(row)) return { unavailable: "remote" };
  return { directory: row.path };
}

const UNAVAILABLE = {
  unknown: "This isn't a workspace Orca knows on this computer.",
  remote: "fishbone Progress isn't available for remote workspaces yet.",
};

export function createServerContext(orca: OrcaServerApi): PluginServerContext {
  return {
    handle(contract, handler) {
      orca.panels.handle(contract.name, async (raw) => {
        const parsed = await contract.input.safeParseAsync(raw ?? {});
        if (!parsed.success) throw new RequestError("invalid_params", parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; "));
        const input = parsed.data as Record<string, unknown>;
        if (typeof input.workspaceId === "string") {
          const workspace = await resolveWorkspace(orca, input.workspaceId);
          if ("unavailable" in workspace) {
            // A cut list couldn't confirm the workspace: a retry, not an absence (#300).
            const message =
              workspace.unavailable === "unknown" && workspace.truncated
                ? "Orca couldn't confirm this workspace because its workspace list was cut short. Try again."
                : UNAVAILABLE[workspace.unavailable];
            throw new RequestError("unavailable", message);
          }
          input.workspaceDirectory = workspace.directory;
        }
        // Paseo sends answers over a JSON transport; Orca accepts only plain
        // JSON, so an answer is sent as that JSON (dates as text, no undefined).
        const output = await handler(input as never, {});
        return output === undefined ? null : JSON.parse(JSON.stringify(output));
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

// Orca answers a request with at most 1 MiB. A page reply is budgeted by
// replyBytes — the enveloped reply in UTF-8 bytes — against the one shared
// budget (shared/page.ts, #298/#300).

// Whether this Orca offers a host method (#54). `has` arrived with host API 1.2,
// so an Orca older than that has no `has`: the route is then treated as present
// and the call itself tells the worker what happened, which is the fallback #47
// already had. Nothing here is called without either the answer or a reason.
const hostOffers = (orca: OrcaServerApi, method: string): boolean => (typeof orca.host.has === "function" ? orca.host.has(method) : true);

// What panels need from the worker for upstream's useWorkspace and useAgent:
// Orca lets only workers list workspaces and past agent sessions.
  type LiveAgent = {
    terminalId: string | null;
    title: string | null;
    agent?: string | null;
    state: "working" | "blocked" | "waiting" | "done";
    sessionId?: string | null;
  };
  type AgentPlace = { id: string; name: string; path: string };
  type LiveAgentRow = { agent: LiveAgent; place: AgentPlace };
  type AgentScan = {
    at: number;
    // Every live agent the scan found, by its session.
    live: Map<string, LiveAgentRow>;
    // Every live agent, session id or not, for a question that names its terminal
    // instead (#155).
    every: LiveAgentRow[];
    // The workspaces whose agents answered. A session last seen in one of them
    // and missing from it now has gone.
    listed: Set<string>;
    // This computer's workspaces in that list, or null when reading the list
    // itself failed: then nothing may be called gone.
    known: Set<string> | null;
    // Every workspace the list named, by the id the panel knows it by, for its
    // path: Orca's CLI names a worktree `<id>::<path>` while the plugin lists it
    // as `identity:…`, so a claim's recorded id is not always this one (#96).
    paths: Map<string, string>;
  };
  type Placed = { row: LiveAgentRow } | { ambiguous: true } | null;

function createWorkspaceHandlers(orca: OrcaServerApi) {
  const handleWorkspace = async (input: unknown) => {
    const { workspaceId } = (input ?? {}) as { workspaceId?: string };
    const list = await listWorkspaces(orca, { includeStatus: true });
    const row = list.workspaces.find((workspace) => workspace.id === workspaceId);
    return row ? workspaceSnapshot(row) : null;
  };
  // #279: the local workspace Orca lists at a recorded path, so a claim that
  // recorded only its path can link. Only the listed row's own id, name and path
  // are answered, and only for a local row. A refused list throws rather than
  // answering null, so the panel keeps the link it already shows; an unanswered
  // one degrades to null within the host timeout (#300).
  const handleWorkspaceByPath = async (input: unknown) => {
    const { path } = (input ?? {}) as { path?: unknown };
    if (typeof path !== "string" || !path.trim()) return null;
    const list = await listWorkspaces(orca);
    const wanted = canonicalPath(path);
    const row = list.workspaces.find((workspace) => isLocalWorkspace(workspace) && canonicalPath(workspace.path) === wanted);
    return row ? { id: row.id, name: row.name, path: row.path } : null;
  };
  // Shows another workspace in Orca, as clicking it in the sidebar does (#74).
  // Only a deliberate press reaches this: nothing moves the owner's window by
  // itself, and a workspace Orca no longer lists is refused.
  const handleOpenWorkspace = async (input: unknown) => {
    const { workspaceId } = (input ?? {}) as { workspaceId?: unknown };
    if (typeof workspaceId !== "string" || !workspaceId) return { opened: false };
    const list = await listWorkspaces(orca).catch(() => null);
    if (!list?.workspaces?.some((workspace) => workspace.id === workspaceId)) return { opened: false };
    await orca.host.call("workspace.open", { workspaceId });
    return { opened: true };
  };

  return { handleWorkspace, handleWorkspaceByPath, handleOpenWorkspace };
}

function createAgentHandlers(orca: OrcaServerApi) {
  // A ticket's owner works in its own worktree, not in the workspace the panel
  // shows, and Orca's `agents.list` answers for one workspace at a time (#89).
  // So one shared scan lists every agent on this computer, and every ticket's
  // owner is answered from its snapshot: a panel polling a row per ticket costs
  // one scan, not one per ticket. The scan is refreshed every few seconds, and
  // requests that arrive while it runs share the same promise.
  const AGENT_SCAN_TTL_MS = 5_000;
  // How old a shared scan a person's press may act on (#54 F4): a click is worth
  // re-reading the agents for, but not worth a second scan the panel's own poll
  // made a moment earlier.
  const OPEN_AGENT_SCAN_MS = 1_000;
  // One call per workspace per scan, so a very large install is read up to this
  // many: the workspaces with an agent busy in them first, then Orca's order.
  // The rest are named in the log rather than answered "unknown" in silence.
  const AGENT_SCAN_LIMIT = 64;
  // A scan asks a few workspaces at a time, not all of them at once: Orca
  // rate-limits, and a rate-limited answer would look like a workspace with no
  // agents. Six keeps a scan quick without firing dozens of calls together.
  const AGENT_SCAN_CONCURRENCY = 6;
  // Orca's host calls have no timeout of their own, so one that never settles
  // would leave the scan, and every owner lookup behind it, waiting for good.
  // A call unanswered after this long counts as a workspace that didn't answer.
  const AGENT_CALL_TIMEOUT_MS = 2_000;
  // The backstop for the whole scan: however slow the workspaces are, a scan
  // stops asking after this and answers with what it has, so the next refresh
  // can run. What wasn't read keeps its last known rows, as it does for a
  // workspace that failed.
  const AGENT_SCAN_DEADLINE_MS = 10_000;
  // The limit's log line is about the machine, not each scan: say it when the
  // numbers change, and at most once a minute otherwise.
  const CAP_LOG_INTERVAL_MS = 60_000;
  let capLog = { key: "", at: 0 };
  // The last live answer for each session (#89). A session is never turned into
  // "unknown" by a scan that couldn't see its workspace: it keeps the last row
  // it had until a scan that can see the workspace places it elsewhere or shows
  // it has gone. A dot that flaps is worse than one a moment out of date.
  const lastSeen = new Map<string, LiveAgentRow>();
  let scan: AgentScan | null = null;
  let scanInFlight: Promise<AgentScan> | null = null;
  // Orca's history titles, read one workspace at a time and kept for the scan's
  // refresh window (#262): a session is named from its own workspace's history.
  const historyCache = new Map<string, { at: number; past: Map<string, string> }>();

  // The titles Orca's history holds for one workspace's sessions, by session id.
  // Asked for only the workspace a claim or a live row names, never the whole
  // install (#262). A refused or unanswered call gives no titles, and that empty
  // answer is cached for the window like any other, so it is not asked again on each poll.
  const historyTitles = async (workspaceId: string | null): Promise<Map<string, string>> => {
    if (!workspaceId) return new Map();
    const cached = historyCache.get(workspaceId);
    if (cached && Date.now() - cached.at < AGENT_SCAN_TTL_MS) return cached.past;
    const history = answered(
      await answerInTime(
        orca.host.call("agent.listSessions", { workspaceId, limit: 200 }) as Promise<{ sessions?: { sessionId: string; title: string }[] } | null>,
      ),
    );
    const past = new Map((history?.sessions ?? []).map((session) => [session.sessionId, session.title]));
    historyCache.set(workspaceId, { at: Date.now(), past });
    return past;
  };

  // A host call that doesn't answer in time, so the caller can treat the
  // workspace as one that didn't answer rather than waiting on it.
  const TIMED_OUT = Symbol("timed out");
  const answerInTime = async <T>(call: Promise<T>): Promise<T | typeof TIMED_OUT> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), AGENT_CALL_TIMEOUT_MS);
    });
    try {
      return await Promise.race([call, late]);
    } catch {
      // A refused or failed call is no answer either.
      return TIMED_OUT;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const answered = <T>(result: T | typeof TIMED_OUT): T | null => (result === TIMED_OUT ? null : result);

  const listAgents = async (workspaceId: string): Promise<LiveAgent[] | null> => {
    try {
      const live = answered(await answerInTime(orca.host.call("agents.list", { workspaceId }) as Promise<{ agents?: LiveAgent[] } | null>));
      return live === null ? null : (live?.agents ?? []);
    } catch {
      // A workspace Orca no longer lists, or one on another host, is refused.
      return null;
    }
  };

  const runScan = async (): Promise<AgentScan> => {
    const at = Date.now();
    const deadline = at + AGENT_SCAN_DEADLINE_MS;
    // Refused or unanswered: no list, so nothing may be called gone — as a
    // failed call always degraded (#300; unanswered is the timeout's null).
    const payload = await listWorkspaces(orca, { includeStatus: true }).catch(() => null);
    const list = payload && !payload.timedOut ? payload : null;
    const rows = list ? list.workspaces.filter(isLocalWorkspace) : [];
    // A workspace with an agent busy in it is where a ticket's owner is most
    // likely to be, so it is read first; the rest keep Orca's order. This only
    // decides who is left out when the limit is reached.
    const busy = (row: OrcaWorkspaceRow) => (row.status?.state === "working" || row.status?.state === "permission" ? 0 : 1);
    const ordered = rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) => busy(a.row) - busy(b.row) || a.index - b.index)
      .map(({ row }) => row);
    const scanned = ordered.slice(0, AGENT_SCAN_LIMIT);
    if (list?.truncated || scanned.length < ordered.length) {
      const key = `${scanned.length}/${ordered.length}${list?.truncated ? " truncated" : ""}`;
      if (key !== capLog.key || Date.now() - capLog.at >= CAP_LOG_INTERVAL_MS) {
        capLog = { key, at: Date.now() };
        orca.log(
          `fishbone Progress: ${scanned.length} of ${ordered.length} workspaces on this computer were searched for agents${list?.truncated ? " (Orca's workspace list was truncated)" : ""}; an owner in the rest can't be placed.`,
        );
      }
    }
    // A few workspaces at a time, and never past the scan's deadline: a slow
    // workspace is left unread rather than holding every owner lookup.
    const answers: { row: OrcaWorkspaceRow; agents: LiveAgent[] | null }[] = [];
    let next = 0;
    const readNext = async () => {
      while (next < scanned.length && Date.now() < deadline) {
        const row = scanned[next++]!;
        answers.push({ row, agents: await listAgents(row.id) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(AGENT_SCAN_CONCURRENCY, scanned.length) }, readNext));
    const live = new Map<string, LiveAgentRow>();
    // Every live row, keyed or not: a terminal agent may be listed before it
    // reports a session id, and its question is placed by the terminal instead
    // (#155, #150 review).
    const every: LiveAgentRow[] = [];
    const listed = new Set<string>();
    for (const answer of answers) {
      if (!answer.agents) continue;
      listed.add(answer.row.id);
      const place = { id: answer.row.id, name: answer.row.name, path: answer.row.path };
      for (const agent of answer.agents) {
        const row = { agent, place };
        every.push(row);
        if (agent.sessionId) live.set(agent.sessionId, row);
      }
    }
    // Only a complete list proves a workspace gone: with Orca's list truncated, a
    // workspace missing from it is one that was cut off, not a closed one (#150 review).
    return { at, live, every, listed, known: list && !list.truncated ? new Set(rows.map((row) => row.id)) : null, paths: new Map(rows.map((row) => [row.id, row.path])) };
  };

  // The scan to answer from: the last one while it is fresh, else the one in
  // flight, else a new one. Every request that arrives meanwhile shares it.
  const currentScan = async (maxAgeMs = AGENT_SCAN_TTL_MS): Promise<AgentScan> => {
    if (scan && Date.now() - scan.at < maxAgeMs) return scan;
    if (!scanInFlight) {
      scanInFlight = runScan()
        .then((result) => {
          scan = result;
          return result;
        })
        .finally(() => {
          scanInFlight = null;
        });
    }
    return scanInFlight;
  };

  // A row from this scan only: what an *action* may use. The remembered row below
  // is good enough to draw a dot, never to move a window or type at a terminal,
  // because Orca may have reused that terminal id since (#150 review).
  const freshAgent = (snapshot: AgentScan, agentId: string): LiveAgentRow | null => snapshot.live.get(agentId) ?? null;

  // Where a session is live now: this scan's row, else the last row it had while
  // its workspace can't answer. Null means Orca lists it nowhere: the client
  // reads that as unknown, or as unavailable for a session it saw live before.
  const liveAgent = (snapshot: AgentScan, agentId: string): LiveAgentRow | null => {
    const found = snapshot.live.get(agentId);
    if (found) {
      lastSeen.set(agentId, found);
      return found;
    }
    const previous = lastSeen.get(agentId);
    if (!previous) return null;
    // A workspace list that failed says nothing about anyone: keep the answer.
    if (snapshot.known === null) return previous;
    // Its workspace answered and doesn't list it now, or Orca no longer lists
    // that workspace at all: the session has gone.
    if (snapshot.listed.has(previous.place.id) || !snapshot.known.has(previous.place.id)) {
      lastSeen.delete(agentId);
      return null;
    }
    // Not read this time (the limit, or a call that failed): the last known row.
    return previous;
  };

  // A ticket's owner as a claim records it (#96): Orca's session id, the
  // workspace and kind the claim recorded, and the agent's own session id when
  // its environment published one. Every field but the first is optional, so a
  // panel that knows only the id still asks.
  // `terminalId` is the claim's terminal handle, for a terminal claim with no session id (#168).
  type OwnerLookup = { agentId?: string; terminalId?: string; workspaceId?: string; agentKind?: string; nativeAgentId?: string };
  const sameKind = (kind: string | null | undefined, wanted: string) => (kind ?? "").trim().toLowerCase() === wanted.trim().toLowerCase();
  // The workspace a claim points at, by the id the panel knows it by (#96).
  // Orca's CLI names a worktree `<id>::<path>` while `workspace.list` calls the
  // same one `identity:…`, so the recorded id, and the path it encodes, are both
  // answers. Null when neither names a workspace this computer still lists.
  const claimedWorkspace = (snapshot: AgentScan, workspaceId: string): string | null => {
    if (snapshot.paths.has(workspaceId)) return workspaceId;
    const at = workspaceId.indexOf("::");
    if (at < 0) return null;
    const wanted = canonicalPath(workspaceId.slice(at + 2));
    for (const [id, listed] of snapshot.paths) if (canonicalPath(listed) === wanted) return id;
    return null;
  };

  // What a claim's workspace and kind could say (#96): a row, "can't tell which
  // agent of that kind is this one", or nothing at all (positively gone).
  // The answer for uncertainty, plain JSON as Orca requires. The panel reads it as
  // unknown — a plain dot and no mark — even for a session it saw live (#96 N1).
  const AMBIGUOUS = { ambiguous: true as const };
  // A claim's workspace and kind, with #89's rules stated for a workspace we know
  // by name rather than for a session Orca publishes no id for (#96). The claim
  // has no way to say *which* agent of that kind is its own, so it is answered
  // only when exactly one is there: two Pi agents in one worktree (an
  // implementer whose agent finished, then a reviewer) would otherwise put the
  // reviewer's dots on the implementer's ticket (#96 F1). Several candidates, or
  // a workspace this scan couldn't read, is uncertainty and says so, so the panel
  // never calls a working owner gone (#96 N1).
  const placedAgent = (snapshot: AgentScan, agentId: string, workspaceId: string, kind: string): Placed => {
    const previous = lastSeen.get(agentId);
    const workspace = claimedWorkspace(snapshot, workspaceId);
    if (workspace) {
      const candidates = [...snapshot.live.values()].filter((row) => row.place.id === workspace && sameKind(row.agent.agent, kind));
      if (candidates.length === 1) {
        lastSeen.set(agentId, candidates[0]!);
        return { row: candidates[0]! };
      }
      // Its workspace answered: several such agents can't be told apart, and none
      // means the agent has gone.
      if (snapshot.listed.has(workspace)) {
        lastSeen.delete(agentId);
        return candidates.length > 1 ? { ambiguous: true } : null;
      }
      // Not read this time (the limit, or a call that failed): the last known row,
      // or an honest "can't tell" when there is none.
      return previous ? { row: previous } : { ambiguous: true };
    }
    // The list itself failed: that says nothing about anyone.
    if (snapshot.known === null) return previous ? { row: previous } : { ambiguous: true };
    // Orca no longer lists that workspace, or its path moved: the session has
    // gone with it rather than flapping on.
    if (previous) lastSeen.delete(agentId);
    return null;
  };

  const handleAgent = async (input: unknown) => {
    const { agentId, workspaceId, agentKind, nativeAgentId, terminalId } = (input ?? {}) as OwnerLookup;
    if (!agentId && !terminalId) return null;
    const snapshot = await currentScan();
    // The claim's workspace as this computer lists it, else as the claim named it: the
    // only workspace an archived owner's title is asked of (#262).
    const claimed = workspaceId ? claimedWorkspace(snapshot, workspaceId) ?? workspaceId : null;
    // An archived session, for an id Orca remembers but no longer runs. Orca's
    // history may key it either way, so the claim's two ids are both tried (#96 F6).
    // A live agent Orca lists without a title (a chat, say) takes its session's title
    // from Orca's history: the chat's name the row shows (owner report).
    // The live row's own workspace is the one its title is read from (#262).
    const titled = async <A extends { title: string | null; sessionId?: string | null }>(agent: A, workspace: string): Promise<A> => {
      if (agent.title) return agent;
      const past = await historyTitles(workspace);
      return { ...agent, title: (agent.sessionId ? past.get(agent.sessionId) : undefined) ?? (nativeAgentId ? past.get(nativeAgentId) : undefined) ?? agent.title };
    };
    const archived = async () => {
      const past = await historyTitles(claimed);
      const title = (nativeAgentId ? past.get(nativeAgentId) : undefined) ?? (agentId ? past.get(agentId) : undefined);
      return title ? { ...agentSnapshot({ title, state: null }), terminalId: null } : null;
    };
    // Orca's plugin API names an agent by its own session id, so that is the one
    // id a row can be found by (#96). A recorded native id is an exact identity:
    // a miss says Orca has no such agent, and the claim's workspace and kind are
    // never a substitute (#96 F1).
    if (nativeAgentId) {
      const found = liveAgent(snapshot, nativeAgentId);
      return found ? { ...agentSnapshot(await titled(found.agent, found.place.id)), terminalId: found.agent.terminalId, workspace: found.place } : archived();
    }
    // #168: a terminal claim has no session id, so its terminal names the row, as
    // a question's asker is named (#155): exactly one live row must carry it.
    if (terminalId) {
      // Orca reuses a terminal id after its agent exits (#150): a row of another
      // kind than the claim recorded is not the claimant (#169 review).
      const rows = snapshot.every.filter((row) => row.agent.terminalId === terminalId && (!agentKind || sameKind(row.agent.agent, agentKind)));
      if (rows.length === 1) return { ...agentSnapshot(await titled(rows[0]!.agent, rows[0]!.place.id)), terminalId, workspace: rows[0]!.place };
      // No row carries it. That is gone only when every workspace answered: a
      // workspace that didn't is where the terminal may still be.
      const everywhereRead = snapshot.known !== null && snapshot.known.size > 0 && [...snapshot.known].every((id) => snapshot.listed.has(id));
      return rows.length === 0 && everywhereRead ? null : AMBIGUOUS;
    }
    if (!agentId) return null;
    // No native id: the workspace and kind the claim recorded, in that workspace
    // only. A claim from before #96 has neither, so its owner stays unknown
    // rather than guessing another agent's row. "Can't tell" is its own answer:
    // null would be read as a session that has gone (#96 N1).
    if (workspaceId && agentKind) {
      const placed = placedAgent(snapshot, agentId, workspaceId, agentKind);
      if (placed && "row" in placed) return { ...agentSnapshot(await titled(placed.row.agent, placed.row.place.id)), terminalId: placed.row.agent.terminalId, workspace: placed.row.place };
      return placed ? AMBIGUOUS : archived();
    }
    // A claim or a caller that knows only Orca's session id.
    const found = liveAgent(snapshot, agentId);
    return found ? { ...agentSnapshot(await titled(found.agent, found.place.id)), terminalId: found.agent.terminalId, workspace: found.place } : archived();
  };
  orca.panels.handle("adapter.agent", handleAgent);  // Paseo opens the agent's chat. Orca's plugin host API can focus a terminal
  // pane but has no method that focuses a native chat (#54), so a terminal
  // agent's pane is focused and, for a chat, the workspace Orca found it in is
  // shown: that is where its tab lives. The session is found by its Orca session
  // id in the shared scan (#89, #96), never by title or agent kind, and nothing
  // moves unless a person pressed.
  const claimKind = (kind: string | null | undefined, wanted: string) => (kind ?? "").trim().toLowerCase() === wanted.trim().toLowerCase();
  const handleOpenAgent = async (input: unknown) => {
    const { agentId, terminalId, agentKind } = (input ?? {}) as { agentId?: unknown; terminalId?: unknown; agentKind?: unknown };
    if (typeof agentId !== "string" && typeof terminalId !== "string") return { opened: false };
    // #54 F4: a press must not act on a row the panel's polls read minutes ago,
    // and must not pay for a scan they read a moment ago: a click reuses a scan
    // only while it is younger than OPEN_AGENT_SCAN_MS.
    const snapshot = await currentScan(OPEN_AGENT_SCAN_MS);
    // #168: a terminal claim has no session id, so the one fresh row carrying its
    // terminal is the agent (#155); nothing moves for a terminal several rows share.
    // A reused terminal now held by another kind of agent is not the claimant's (#169 review).
    const byTerminal =
      typeof terminalId === "string"
        ? snapshot.every.filter((row) => row.agent.terminalId === terminalId && (typeof agentKind !== "string" || !agentKind.trim() || claimKind(row.agent.agent, agentKind)))
        : [];
    const found = typeof agentId === "string" ? freshAgent(snapshot, agentId) : byTerminal.length === 1 ? byTerminal[0] : null;
    if (!found) return { opened: false };
    if (found.agent.terminalId) {
      if (!hostOffers(orca, "terminal.focus")) return { opened: false };
      await orca.host.call("terminal.focus", { terminalId: found.agent.terminalId });
      return { opened: true };
    }
    // A chat has no terminal, so its workspace is the nearest supported route.
    if (!hostOffers(orca, "workspace.open")) return { opened: false };
    await orca.host.call("workspace.open", { workspaceId: found.place.id });
    return { opened: true };
  };

  return { handleAgent, handleOpenAgent, currentScan, freshAgent, placedAgent, claimedWorkspace };
}

function createAnswerHandlers(orca: OrcaServerApi, agents: ReturnType<typeof createAgentHandlers>) {
  const { currentScan, freshAgent, placedAgent, claimedWorkspace } = agents;
  // Orca's improvement on Copy: the panel records the user's answer and types
  // it into the terminal of the agent that asked (#47). The log records who asked
  // — the event's `by` (Orca's session) and, since #54 fix 2, the workspace, kind
  // and native id that Orca's plugin API can actually match. When no such
  // terminal is live the panel is told why, and never sends elsewhere.
  // "ambiguous" is #54 fix 2: the question records a workspace and kind, and
  // several live agents of that kind are there, so which one asked can't be told
  // (#96 N1). It is not "gone", and never a reason to pick one of them.
  // "unconfirmed" is #54 fix 3: the agent was found only by that workspace and
  // kind, which is good enough for a dot but not for typing keystrokes at it.
  // One definition, shared with the panel, so the two can never drift.
  type AnswerReason = AnswerUnavailable;
  type AnswerRecordResult =
    | { state: "recorded"; answer: { choice: string; source: "panel" } }
    | { state: "unchanged" }
    | { state: "conflict"; recorded: { choice: string; source: "panel" | "agent" } }
    | { state: "invalid"; message: string };
  type AnswerTarget =
    | { available: true; terminalId: string; title: string | null; question: Question; root: string; store: string }
    | { available: false; reason: AnswerReason };
  // The deliveries running right now, by workspace and question. One worker
  // serves the panel and the status-bar popover, and both can ask at once;
  // without this, two host calls could type the same answer twice (#47 review).
  // Kept in memory, not on disk: the progress-file lock must not be held across
  // a host call, which would block the agent's own `question answer`.
  const delivering = new Set<string>();
  // Where a panel's question or review lives: the workspace's own worktree, and
  // the log the command writes. The panel's path is never used.
  const runStore = async (workspaceId: string) => {
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    const root = findRoot(workspace.directory);
    return { root, store: findStore(root).directory };
  };
  // The question a panel names, as the resolved workspace's latest run has it.
  const answerQuestion = async (workspaceId: string, questionId: string) => {
    const place = await runStore(workspaceId);
    if (!place) return null;
    // The ask event is the only place a question records who asked (#47, #54).
    const asked = (await readLatestRun(place.store)).findLast(
      (event): event is Extract<ProgressEvent, { type: "question.ask" }> => event.type === "question.ask" && event.id === questionId,
    );
    const { dashboard } = await readProgress(place.store);
    // An answered question still needs its terminal, for a retried delivery.
    const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
    return { ...place, asked, question };
  };
  const answerTarget = async (workspaceId: unknown, questionId: unknown): Promise<AnswerTarget> => {
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { available: false, reason: "unknown" };
    const found = await answerQuestion(workspaceId, questionId);
    if (!found) return { available: false, reason: "unknown" };
    if (!found.question) return { available: false, reason: "not_open" };
    // Asked outside Orca, or by an agent whose session the log never learned.
    const asked = found.asked;
    if (!asked || (!asked.by && !asked.byTerminalId)) return { available: false, reason: "no_session" };
    const by = asked.by ?? asked.byTerminalId ?? "";
    // #54 fix 2: `by` is Orca's session id, and `agents.list` reports each
    // agent's own resumable session id instead (Claude's CLAUDE_CODE_SESSION_ID,
    // Pi's session file), so a lookup by `by` alone never finds a real asker
    // (#96). The question's own record of who asked is what identifies the agent,
    // found across every workspace of the shared scan because an asker usually
    // runs in its own worktree:
    //   - a recorded native id is an exact identity: a miss means Orca has no
    //     such agent, and the workspace and kind are never a substitute (#96 F1);
    //   - otherwise the recorded workspace and kind, used only when exactly one
    //     agent of that kind is listed there — several is "can't tell", never a
    //     guess (#96 N1);
    //   - a question from before this recorded neither, so only an exact Orca id
    //     can find it, and a miss means it can't be placed, not that it's gone.
    const snapshot = await currentScan();
    const named = Boolean(asked.byNativeAgentId || asked.byTerminalId || (asked.byWorkspaceId && asked.byAgentKind));
    let placed: Placed;
    // #54 fix 3: typing into a terminal needs certainty about who it is, so only
    // an exact native id may be sent to. The workspace + kind fallback is #96's
    // accepted rule for showing an owner's dots; an answer is keystrokes, and the
    // asker may have ended with another agent of its kind now the only one there.
    let certain = false;
    if (asked.byNativeAgentId) {
      // The agent's own session id is exact, and it wins over the terminal it was
      // asked from: a terminal id names a terminal, which Orca hands to the next
      // agent when this one ends (#150 review).
      const row = freshAgent(snapshot, asked.byNativeAgentId);
      placed = row ? { row } : null;
      certain = Boolean(row);
    } else if (asked.byTerminalId) {
      // No session id: a terminal agent has none before it reports, so the question
      // names the terminal instead. `agents.list` reports that terminal, and a row
      // carrying it is the agent that asked (#155) — no other row can, since a
      // terminal runs one agent.
      const rows = snapshot.every.filter((candidate) => candidate.agent.terminalId === asked.byTerminalId);
      placed = rows.length === 1 ? { row: rows[0]! } : null;
      certain = rows.length === 1;
    } else if (asked.byWorkspaceId && asked.byAgentKind) {
      placed = placedAgent(snapshot, by, asked.byWorkspaceId, asked.byAgentKind);
    } else {
      const row = freshAgent(snapshot, by);
      placed = row ? { row } : null;
    }
    if (placed && "ambiguous" in placed) return { available: false, reason: "ambiguous" };
    if (!placed) {
      // "Gone" is a claim that Orca looked and found nothing. A scan whose list
      // was truncated, or whose workspace refused to answer, looked at nothing of
      // the sort, so the panel is told it can't tell (#150 review).
      const workspace = asked.byWorkspaceId ? claimedWorkspace(snapshot, asked.byWorkspaceId) : null;
      // A complete list that no longer holds the workspace is itself proof of gone;
      // a workspace that is listed but did not answer is proof of nothing.
      const gone = snapshot.known !== null && asked.byWorkspaceId !== undefined && workspace === null;
      // With no workspace recorded, "gone" needs every listed workspace to have
      // answered: a truncated list, a failed call or the scan's own limit leaves
      // somewhere unread, which is not the same as looked and absent.
      // An empty list proves nothing either: a machine with no workspaces read
      // nothing, so it cannot say an agent is gone.
      const everywhereRead = snapshot.known !== null && snapshot.known.size > 0 && [...snapshot.known].every((id) => snapshot.listed.has(id));
      const read = asked.byWorkspaceId === undefined ? everywhereRead : workspace !== null && snapshot.listed.has(workspace);
      const scanned = gone || (snapshot.known !== null && read);
      return { available: false, reason: named && scanned ? "asker_gone" : "no_session" };
    }
    const agent = placed.row.agent;
    // No terminal on a live row, so there is nothing a plugin could type into
    // (#54). Orca's plugin host API has no method that puts text in a chat, and
    // no method that focuses one, at any minor ≤ 1.10 (`orca-host.d.ts`,
    // `terminal.focus` and `terminal.sendText` are the only ones that name an
    // agent, and both take a `terminalId`). The panel is told this plainly
    // rather than told the agent is gone, and never sends anywhere else.
    //
    // The "null terminal means a native chat" reading is an inference, not a
    // promise in the types: `agents.list` types `terminalId: string | null` and
    // says nothing about what null means. It is the reading the running worker
    // showed on Orca 1.4.277 (2026-11-27): every chat row `agents.list` returned
    // had `terminalId: null` and `title: null`, while `orca agent list` marks the
    // same sessions `kind: "chat"`. The terminal path is therefore taken only
    // when a `terminalId` is actually present, so a row with no terminal is
    // never typed into, whatever the reason for the missing terminal.
    if (!agent.terminalId) return { available: false, reason: "chat_unsupported" };
    // Found, but not certainly the same agent: the panel copies instead (#54 fix 3).
    if (!certain) return { available: false, reason: "unconfirmed" };
    // An Orca that says it has no such method is answered without a call (#54).
    if (!hostOffers(orca, "terminal.sendText")) return { available: false, reason: "no_host_route" };
    return { available: true, terminalId: agent.terminalId, title: agent.title, question: found.question, root: found.root, store: found.store };
  };
  const handleAnswerTarget = async (input: unknown) => {
    const { workspaceId, questionId } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown };
    const target = await answerTarget(workspaceId, questionId);
    return target.available ? { available: true, terminalId: target.terminalId, title: target.title } : { available: false, reason: target.reason };
  };
  // Records the user's answer before anything is typed anywhere (#47). The
  // panel names an option or its own words; the worker checks the question is
  // open in the workspace it resolved, and appends the event under the same
  // lock the agent's command uses, so a repeat records nothing and a different
  // answer is a conflict rather than a silent overwrite.
  const handleRecordAnswer = async (input: unknown) => {
    const { workspaceId, questionId, option, text, replace } = (input ?? {}) as {
      workspaceId?: unknown;
      questionId?: unknown;
      option?: unknown;
      text?: unknown;
      replace?: unknown;
    };
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) {
      return { state: "invalid", message: "The panel needs a workspace and a question." };
    }
    // The option letter the panel shows, or the user's own words. Neither is
    // trusted until the question in the log agrees; an empty one is refused.
    const choice = typeof option === "string" && option ? option : typeof text === "string" ? text : "";
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown };
    const { root, store } = place;
    return appendProgress(
      store,
      () => new Date(),
      ({ dashboard }): { event: EventDraft | null; result: AnswerRecordResult } => {
        const question = [...dashboard.questions.open, ...dashboard.questions.answered].find((candidate) => candidate.id === questionId);
        if (!question) return { event: null, result: { state: "invalid", message: `${questionId} isn't open in this run.` } };
        const plan = planAnswer(question, choice, undefined, "panel", { replace: replace === true });
        if (plan.kind === "invalid" || plan.kind === "acknowledge") return { event: null, result: { state: "invalid", message: plan.message } };
        if (plan.kind === "unchanged") return { event: null, result: { state: "unchanged" } };
        if (plan.kind === "conflict") {
          const recorded = question.answer!;
          return { event: null, result: { state: "conflict", recorded: { choice: recorded.choice, source: recorded.source ?? "agent" } } };
        }
        return {
          event: { type: "question.answer" as const, id: question.id, choice: plan.choice, words: plan.words, changedCourse: plan.changedCourse, source: "panel" as const },
          result: { state: "recorded", answer: { choice: plan.choice, source: "panel" } },
        };
      },
      (text) => saveRunCopy(root, text),
    );
  };
  // The owner's review of one deliverable (#53), recorded like an answer: the
  // panel names the deliverable and the verdict, and the worker proves the
  // deliverable is in the run it resolved before appending the event. It never
  // messages an agent, starts one, opens a file or settles a ticket: a review is
  // the owner's record, not work.
  const handleRecordReview = async (input: unknown) => {
    const parsed = reviewRequest.safeParse(input ?? {});
    if (!parsed.success) {
      return { state: "invalid", message: parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ") } satisfies ReviewReply;
    }
    const { workspaceId, deliverableId, state, expectAddedAt, comment } = parsed.data;
    const place = await runStore(workspaceId);
    if (!place) return { state: "invalid", message: UNAVAILABLE.unknown } satisfies ReviewReply;
    // One clock reading for the event and the reply, so the panel is told the
    // time its line actually carries.
    const at = new Date();
    return appendProgress(
      place.store,
      () => at,
      ({ dashboard }): { event: EventDraft | null; result: ReviewReply } => {
        const plan = planReview(
          dashboard.deliverables.find((deliverable) => deliverable.id === deliverableId),
          deliverableId,
          state,
          expectAddedAt,
          comment,
        );
        if (plan.kind === "invalid") return { event: null, result: { state: "invalid", message: plan.message } };
        return {
          // No `by`: the panel recorded it, so the log says the owner reviewed it.
          event: { type: "deliverable.review" as const, id: deliverableId, state, comment: plan.comment },
          result: { state: "recorded", review: { state, ...(plan.comment ? { comment: plan.comment } : {}), at: at.toISOString() } },
        };
      },
      (text) => saveRunCopy(place.root, text),
    );
  };
  // Types the answer the log holds into the asking agent's terminal. Nothing
  // the panel sends is typed: the reply is built from the log, on one line.
  // "accepted" is Orca taking the text, never the agent reading or acting on
  // it; the agent's own `question answer` is the acknowledgment (#47).
  const handleDeliverAnswer = async (input: unknown) => {
    const { workspaceId, questionId } = (input ?? {}) as { workspaceId?: unknown; questionId?: unknown };
    if (typeof workspaceId !== "string" || !workspaceId || typeof questionId !== "string" || !questionId) return { state: "unavailable", reason: "unknown" };
    const key = `${workspaceId}:${questionId}`;
    if (delivering.has(key)) return { state: "in_progress" };
    delivering.add(key);
    try {
      const target = await answerTarget(workspaceId, questionId);
      if (!target.available) return { state: "unavailable", reason: target.reason };
      const answer = target.question.answer;
      if (!answer) return { state: "unavailable", reason: "not_answered" };
      // Only the user's own recorded answer is typed: an answer the agent wrote
      // with its command is the agent's, not something the panel repeats.
      if (answer.source !== "panel") return { state: "unavailable", reason: "not_panel" };
      if (answer.delivery?.state === "accepted") return { state: "already" };
      // Which telling of Q1 this is: a hand-edited or older log can reuse a
      // question id in a new run, and answer it the same way, while the text is
      // on its way.
      const askedAt = target.question.askedAt;
      const answeredAt = answer.at;
      const reply = answerReply(target.question, answer.choice);
      let reason: string | null = null;
      try {
        const result = (await orca.host.call("terminal.sendText", { terminalId: target.terminalId, text: reply, enter: true })) as { accepted?: boolean } | null;
        if (!result?.accepted) reason = "Orca didn't accept the text for the terminal.";
      } catch (error) {
        const message = messageOf(error);
        // #164: Orca refuses to type into a terminal outside the focused workspace.
        // That is a precondition, not a failed delivery: nothing was typed, so
        // nothing is logged, and the panel asks the user to open that workspace.
        // The worker never switches focus itself.
        if (/outside the active worktree/i.test(message)) return { state: "unavailable", reason: "outside_focus" };
        reason = message.slice(0, 200);
      }
      const delivery = reason ? { state: "failed" as const, reason } : { state: "accepted" as const };
      await appendProgress(
        target.store,
        () => new Date(),
        ({ dashboard }) => {
          // The question or its answer changed while the text was on its way:
          // record nothing against a telling of Q1 that never got the text.
          const question = dashboard.questions.answered.find(
            (candidate) => candidate.id === questionId && candidate.askedAt === askedAt && candidate.answer?.at === answeredAt,
          );
          return question ? { event: { type: "question.update" as const, id: question.id, delivery }, result: null } : { event: null, result: null };
        },
        (text) => saveRunCopy(target.root, text),
      );
      return reason ? { state: "failed", reason } : { state: "accepted" };
    } finally {
      // A failure releases it too, so a retry can try again.
      delivering.delete(key);
    }
  };

  return { handleAnswerTarget, handleRecordAnswer, handleRecordReview, handleDeliverAnswer };
}

function createFileHandlers(orca: OrcaServerApi) {
  // A path a panel names, if it is inside the focused workspace on this
  // computer: the workspace and the path relative to it. Links are resolved,
  // so a symlink can't lead out. A panel pins the workspace it showed, so a
  // request that outlived a focus switch is refused instead of acting in the
  // workspace that replaced it (#46); the worker still resolves the workspace
  // itself, and a relative path is relative to it (#12).
  const focusedWorkspace = async (pinned: unknown) => {
    const workspaceId = await focusedWorkspaceId(orca).catch(() => null);
    if (!workspaceId) return null;
    if (typeof pinned === "string" && pinned && pinned !== workspaceId) return null;
    const workspace = await resolveWorkspace(orca, workspaceId);
    if ("unavailable" in workspace) return null;
    return { workspaceId, directory: workspace.directory };
  };
  // The one core the three lookups below share (#296): a panel path against
  // the roots a caller names for the focused workspace, links resolved and
  // containment judged by `isInside`. What differs stays per caller, passed
  // in rather than unified away: `verified` roots are read through
  // `openVerified` with the caller's anchored real root (outside tries the
  // next root, any other refusal refuses outright, exactly as the page
  // preview always did), and `allowRoot` is the one lexical difference --
  // opening a file refuses the root itself, a copies path handed to the
  // editor may be the copies folder.
  type FocusedRoot = { root: string; realRoot: string; copy: boolean };
  type InsideResult =
    | { state: "lexical"; workspaceId: string; file: string; inside: string; copy: boolean }
    | (Extract<OpenedFile, { state: "opened" }> & { copy: boolean })
    | { state: "directory" };
  const insideWithRoots = async (
    path: unknown,
    pinned: unknown,
    rootsFor: (focused: NonNullable<Awaited<ReturnType<typeof focusedWorkspace>>>) => Promise<FocusedRoot[]>,
    options: { verified?: boolean; allowRoot?: boolean } = {},
  ): Promise<InsideResult | null> => {
    if (typeof path !== "string" || !path) return null;
    const focused = await focusedWorkspace(pinned);
    if (!focused) return null;
    const roots = await rootsFor(focused);
    for (const { root, realRoot, copy } of roots) {
      if (options.verified) {
        const opened = await openVerified(resolve(root, path), { realRoot });
        if (opened.state === "opened") return { ...opened, copy };
        if (opened.state === "directory") return { state: "directory" };
        if (opened.state === "outside") continue;
        return null;
      }
      const file = await realpath(resolve(root, path)).catch(() => null);
      if (!file || !isInside(realRoot, file)) continue;
      const inside = relative(realRoot, file);
      if (!inside && !options.allowRoot) continue;
      return { state: "lexical", workspaceId: focused.workspaceId, file, inside, copy };
    }
    return null;
  };
  const insideFocused = async (path: unknown, pinned: unknown) => {
    const found = await insideWithRoots(path, pinned, async (focused) => [
      { root: focused.directory, realRoot: await realpath(focused.directory), copy: false },
    ]);
    return found?.state === "lexical" ? { workspaceId: found.workspaceId, file: found.file, inside: found.inside } : null;
  };
  // The page preview reads the focused workspace, and the one place outside it
  // the panel may read: this workspace's own Progress attachments, where a page
  // recorded from another worktree is copied (#112). The workspace still comes
  // from Orca and the panel's pin still holds, so a page of the workspace that
  // replaced it is refused like any other.
  const insideFocusedPage = async (path: unknown, pinned: unknown) => {
    const found = await insideWithRoots(
      path,
      pinned,
      async (focused) => {
        // Each root is resolved once, here, and handed to the open as the anchored
        // real path: a folder renamed and replaced by a link after this point cannot
        // become the root the read is measured against.
        const workspaceReal = await realpath(focused.directory).catch(() => null);
        if (!workspaceReal) return [];
        const copies = attachmentsFolder(focused.directory)?.real;
        return [
          { root: focused.directory, realRoot: workspaceReal, copy: false },
          ...(copies ? [{ root: copies, realRoot: copies, copy: true }] : []),
        ];
      },
      { verified: true },
    );
    return found && found.state !== "lexical" ? found : null;
  };
  // Paseo opens a local Markdown link in a tab; Orca opens it in an editor tab.
  // A deliverable copied into this dashboard's own attachments (#153): the panel
  // draws it, and opening it in a tab has to work too. The copy is outside the
  // workspace, so it is resolved against that folder, and Orca is given its real
  // path — the same verified file the panel previewed, in a folder the plugin owns.
  const attachmentCopy = async (path: unknown, pinned: unknown): Promise<string | null> => {
    const found = await insideWithRoots(
      path,
      pinned,
      async (focused) => {
        const copies = attachmentsFolder(focused.directory)?.real;
        return copies ? [{ root: copies, realRoot: copies, copy: true }] : [];
      },
      { allowRoot: true },
    );
    return found?.state === "lexical" ? found.file : null;
  };
  const handleOpenFile = async (input: unknown) => {
    const { path, workspaceId, ref, runId, addedAt } = (input ?? {}) as {
      path?: unknown;
      workspaceId?: unknown;
      ref?: unknown;
      runId?: unknown;
      addedAt?: unknown;
    };
    // A deliverable named by its reference (#153): the worker resolves it the way
    // the preview does, so a copy in this dashboard's attachments opens even
    // though it is outside the workspace. The panel never names the path.
    if (typeof ref === "string" && ref) {
      const focused = await focusedWorkspace(workspaceId);
      if (!focused) return { opened: false };
      const found = await deliverableFilePath(
        findRoot(focused.directory),
        ref,
        typeof runId === "number" && Number.isInteger(runId) && runId > 0 ? runId : undefined,
        typeof addedAt === "string" && addedAt ? addedAt : undefined,
      );
      if (!found) return { opened: false };
      await orca.host.call("editor.open", { path: found.path });
      return { opened: true };
    }
    const target = await insideFocused(path, workspaceId);
    if (target) {
      // Orca takes the path relative to the workspace (checked in Orca, #5).
      await orca.host.call("editor.open", { workspaceId: target.workspaceId, path: target.inside });
      return { opened: true };
    }
    const copy = await attachmentCopy(path, workspaceId);
    if (!copy) return { opened: false };
    // An absolute path in our own attachments folder: Orca opens it (and the
    // folder it lives in) rather than a path relative to the workspace.
    await orca.host.call("editor.open", { path: copy });
    return { opened: true };
  };
  // An HTML deliverable, for the panel's sandboxed preview, or why it can't
  // be shown there (the panel then opens it in an Orca tab).
  //
  // A deliverable is named by its reference and run, not by its recorded path:
  // the panel reads it through the same verified lookup text and images use, so
  // a report repaired into this dashboard's attachments — or one in a finished
  // run, whose record keeps the path it was given — opens from its copy instead
  // of being refused as a path outside the workspace (#112 review). A page a
  // Markdown link names is still read by path, from the workspace or its copies.
  const handleReadPage = async (input: unknown) => {
    const { path, ref, runId, addedAt, workspaceId } = (input ?? {}) as {
      path?: unknown;
      ref?: unknown;
      runId?: unknown;
      addedAt?: unknown;
      workspaceId?: unknown;
    };
    let page: PageRead;
    if (typeof ref === "string" && ref) {
      const focused = await focusedWorkspace(workspaceId);
      if (!focused) return { error: "outside" };
      const run = typeof runId === "number" && Number.isInteger(runId) && runId > 0 ? runId : undefined;
      page = await readDeliverablePage(focused.directory, ref, run, typeof addedAt === "string" && addedAt ? addedAt : undefined);
    } else {
      const opened = await insideFocusedPage(path, workspaceId);
      if (!opened) return { error: "outside" };
      if (opened.state === "directory") return { error: "missing" };
      page = await readVerifiedPage(opened, opened.copy);
    }
    if (page.state !== "ok") {
      if (page.state === "too_large") return { error: page.copy ? "too_large_copy" : "too_large", path: page.path } satisfies PageReply;
      return { error: page.state } satisfies PageReply;
    }
    const reply: PageReply = { html: page.html, name: page.name, path: page.path };
    if (replyBytes(reply) > MAX_PAGE_BYTES) return { error: page.copy ? "too_large_copy" : "too_large", path: page.path } satisfies PageReply;
    return reply;
  };

  return { handleOpenFile, handleReadPage };
}

export function registerOrcaRequests(orca: OrcaServerApi): void {
  const workspace = createWorkspaceHandlers(orca);
  const agents = createAgentHandlers(orca);
  const answers = createAnswerHandlers(orca, agents);
  const files = createFileHandlers(orca);
  const registrations = [
    ["adapter.workspace", workspace.handleWorkspace],
    ["adapter.workspace-by-path", workspace.handleWorkspaceByPath],
    ["adapter.open-workspace", workspace.handleOpenWorkspace],
    ["adapter.open-agent", agents.handleOpenAgent],
    ["adapter.answer-target", answers.handleAnswerTarget],
    ["adapter.record-answer", answers.handleRecordAnswer],
    ["adapter.record-review", answers.handleRecordReview],
    ["adapter.deliver-answer", answers.handleDeliverAnswer],
    ["adapter.open-file", files.handleOpenFile],
    ["adapter.read-page", files.handleReadPage],
  ] as const;
  for (const [name, handler] of registrations) orca.panels.handle(name, handler);
}
