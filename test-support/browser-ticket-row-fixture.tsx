// A real browser page for the ticket row's proofs: an owner's chat title is cut
// short while its issue stays in view, and a working mark is drawn in ink that reads against
// the surface the row is actually painted on — including when Orca changes the
// theme under the mounted row.
//
// The palettes are the panel's own: Orca hands the client CSS variables (see
// test-support/orca-fakes.ts), the browser resolves them, and `colors.surface0`
// is the page while `colors.surface1` is the working row's own background. The
// gray theme is the one that broke: a mid-gray page with a dark card.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { NarrowProvider } from "../client/narrow.tsx";
import { TicketRow } from "../client/ticket-row.tsx";
import type { Ticket } from "../shared/dashboard.ts";
import { BASE_MS } from "./clock.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

// The owner's chat, as Orca's agent poll answers for it: a running Pi agent in
// its own workspace. Only the second row below has an owner.
const chatWorkspace = { id: "w-chat", name: "mac-e1", path: "/repo/worktrees/mac-e1" };
(globalThis as Record<string, unknown>).orca = {
  plugin: {
    request: async (name: string) => {
      if (name === "adapter.agent") {
        return { title: "Mac E1 paging, with a chat title long enough to be cut short at 360px", agent: "pi", requiresAttention: false, attentionReason: null, status: "running", workspace: chatWorkspace };
      }
      if (name === "adapter.workspace") return { name: chatWorkspace.name, directory: chatWorkspace.path };
      if (name === "adapter.open-workspace") return { opened: true };
      return null;
    },
  },
  host: { call: async () => undefined },
  settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
  on: () => ({ dispose() {} }),
};

const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f4f4f5; --orca-muted: #e4e4e7;
    --orca-border: #d4d4d8; --orca-foreground: #18181b; --orca-muted-foreground: #666666;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
  :root[data-theme="dark"] {
    --orca-background: #101014; --orca-card: #17171c; --orca-muted: #222228;
    --orca-border: #33333b; --orca-foreground: #ededf0; --orca-muted-foreground: #a1a1aa;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
  }
  :root[data-theme="gray"] {
    --orca-background: #a0a0a0; --orca-card: #505050; --orca-muted: #eeeeee;
    --orca-border: #ffffff; --orca-foreground: #18181b; --orca-muted-foreground: #2c2c2c;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
`;
document.head.append(palette);

const now = BASE_MS;

// The row that lost its estimate: a working ticket with a long stage name, seven
// minutes of work and a one-hour estimate (#55's meta line).
const ticket: Ticket = {
  id: "T01",
  title: "T01: Signed URLs",
  points: 3,
  status: "working",
  statusSince: "2026-11-26T10:20:00.000Z",
  stage: "Verifying both regressions against a narrow panel, at 320 and 430",
  stageSince: "2026-11-26T11:00:00.000Z",
  workingSince: "2026-11-26T11:53:00.000Z",
  lastUpdateAt: "2026-11-26T11:57:00.000Z",
  history: [],
};

// The same working ticket, owned by the chat above and written up on a GitHub issue.
const chatTicket: Ticket = {
  ...ticket,
  id: "T02",
  title: "T02: Paging by visible range",
  stage: "Build",
  stageSince: "2026-11-26T11:00:00.000Z",
  owner: { agentId: "pi-1", workspaceId: "w-chat", agentKind: "pi", claimed: true },
  source: { url: "https://github.com/Lilykos/fishbone-progress/issues/829" },
};

// A blocked ticket with a long reason, the same chat and issue: the reason must give
// way too, so the issue still fits on a 320px pane (#181 review).
const blockedTicket: Ticket = {
  ...chatTicket,
  id: "T03",
  title: "T03: Notarize the app",
  status: "blocked",
  note: "Needs the Apple ID password and the team's signing certificate before it can go on",
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

function App() {
  // The panel trims at a 400px pane; the page width stands in for that pane.
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 400);
  useEffect(() => {
    const measure = () => setNarrow(window.innerWidth <= 400);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return (
    <QueryClientProvider client={client}>
        <NarrowProvider value={narrow}>
          {/* The panel body: surface0. The working row is painted surface1 (#1026/#10). */}
          <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%", padding: 0 }}>
            <View id="host">
              <TicketRow colors={colors} ticket={ticket} liveness="running" now={now} onOpen={() => {}} deliverables={0} />
            </View>
            <View id="chat-host">
              <TicketRow colors={colors} ticket={chatTicket} liveness="running" now={now} onOpen={() => {}} deliverables={0} />
            </View>
            <View id="blocked-host">
              <TicketRow colors={colors} ticket={blockedTicket} liveness="running" now={now} onOpen={() => {}} deliverables={0} />
            </View>
          </View>
          <button
            id="theme"
            onClick={() => {
              const root = document.documentElement;
              const next = root.dataset.theme === "dark" ? "gray" : root.dataset.theme === "gray" ? "" : "dark";
              if (next) root.dataset.theme = next;
              else delete root.dataset.theme;
            }}
          >
            Theme
          </button>
        </NarrowProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
