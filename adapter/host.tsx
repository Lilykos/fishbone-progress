import type { PageReply, PageRequest } from "../shared/page.ts";
// The Orca panel host for upstream's index.client.tsx: an implementation of
// Paseo's PluginClientContext that draws the Progress panel for the workspace
// focused in Orca, its composer pills as a strip above it, and its settings
// screen as a modal.
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { Pressable, Text, View } from "react-native";
import { WorkspaceIdContext } from "../client/orca-workspace.ts";
import { orcaTheme, type PluginButton, type PluginClientContext, type PluginSurfaceProps, type PluginWorkspacePanelProps } from "./client.tsx";
import { createFocusStore, orcaFrame } from "./client-core.ts";
import { callPluginRpc } from "./plugin.ts";
import { copyText, Modal, PageFrame, setPageOpener, toastApi, ToastHost, type PageTarget } from "./ui.tsx";

const colors = orcaTheme.colors;
const DIRECTORY_POLL_MS = 5_000;

type Pill = { key: number; workspaceId: string; agentId?: string; button: PluginButton };
type Contributions = {
  panel: { id: string; title: string; Component: ComponentType<PluginWorkspacePanelProps> } | null;
  settings: Map<string, { title: string; Component: ComponentType<PluginSurfaceProps> }>;
  files: { id: string; extensions: string[]; Component: ComponentType<any> }[];
  pills: Map<number, Pill>;
};

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

// Paseo's directory lists, as upstream's client/directory.ts observes them: a
// subscription that delivers the first page as a snapshot. Orca has no
// directory feed for panels, so the snapshot is delivered again every poll,
// which upstream handles as it does a reconnect.
function polledDirectory(load: () => Promise<unknown[]>) {
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let released = false;
    const page = async () => ({ entries: await load(), pageInfo: { hasMore: false } });
    const first = await page();
    return {
      ...first,
      subscription: {
        subscribe(observer: { snapshot(result: unknown): void; error?(error: unknown): void }) {
          const tick = async () => {
            if (released) return;
            try {
              observer.snapshot(await page());
            } catch (error) {
              observer.error?.(error);
              return;
            }
            timer = setTimeout(tick, DIRECTORY_POLL_MS);
          };
          void tick();
          return () => {
            released = true;
            if (timer) clearTimeout(timer);
          };
        },
        async release() {
          released = true;
          if (timer) clearTimeout(timer);
        },
      },
    };
  };
}

// Close a panel's query client without leaving timers behind. React Query arms
// a query's five-minute garbage-collection timer at the end of every fetch,
// including one that settles after the panel has closed, so a single clear()
// can leave one armed; cancel the in-flight fetches and destroy the entries
// captured here once they have settled. Mutations need the same: the mutation
// cache drops them on clear() without clearing their timer (query-core's
// MutationCache.clear does not destroy mutations, like QueryCache.clear does).
// Left armed, those timers kept a plain `node --test` run alive for five minutes
// after the e2e tests had passed (the project's own test command passes
// `--test-force-exit`, which is why `npm test` and `npm run verify` hid it).
function closeQueryClient(queryClient: QueryClient): void {
  const queries = queryClient.getQueryCache().getAll();
  const sweep = () => {
    for (const query of queries) query.destroy();
    for (const mutation of queryClient.getMutationCache().getAll()) mutation.destroy();
    queryClient.clear();
  };
  void queryClient.cancelQueries().then(sweep, sweep);
  sweep();
}

