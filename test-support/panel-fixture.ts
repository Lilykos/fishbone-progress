// The one shell every whole-panel browser fixture mounts through (#305): the
// Orca host stand-in (stub replies, workspace-scoped host calls, a settings
// store that records its writes), Orca's CSS-variable palette, and the panel
// itself via the adapter's mountClient. Each fixture used to re-implement all
// of that — the settings and panel-order fixtures were near-identical copies —
// leaving only its dashboard data as the real difference. A fixture now keeps
// just its data delta (its workspace row, its `progress.get` dashboard, any
// extra replies) and calls `mountPanelFixture(replies, overrides)`.
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

/** Orca's light palette by default and its dark one under data-theme="dark",
 * as CSS variables — the shape test-support/orca-fakes.ts stands in for, so no
 * hex reaches a component. */
export const STANDARD_PALETTE = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
  :root[data-theme="dark"] {
    --orca-background: #121216; --orca-card: #1a1a20; --orca-muted: #26262e;
    --orca-border: #35353f; --orca-foreground: #ededef; --orca-muted-foreground: #a6a6b0;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
  }
`;

/** STANDARD plus the status variables the tooltip stacking check's panel
 * paints with, in both themes. */
export const TOOLTIP_PALETTE = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
    --fb-warning: #b45309; --orca-destructive: #b91c1c;
  }
  :root[data-theme="dark"] {
    --orca-background: #121216; --orca-card: #1a1a20; --orca-muted: #26262e;
    --orca-border: #35353f; --orca-foreground: #ededef; --orca-muted-foreground: #a6a6b0;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
    --fb-warning: #f59e0b; --orca-destructive: #f87171;
  }
`;

export type PanelFixtureOverrides = {
  /** The focused workspace the host stand-in answers `workspace.readContext`
   * for. Defaults to the id of the `adapter.workspace` reply, when it is a row. */
  workspaceId?: string;
  /** Orca settings the panel reads at mount. Defaults to the settings every
   * whole-panel fixture started from: work around waiting questions,
   * notifications on, the spinner indicator. */
  settings?: Record<string, unknown>;
  /** The palette CSS to append, STANDARD_PALETTE by default; `false` when the
   * fixture paints its own palette (the screenshots fixture repaints on a
   * fragment change). */
  palette?: string | false;
  /** Answers a request before the reply map is consulted (the screenshots
   * fixture's per-agent `adapter.agent`). Return undefined to fall through. */
  handleRequest?: (name: string, input: unknown) => Promise<unknown> | undefined;
  /** What an unlisted request does: throw (the browser fixtures' habit, so a
   * new read fails loudly) or answer null (the screenshots fixture's). */
  unknownReply?: "throw" | "null";
};

const DEFAULT_SETTINGS: Record<string, unknown> = {
  "questions.mode": "work-around",
  "notifications.questions": true,
  "display.workingIndicator": "spinner",
};

/**
 * Mounts the whole plugin panel in this page through the Orca host stand-in.
 * `replies` is the stub-reply map the fixture's data needs (`progress.get`
 * above all); `overrides` carries only what differs from the shared shell.
 * Settings writes are recorded, in order, on `__settingsWrites` for checks
 * that read what the panel asked Orca to save.
 */
export function mountPanelFixture(replies: Record<string, unknown>, overrides: PanelFixtureOverrides = {}): void {
  const workspaceReply = replies["adapter.workspace"];
  const workspaceId =
    overrides.workspaceId ??
    (workspaceReply && typeof workspaceReply === "object" && "id" in workspaceReply ? String((workspaceReply as { id: unknown }).id) : "");

  const settings: Record<string, unknown> = { ...(overrides.settings ?? DEFAULT_SETTINGS) };
  const writes: [string, unknown][] = [];
  (globalThis as Record<string, unknown>).__settingsWrites = writes;

  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input?: unknown) => {
        if (overrides.handleRequest) {
          const handled = await overrides.handleRequest(name, input);
          if (handled !== undefined) return handled;
        }
        if (name in replies) return replies[name];
        if (overrides.unknownReply === "null") return null;
        throw new Error(`Unexpected RPC ${name}`);
      },
    },
    host: {
      call: async (method: string) => (method === "workspace.readContext" ? { workspaceId } : method === "agents.list" ? { agents: [] } : undefined),
    },
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => {
        writes.push([key, value]);
        settings[key] = value;
      },
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };

  if (overrides.palette !== false) {
    const palette = document.createElement("style");
    palette.textContent = overrides.palette ?? STANDARD_PALETTE;
    document.head.append(palette);
  }

  mountClient(contribute, document.getElementById("root")!);
}
