// The one jsdom mount for unit renders (#304), and the rule for choosing it.
//
// - Unit render: one component (or a small tree) with scripted `orca` answers
//   — `mount()` below. The tree does not go through Orca's panel frame, so
//   the test scripts `plugin.request` itself and shrinks timers by settling
//   under `act` instead of sleeping guessed amounts.
// - Full panel: what `contribute()` draws through Orca's panel frame (the
//   focus store, pills, the settings screen) — `mountClient` in
//   adapter/host.tsx. Pick it when the frame's behaviour is part of what is
//   under test; a component test that mounts the frame ends up testing the
//   frame, not the component.
//
// The panel's `host` in either case is `fakeOrcaHost` from ./orca-fakes.ts
// (#90); these helpers only own the React tree's lifecycle: createRoot, the
// query client the panel's hooks expect, rerender/poll, and unmount cleanup.
import { act, Fragment, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WAIT_STEP_MS, waitFor } from "./wait.ts";

export type MountOptions = {
  /**
   * The query client to mount with, or `false` for a pure render that needs
   * no provider at all. Default: a fresh client that never retries and never
   * goes stale, as the panel's own reads expect. Pass one to share a cache
   * between mounts, or to instrument it (invalidations, refetches).
   */
  client?: QueryClient | false;
  /** Extra providers around the element, inside the query provider. */
  wrap?: (node: ReactNode) => ReactNode;
  /** Clear the document body first, as renders that query it wholesale do. */
  clearBody?: boolean;
  /** How long to let the first paint settle under `act`, in ms. Default 20. */
  settleMs?: number;
};

const tick = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** One settle step under `act`: the pause every poll in the suite takes. */
export const settleAct = () => tick(WAIT_STEP_MS);

/**
 * Poll until `done` holds, settling one step under `act` between reads. The
 * loop the full-panel tests hand-rolled per file (`for (wait < 80 && …)`),
 * on wait.ts's deadline: it ends at the first matching read and only times
 * out when the state really never arrives.
 */
export async function settleUntil(done: () => boolean, label = "the expected state"): Promise<void> {
  await waitFor(
    async () => {
      await settleAct();
      return done();
    },
    Boolean,
    label,
    { step: 0 },
  );
}

/** Read `read()` after one settle step — a waitFor read that lets effects land. */
export async function settled<T>(read: () => T): Promise<T> {
  await settleAct();
  return read();
}

export type Mounted = {
  container: HTMLElement;
  root: Root;
  /** The mount's query client, or null for a pure render. */
  client: QueryClient | null;
  text(): string;
  rerender(next: ReactNode, settleMs?: number): Promise<void>;
  /** One panel poll: every query refetches, then a settle step. */
  poll(): Promise<void>;
  unmount(): Promise<void>;
};

export async function mount(element: ReactNode, options: MountOptions = {}): Promise<Mounted> {
  if (options.clearBody) document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = options.client === false ? null : (options.client ?? new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }));
  const tree = (node: ReactNode) => {
    const inner = options.wrap ? options.wrap(h(Fragment, null, node)) : h(Fragment, null, node);
    return client ? h(QueryClientProvider, { client }, inner) : inner;
  };
  await act(async () => void root.render(tree(element)));
  await tick(options.settleMs ?? 20);
  return {
    container,
    root,
    client,
    text: () => container.textContent ?? "",
    async rerender(next, settleMs = 20) {
      await act(async () => void root.render(tree(next)));
      await tick(settleMs);
    },
    async poll() {
      if (!client) throw new Error("poll() needs a query client");
      await act(async () => {
        await client.refetchQueries();
      });
      await tick(20);
    },
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