export function mountClient(contribute: (client: PluginClientContext) => void | (() => void), root: HTMLElement): () => void {
  const frame = orcaFrame();
  const focus = createFocusStore(frame);
  void focus.load();
  const contributions = store<Contributions>({ panel: null, settings: new Map(), files: [], pills: new Map() });
  const settingsOpen = store<string | null>(null);
  const popover = store<number | null>(null);
  const page = store<PageState>({ kind: "closed" });
  let pageRequest = 0;
  const request = (name: string, input: unknown) => frame.plugin.request(name, input);
  const stillCurrent = (openedIn: string | null, token: number) => token === pageRequest && focus.get() === openedIn;
  const closePage = () => {
    pageRequest++;
    page.set({ kind: "closed" });
  };
  const readPage = (target: PageTarget) => {
    const named = typeof target === "string" ? { path: target } : target;
    const path = named.path ?? "";
    const openedIn = focus.get();
    const token = ++pageRequest;
    page.set({ kind: "loading", target });
    const input: PageRequest = {
      ...(named.path ? { path: named.path } : {}),
      ...(named.ref ? { ref: named.ref } : {}),
      ...(named.runId === undefined ? {} : { runId: named.runId }),
      ...(named.addedAt ? { addedAt: named.addedAt } : {}),
      ...(openedIn ? { workspaceId: openedIn } : {}),
    };
    void request("adapter.read-page", input)
      .then((result) => {
        if (!stillCurrent(openedIn, token)) return;
        const answer = result as PageReply | null;
        if (answer && "html" in answer) {
          page.set({ kind: "ready", page: { name: answer.name, html: answer.html, path: answer.path ?? path } });
        } else {
          page.set({ kind: "error", notice: { path, target: named, verified: answer?.path, ...(PAGE_PROBLEM[answer?.error ?? "missing"] ?? PAGE_PROBLEM.missing) }, busy: false });
        }
      })
      .catch(() => {
        if (stillCurrent(openedIn, token)) page.set({ kind: "error", notice: { path, target: named, ...PAGE_PROBLEM.unreadable }, busy: false });
      });
  };
  const pageAction = (notice: PageNotice, action: PageAction) => {
    const current = page.get();
    if (current.kind !== "error" || current.busy || current.notice !== notice) return;
    if (action.kind === "retry") {
      readPage(notice.target);
      return;
    }
    const openedIn = focus.get();
    const token = ++pageRequest;
    page.set({ ...current, busy: true });
    const operation = action.kind === "copy"
      ? copyText(notice.verified ?? notice.path).then(() => true)
      : request("adapter.open-file", { path: notice.path, ...(openedIn ? { workspaceId: openedIn } : {}) })
          .then((result) => (result as { opened?: boolean } | null)?.opened === true);
    void operation.then((success) => {
      if (!stillCurrent(openedIn, token)) return;
      if (!success) throw new Error("Recovery failed");
      closePage();
      toastApi.show(action.kind === "copy" ? "Copied this page's path." : `Opened ${notice.path.split(/[\\/]/).pop() ?? notice.path} in an Orca tab.`, { variant: "success" });
    }).catch(() => {
      if (!stillCurrent(openedIn, token)) return;
      page.set({ kind: "error", notice: { ...notice, ...(action.kind === "copy" ? PAGE_PROBLEM.copy_failed : PAGE_PROBLEM.open_failed) }, busy: false });
    });
  };
  focus.subscribe(() => {
    closePage();
    popover.set(null);
  });
  setPageOpener(readPage);
  let pillKeys = 1;
  const change = (edit: (current: Contributions) => Partial<Contributions>) => contributions.set({ ...contributions.get(), ...edit(contributions.get()) });

  const client: PluginClientContext = {
    addWorkspacePanel(contribution) {
      change(() => ({ panel: contribution }));
      return () => change(() => ({ panel: null }));
    },
    // The palette command lives in orca-plugin.json; the worker opens the panel.
    addCommandCenterItem: () => () => {},
    addFilePanel(contribution) {
      change((current) => ({ files: [...current.files, { id: contribution.id, extensions: contribution.files.extensions, Component: contribution.Component }] }));
      return () => change((current) => ({ files: current.files.filter((file) => file.id !== contribution.id) }));
    },
    addSettingsScreen(contribution) {
      change((current) => ({ settings: new Map(current.settings).set(contribution.id, contribution) }));
      return () =>
        change((current) => {
          const settings = new Map(current.settings);
          settings.delete(contribution.id);
          return { settings };
        });
    },
    // Orca agents run in terminals: there is no chat timeline to draw rows in.
    addTimelineTransformer: () => () => {},
    addTimelineRenderer: () => () => {},
    addComposerPill({ workspaceId, agentId, button }) {
      const key = pillKeys++;
      change((current) => ({ pills: new Map(current.pills).set(key, { key, workspaceId, agentId, button }) }));
      return {
        update(next: Partial<PluginButton>) {
          change((current) => {
            const pill = current.pills.get(key);
            return pill ? { pills: new Map(current.pills).set(key, { ...pill, button: { ...pill.button, ...next } }) } : {};
          });
        },
        remove() {
          if (popover.get() === key) popover.set(null);
          change((current) => {
            const pills = new Map(current.pills);
            pills.delete(key);
            return { pills };
          });
        },
      };
    },
    // The panel is what's showing: opening it closes whatever is over it.
    openPanel() {
      popover.set(null);
      settingsOpen.set(null);
    },
    openSettings(id) {
      settingsOpen.set(id ?? [...contributions.get().settings.keys()][0] ?? null);
    },
    rpc: (contract, input) => callPluginRpc(contract, request, input as never),
    paseo: {
      // Paseo's live feed; Orca's is the polled snapshot list() returns.
      workspaces: {
        subscribe: () => () => {},
        list: polledDirectory(async () =>
          ((await request("adapter.workspaces", {})) as { id: string; directory: string; projectRootPath: string; status: string }[] | null ?? []).map((workspace) => ({
            id: workspace.id,
            workspaceDirectory: workspace.directory,
            projectRootPath: workspace.projectRootPath,
            status: workspace.status,
          })),
        ),
      },
      // One pill slot for the focused workspace: the strip only shows that one.
      agents: { subscribe: () => () => {}, list: polledDirectory(async () => (focus.get() ? [{ agent: { id: `panel:${focus.get()}`, workspaceId: focus.get() } }] : [])) },
    },
  };

  const stop = contribute(client);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
  const react = createRoot(root);
  react.render(
    <QueryClientProvider client={queryClient}>
      <PanelHost
        focus={focus}
        contributions={contributions}
        settingsOpen={settingsOpen}
        popover={popover}
        page={page}
        onPageAction={pageAction}
        closePage={closePage}
        request={request}
      />
    </QueryClientProvider>,
  );
  return () => {
    closePage();
    stop?.();
    setPageOpener(null);
    react.unmount();
    closeQueryClient(queryClient);
  };
}

