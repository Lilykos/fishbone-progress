// A real browser page for the task dialog's header and body at phone width: the
// header repeats the row's two lines without the source, so a long chat title must
// cut short with an ellipsis and the Issue button must stay in view, and nothing may scroll the
// page sideways at 360px. Orca's CSS variables and fakes, as the panel gets them.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { NarrowProvider } from "../client/narrow.tsx";
import { TicketStoryView } from "../client/ticket-dialog.tsx";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import { BASE_MS } from "./clock.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

// The owner's chat, as Orca's agent poll answers for it: a running Pi agent in its
// own workspace, under a title long enough to be cut short at 360px.
const CHAT_TITLE = "Gear menu and indicator dropdown, with a chat title long enough to be cut short at 360px";
const chatWorkspace = { id: "w-chat", name: "mac-e1", path: "/repo/worktrees/mac-e1" };
(globalThis as Record<string, unknown>).orca = {
  plugin: {
    request: async (name: string) => {
      if (name === "adapter.agent") {
        return { title: CHAT_TITLE, agent: "pi", requiresAttention: false, attentionReason: null, status: "running", workspace: chatWorkspace };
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
`;
document.head.append(palette);

const now = BASE_MS;
const ticket: Ticket = {
  id: "T02",
  title: "T02: Paging by visible range, with a title long enough to wrap in the dialog's frame",
  points: 3,
  status: "working",
  statusSince: "2026-11-26T10:20:00.000Z",
  stage: "Build",
  stageSince: "2026-11-26T11:00:00.000Z",
  workingSince: "2026-11-26T10:20:00.000Z",
  lastUpdateAt: "2026-11-26T11:57:00.000Z",
  note: "Menu renders under the gear; wiring Save to the repo's states next, then the keyboard tests.",
  owner: { agentId: "pi-1", workspaceId: "w-chat", agentKind: "pi", claimed: true },
  source: { url: "https://github.com/Lilykos/fishbone-progress/issues/829" },
  history: [
    { at: "2026-11-26T10:20:00.000Z", status: "working" },
    { at: "2026-11-26T10:40:00.000Z", note: "Scoping the menu against the indicator dropdown, which shares its list" },
    { at: "2026-11-26T11:00:00.000Z", stage: "Build" },
  ],
};

const dashboard: Dashboard = {
  run: { title: "Run", itemLabel: "Task", startedAt: "2026-11-26T09:00:00.000Z" },
  updatedAt: "2026-11-26T12:00:00.000Z",
  stale: false,
  headline: [],
  reporting: [],
  stuck: [],
  questions: { open: [], answered: [] },
  deliverables: [],
  activity: [
    {
      id: "A1",
      text: "Keyboard tests pass: arrows, Home and End, and Escape returns focus to the gear, all in one long line that wraps",
      ticketId: "T02",
      at: "2026-11-26T11:30:00.000Z",
    },
  ],
  ticker: null,
  progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
  tickets: [ticket],
  issues: [],
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

function App() {
  return (
    <QueryClientProvider client={client}>
      <NarrowProvider value={true}>
        <View id="dialog-host" style={{ backgroundColor: colors.surface0, width: "100%", padding: 16 }}>
          <TicketStoryView
            colors={colors}
            dashboard={dashboard}
            ticket={ticket}
            now={now}
            liveness="running"
            compact
            context={{ workspaceId: "w-here", workspaceDirectory: "/repo/main" }}
            onOpenAttachment={() => {}}
            onOpenQuestion={() => {}}
            onOpenAgent={() => {}}
          />
        </View>
      </NarrowProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
