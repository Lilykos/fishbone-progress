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
import { orcaTheme, registerFileBytes, type PluginButton, type PluginClientContext, type PluginSurfaceProps, type PluginWorkspacePanelProps } from "./client.tsx";
import { createFocusStore, orcaFrame } from "./client-core.ts";
import { callPluginRpc } from "./plugin.ts";
import { copyText, modalIsOpen, Modal, PageFrame, setPageOpener, toastApi, ToastHost, useModalOpen, type PageTarget } from "./ui.tsx";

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
  // An HTML deliverable, shown in Paseo's way: a sandboxed frame that runs the
  // page's own scripts and gives it no storage, dialogs or network origin.
  const page = store<{ name: string; html: string; path: string } | null>(null);
  // The reason a page can't be shown, with what the reader can do about it;
  // never a claim that it opened until the host confirms (#46).
  const pageNotice = store<PageNotice | null>(null);
  // One read or fallback open at a time: a second click while one is pending
  // is ignored, so a double click can't open two tabs (#46 fix round 1).
  const pagePending = store(false);
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const clearNoticeTimer = () => {
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = undefined;
  };
  const clearPageNotice = () => {
    clearNoticeTimer();
    pageNotice.set(null);
  };
  const showPageNotice = (notice: PageNotice) => {
    clearNoticeTimer();
    pageNotice.set(notice);
  };
  const showSuccess = (path: string, target: PageTarget, message: string, verified?: string) => {
    // A receipt has nothing to press, so while a dialog is open it would sit in
    // the inert panel: hidden from the reader and marked aria-hidden for a
    // screen reader. The toast system already draws above a dialog and announces
    // through the live region the modal machinery leaves alone (#112 recheck).
    // The recovery dialog's job is done by then, so it is cleared first: the run
    // the reader came from is back, and no dead Copy control is left behind.
    if (modalIsOpen()) {
      pageNotice.set(null);
      toastApi.show(message, { variant: "success" });
      return;
    }
    showPageNotice({ path, target, verified, message, actions: [], tone: "success" });
    noticeTimer = setTimeout(() => {
      noticeTimer = undefined;
      if (pageNotice.get()?.message === message) pageNotice.set(null);
    }, 4_000);
  };
  // Every open bumps this, so a read or fallback answer from an older workspace
  // has nothing to show and nothing to open (#11, #46).
  let pageRequest = 0;
  const request = (name: string, input: unknown) => frame.plugin.request(name, input);
  const stillCurrent = (openedIn: string | null, token: number) => token === pageRequest && focus.get() === openedIn;
  const settlePending = (token: number) => {
    if (token === pageRequest) pagePending.set(false);
  };
  // The workspace the panel shows rides along, so the worker confines the read
  // and the fallback open to it even if Orca's focus has already moved.
  const readPage = (target: PageTarget) => {
    const named = typeof target === "string" ? { path: target } : target;
    const path = named.path ?? "";
    const openedIn = focus.get();
    const token = ++pageRequest;
    clearPageNotice();
    pagePending.set(true);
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
          // The verified path, not the recorded one: the copy is what exists.
          page.set({ name: answer.name, html: answer.html, path: answer.path ?? path });
          return;
        }
        page.set(null);
        showPageNotice({ path, target: named, verified: answer?.path, ...(PAGE_PROBLEM[answer?.error ?? "missing"] ?? PAGE_PROBLEM.missing) });
      })
      .catch(() => {
        if (!stillCurrent(openedIn, token)) return;
        page.set(null);
        showPageNotice({ path, target: named, ...PAGE_PROBLEM.unreadable });
      })
      .finally(() => settlePending(token));
  };
  // Copies a path the panel may not open itself, so the way out is a path the
  // user can paste into their own app.
  const copyPath = async (path: string, target: PageTarget, verified?: string) => {
    try {
      await copyText(verified ?? path);
      showSuccess(path, target, "Copied this page's path.", verified);
    } catch {
      showPageNotice({ path, target, verified, ...PAGE_PROBLEM.copy_failed });
    }
  };
  const openInOrca = (path: string, target: PageTarget) => {
    if (pagePending.get()) return;
    const openedIn = focus.get();
    const token = pageRequest;
    pagePending.set(true);
    void request("adapter.open-file", { path, ...(openedIn ? { workspaceId: openedIn } : {}) })
      .then((result) => {
        if (!stillCurrent(openedIn, token)) return;
        if ((result as { opened?: boolean } | null)?.opened === true) {
          showSuccess(path, target, `Opened ${path.split(/[\\/]/).pop() ?? path} in an Orca tab.`);
          return;
        }
        showPageNotice({ path, target, ...PAGE_PROBLEM.open_failed });
      })
      .catch(() => {
        if (!stillCurrent(openedIn, token)) return;
        showPageNotice({ path, target, ...PAGE_PROBLEM.open_failed });
      })
      .finally(() => settlePending(token));
  };
  // A preview, its notice and the pill's popover belong to the workspace they
  // were opened in: a focus switch closes them and cancels their work.
  focus.subscribe(() => {
    pageRequest++;
    page.set(null);
    clearPageNotice();
    pagePending.set(false);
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
        pageNotice={pageNotice}
        pagePending={pagePending}
        onPageAction={(notice, action) => {
          if (pagePending.get()) return;
          // The same target, reference and run included: a repaired archived
          // page is found again, while the recorded path alone may not be.
          if (action.kind === "retry") readPage(notice.target);
          else if (action.kind === "copy") void copyPath(notice.path, notice.target, notice.verified);
          else openInOrca(notice.path, notice.target);
        }}
        request={request}
      />
    </QueryClientProvider>,
  );
  return () => {
    clearNoticeTimer();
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
type PageNotice = PageProblem & { path: string; target: PageTarget; verified?: string; tone?: "warning" | "success" };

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
  pageNotice,
  pagePending,
  onPageAction,
  request,
}: {
  focus: Store<string | null>;
  page: Store<ShownPage | null> & { set(next: ShownPage | null): void };
  pageNotice: Store<PageNotice | null> & { set(next: PageNotice | null): void };
  pagePending: Store<boolean>;
  onPageAction: (notice: PageNotice, action: PageAction) => void;
  contributions: Store<Contributions>;
  settingsOpen: Store<string | null> & { set(id: string | null): void };
  popover: Store<number | null> & { set(key: number | null): void };
  request(name: string, input: unknown): Promise<unknown>;
}) {
  const workspaceId = useStore(focus);
  const { panel, settings, pills } = useStore(contributions);
  const openSettingsId = useStore(settingsOpen);
  const shownPage = useStore(page);
  const shownNotice = useStore(pageNotice);
  const pageBusy = useStore(pagePending);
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
  // A page's failure with actions is a dialog of its own, not a banner in the
  // panel: the run browser's modal marks everything behind it inert, so a Retry
  // or Copy left in the panel background could be seen but never pressed — by a
  // pointer or a screen reader (#112 recheck). Announcements with nothing to
  // press stay in the panel, where they cost no layer.
  const noticeBody = shownNotice ? (
    <View
      accessibilityRole={shownNotice.tone === "success" ? undefined : "alert"}
      aria-live={shownNotice.tone === "success" ? "polite" : "assertive"}
      style={{
        margin: 12,
        padding: 12,
        gap: 8,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: shownNotice.tone === "success" ? colors.border : colors.statusDanger,
        backgroundColor: colors.surface1,
      }}
    >
      <Text style={{ color: shownNotice.tone === "success" ? colors.foreground : colors.statusDanger, fontSize: 13, lineHeight: 19 }}>{shownNotice.message}</Text>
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
  // A dialog over the panel marks everything behind it inert, so an actionable
  // notice moves into the live layer — a dialog of its own above whatever is
  // open — while a notice over the bare panel stays a banner. A failure can be
  // seen but never pressed otherwise (#112 recheck).
  const actionable = Boolean(shownNotice && shownNotice.actions.length);
  const overPanel = useModalOpen();
  const noticeInDialog = actionable && overPanel;
  const notice = noticeInDialog ? null : noticeBody;
  return (
    <View style={{ flex: 1, minHeight: "100%", backgroundColor: colors.surface0 }}>
      {notice}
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
      <Modal title={shownPage?.name ?? ""} open={Boolean(shownPage)} onOpenChange={(open) => !open && page.set(null)}>
        {shownPage ? <PagePreview page={shownPage} /> : null}
      </Modal>
      {/* Above whatever is open: the dialog the reader is in (the run browser)
          keeps its place, and this one's Retry and Copy are the live controls. */}
      <Modal title="Page preview" open={noticeInDialog} onOpenChange={(open) => !open && pageNotice.set(null)}>
        <Modal.Content>{noticeInDialog ? noticeBody : null}</Modal.Content>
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

// A file Orca opened in this plugin's custom editor (a PDF): upstream's file
// panel for its extension draws it, from the bytes Orca hands the editor.
// Everything else upstream contributes has no place in an editor tab.
export function mountFile(contribute: (client: PluginClientContext) => void | (() => void), root: HTMLElement, file: { name: string; bytes: ArrayBuffer }): () => void {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  let panel: { Component: ComponentType<any> } | null = null;
  const none = () => () => {};
  const emptyDirectory = async () => ({
    entries: [],
    pageInfo: { hasMore: false },
    subscription: { subscribe: (observer: { snapshot(result: unknown): void }) => (observer.snapshot({ entries: [], pageInfo: { hasMore: false } }), () => {}), release: async () => {} },
  });
  const client: PluginClientContext = {
    addWorkspacePanel: none,
    addCommandCenterItem: none,
    addSettingsScreen: none,
    addTimelineTransformer: none,
    addTimelineRenderer: none,
    addFilePanel(contribution) {
      if (contribution.files.extensions.map((each) => each.toLowerCase()).includes(extension)) panel = contribution;
      return () => {};
    },
    addComposerPill: () => ({ update() {}, remove() {} }),
    openPanel() {},
    openSettings() {},
    rpc: (contract, input) => callPluginRpc(contract, (name, value) => orcaFrame().plugin.request(name, value), input as never),
    paseo: { workspaces: { subscribe: none, list: emptyDirectory }, agents: { subscribe: none, list: emptyDirectory } },
  };
  const stop = contribute(client);
  registerFileBytes(file.name, file.bytes, extension === "pdf" ? "application/pdf" : "application/octet-stream");
  const queryClient = new QueryClient();
  const react = createRoot(root);
  const Panel = (panel as { Component: ComponentType<any> } | null)?.Component;
  const pluginFile = { path: file.name, workspaceId: "", size: file.bytes.byteLength };
  react.render(
    <QueryClientProvider client={queryClient}>
      <View style={{ flex: 1, minHeight: "100%", backgroundColor: colors.surface0 }}>
        {Panel ? (
          <Panel theme={orcaTheme} host={{ id: "local", label: "This computer" }} layout={{ compact: false, platform: "web" }} workspaceId="" params={{ path: file.name }} revision={0} tab={{ state: undefined, setState() {}, setModified() {} }} file={pluginFile} />
        ) : (
          <Text style={{ color: colors.foregroundMuted, padding: 16 }}>Progress can't show this file.</Text>
        )}
        <ToastHost />
      </View>
    </QueryClientProvider>,
  );
  return () => {
    stop?.();
    react.unmount();
    closeQueryClient(queryClient);
  };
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