// The page the panel is showing, and the path it came from (so a reader can take
// the interactive version elsewhere).
type ShownPage = { name: string; html: string; path: string };

type PageAction = { label: string; kind: "retry" | "open" | "copy" };
type PageProblem = { message: string; actions: PageAction[] };
// `target` is what the reader asked for — retry repeats exactly that, reference
// and run included; `path` is the recorded path the notice names and Open uses;
// `verified` is the file the worker actually read, which Copy names.
type PageNotice = PageProblem & { path: string; target: PageTarget; verified?: string };
type PageState =
  | { kind: "closed" }
  | { kind: "loading"; target: PageTarget }
  | { kind: "ready"; page: ShownPage }
  | { kind: "error"; notice: PageNotice; busy: boolean };

// Why a page can't be previewed, and the way out that makes sense for it.
const PAGE_PROBLEM: Record<string, PageProblem> = {
  too_large: { message: "This page is too large to preview here.", actions: [{ label: "Open in Orca", kind: "open" }] },
  // A copy outside the workspace has no Orca tab to open in (#50, #112), so its
  // way out is the path itself rather than a button that cannot work.
  too_large_copy: {
    message: "This page is too large to preview here, and a copy outside the workspace has no Orca tab to open in.",
    actions: [{ label: "Copy path", kind: "copy" }],
  },
  missing: { message: "This page couldn't be read.", actions: [{ label: "Retry", kind: "retry" }] },
  outside: { message: "This page isn't in the focused workspace, so it can't be previewed.", actions: [{ label: "Retry", kind: "retry" }] },
  not_page: { message: "This file isn't a web page.", actions: [{ label: "Open in Orca", kind: "open" }] },
  // Ids restart with every run: a row the panel drew before the run changed is
  // refused rather than reading the new run's telling of the same id.
  // Nothing to retry: the row itself is out of date, so the reader reopens it.
  stale: { message: "This run has changed; reopen the deliverable.", actions: [] },
  unreadable: { message: "Couldn't read this page.", actions: [{ label: "Retry", kind: "retry" }] },
  open_failed: { message: "Orca couldn't open this page.", actions: [{ label: "Retry", kind: "open" }] },
  copy_failed: { message: "Couldn't copy this page's path.", actions: [{ label: "Copy path", kind: "copy" }] },
};

type Store<T> = { get(): T; subscribe(listener: () => void): () => void };

function useStore<T>(source: Store<T>): T {
  return useSyncExternalStore(source.subscribe, source.get);
}

function useLayout() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return { compact: size.width < 420, platform: "web" as const, ...size };
}

function PanelHost({
  focus,
  contributions,
  settingsOpen,
  popover,
  page,
  onPageAction,
  closePage,
  request,
}: {
  focus: Store<string | null>;
  page: Store<PageState>;
  closePage: () => void;
  onPageAction: (notice: PageNotice, action: PageAction) => void;
  contributions: Store<Contributions>;
  settingsOpen: Store<string | null> & { set(id: string | null): void };
  popover: Store<number | null> & { set(key: number | null): void };
  request(name: string, input: unknown): Promise<unknown>;
}) {
  const workspaceId = useStore(focus);
  const { panel, settings, pills } = useStore(contributions);
  const openSettingsId = useStore(settingsOpen);
  const pageState = useStore(page);
  const shownNotice = pageState.kind === "error" ? pageState.notice : null;
  const pageBusy = pageState.kind === "error" && pageState.busy;
  const layout = useLayout();
  const [tabState, setTabState] = useState<unknown>(undefined);
  const surface = useMemo(
    () => ({
      theme: orcaTheme,
      host: { id: "local", label: "This computer" },
      layout,
      navigation: {
        // Paseo opens the agent's chat; Orca shows the agent's terminal.
        openAgent: ({ agentId }: { agentId: string }) => void request("adapter.open-agent", { agentId }).catch(() => {}),
        // #49: a click in the Needs you view opens that workspace in Orca. The
        // worker resolves the id and calls workspace.open; nothing switches on
        // its own.
        openWorkspace: ({ workspaceId: id }: { workspaceId: string }) => void request("adapter.open-workspace", { workspaceId: id }).catch(() => {}),
      },
    }),
    [layout.width, layout.height],
  );
  const screen = openSettingsId ? settings.get(openSettingsId) : undefined;
  const shownPills = [...pills.values()].filter((pill) => pill.workspaceId === workspaceId);
  // The same query upstream's useWorkspace reads: null once the worker no
  // longer knows the focused workspace, undefined while it hasn't answered.
  const known = useQuery({
    queryKey: ["adapter", "workspace", workspaceId ?? ""],
    queryFn: async () => (await request("adapter.workspace", { workspaceId })) as object | null,
    enabled: Boolean(workspaceId),
    refetchInterval: 3_000,
  }).data;
  const noticeBody = shownNotice ? (
    <View
      accessibilityRole="alert"
      aria-live="assertive"
      style={{
        margin: 12,
        padding: 12,
        gap: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.statusDanger,
        backgroundColor: colors.surface1,
      }}
    >
      <Text style={{ color: colors.statusDanger, fontSize: 13, lineHeight: 19 }}>{shownNotice.message}</Text>
      {shownNotice.actions.length ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {shownNotice.actions.map((action) => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              disabled={pageBusy}
              onPress={() => onPageAction(shownNotice, action)}
              style={({ pressed }: { pressed: boolean }) => ({ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2, opacity: pageBusy ? 0.6 : pressed ? 0.8 : 1 })}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  ) : null;
  return (
    <View style={{ flex: 1, minHeight: "100%", backgroundColor: colors.surface0 }}>
      {workspaceId ? (
        <WorkspaceIdContext.Provider value={workspaceId}>
          <PillStrip pills={shownPills} workspaceId={workspaceId} surface={surface} popover={popover} />
          {panel && known === null ? (
            // Paseo closes a workspace's panel when it goes; Orca's stays (#17).
            <View style={{ padding: 16 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>This isn't a workspace Orca knows on this computer.</Text>
            </View>
          ) : panel ? (
            <panel.Component
              key={workspaceId}
              {...surface}
              workspaceId={workspaceId}
              params={{}}
              revision={0}
              context="workspace"
              tab={{ state: tabState, setState: setTabState, setModified: () => {} }}
            />
          ) : null}
        </WorkspaceIdContext.Provider>
      ) : (
        <View style={{ padding: 16 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>Open a workspace to see its progress.</Text>
        </View>
      )}
      <Modal title={screen?.title ?? ""} open={Boolean(screen)} onOpenChange={(open) => !open && settingsOpen.set(null)}>
        {screen ? (
          <Modal.Content>
            <screen.Component {...surface} />
          </Modal.Content>
        ) : null}
      </Modal>
      <Modal title={pageState.kind === "ready" ? pageState.page.name : "Page preview"} open={pageState.kind !== "closed"} onOpenChange={(open) => !open && closePage()}>
        {pageState.kind === "ready" ? <PagePreview page={pageState.page} /> : (
          <Modal.Content>{pageState.kind === "loading" ? <Text aria-live="polite">Loading page…</Text> : noticeBody}</Modal.Content>
        )}
      </Modal>
      <ToastHost />
    </View>
  );
}

function PillStrip({
  pills,
  workspaceId,
  surface,
  popover,
}: {
  pills: Pill[];
  workspaceId: string;
  surface: Omit<PluginSurfaceProps, "navigation">;
  popover: Store<number | null> & { set(key: number | null): void };
}) {
  const open = useStore(popover);
  if (!pills.length) return null;
  const opened = pills.find((pill) => pill.key === open);
  const behavior = opened?.button.behavior as { kind: "popover"; Content: ComponentType<any> } | undefined;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 12, paddingTop: 10 }}>
      {pills.map((pill) => {
        const PillIcon = typeof pill.button.icon === "function" ? (pill.button.icon as ComponentType<any>) : null;
        const action = pill.button.behavior as { kind: "action"; onPress(): void } | { kind: "popover" } | undefined;
        return (
          <Pressable
            key={pill.key}
            accessibilityRole="button"
            accessibilityLabel={String(pill.button.title ?? pill.button.label)}
            onPress={() => (action?.kind === "action" ? action.onPress() : popover.set(pill.key))}
            style={({ pressed }: { pressed: boolean }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            {PillIcon ? <PillIcon {...surface} size={14} color={colors.foreground} workspaceId={workspaceId} agentId={pill.agentId} /> : null}
            <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{pill.button.label}</Text>
          </Pressable>
        );
      })}
      {/* Paseo draws the content in a popover at most 440px wide, padding included;
          the content itself is 360px and has no padding. */}
      <Modal title={String(opened?.button.title ?? "")} open={Boolean(behavior)} onOpenChange={(next) => !next && popover.set(null)} maxWidth={392}>
        {opened && behavior ? (
          <View style={{ padding: 16, flexShrink: 1, minHeight: 0 }}>
            <behavior.Content
              {...surface}
              workspaceId={workspaceId}
              agentId={opened.agentId}
              close={() => popover.set(null)}
              openPanel={() => popover.set(null)}
              openScreen={() => {}}
            />
          </View>
        ) : null}
      </Modal>
    </View>
  );
}

// The page itself, with the static contract in words: a reader who wants the
// page's scripts and links can take its path and open it themselves.
function PagePreview({ page }: { page: ShownPage }) {
  const colors = orcaTheme.colors;
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <PageFrame page={page} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingBottom: 12 }}>
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>Static preview: scripts and links don't run here.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy the page's path"
          onPress={() => {
            void copyText(page.path).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
          style={({ pressed }: { pressed: boolean }) => ({
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{copied ? "Copied" : "Copy path"}</Text>
        </Pressable>
      </View>
    </View>
  );
}
