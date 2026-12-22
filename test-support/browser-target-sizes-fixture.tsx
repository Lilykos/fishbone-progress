import { useState } from "react";
// The listed small controls (#303) in a real browser, drawn exactly as the panel
// draws them, so their hit boxes can be measured: the error Retry, the ticket
// dialog's Open workspace, the empty state's Commands and paths disclosure, the
// review buttons, and the answer chips (copy, deliver/type, change, record,
// cancel, and the conflict replace that appears after a refused record). The
// palette is Orca's CSS variables (test-support/orca-fakes.ts).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { ToastHost } from "@getpaseo/plugin/client/ui";
import { ErrorCallout } from "../client/brand-header.tsx";
import { EmptyState } from "../client/empty-state.tsx";
import { DialogButton } from "../client/preview-actions.tsx";
import { FullScreenImage } from "../client/preview-fullscreen.tsx";
import { WorkspaceIdContext } from "../client/orca-workspace.ts";
import { ReviewControls } from "../client/review.tsx";
import { AnswerFlow } from "../client/send-answer.tsx";
import { TicketWhere } from "../client/ticket-origin.tsx";
import type { Question, Ticket } from "../shared/dashboard.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f4f4f5; --orca-muted: #e4e4e7;
    --orca-border: #d4d4d8; --orca-foreground: #18181b; --orca-muted-foreground: #666666;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
`;
document.head.append(palette);

// Answered as Orca and the panel's worker answer them in the jsdom checks: tools
// unsupported, a chat target for Q1 (copy offered), a live terminal for Q2/Q3, and
// a conflict for Q3's record so the replace chip appears.
(globalThis as Record<string, unknown>).orca = {
  plugin: {
    request: async (name: string, input: { questionId?: string } = {}) => {
      if (name === "progress.tools.status") return { state: "unsupported" };
      if (name === "adapter.answer-target") {
        return input.questionId === "Q1"
          ? { available: false, reason: "chat_unsupported" }
          : { available: true, terminalId: "t1", title: "Porting" };
      }
      if (name === "adapter.record-answer") return { state: "conflict", recorded: { choice: "B", source: "panel" } };
      if (name === "adapter.open-workspace") return { opened: true };
      return null;
    },
  },
  host: { call: async () => undefined },
  settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
  on: () => ({ dispose() {} }),
};

const question = (id: string): Question => ({
  id,
  title: "Visibility",
  question: "Public or private?",
  options: [
    { letter: "A", label: "Public" },
    { letter: "B", label: "Private" },
  ],
  recommended: "A",
  state: "waiting",
  files: [],
  askedAt: "2026-11-26T11:00:00Z",
});
const saved = (id: string): Question => ({ ...question(id), answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } });

const ticket: Ticket = {
  id: "T02",
  title: "T02: Worked elsewhere",
  points: 3,
  status: "working",
  statusSince: "2026-11-26T10:20:00.000Z",
  workingSince: "2026-11-26T10:20:00.000Z",
  lastUpdateAt: "2026-11-26T11:57:00.000Z",
  history: [],
  owner: { agentId: "pi-1", workspaceId: "w-other", claimed: true },
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

function App() {
  const [fullscreen, setFullscreen] = useState(false);
  return (
    <QueryClientProvider client={client}>
      <WorkspaceIdContext.Provider value="w">
        <ToastHost />
        <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%", padding: 12, gap: 16 }}>
          <ErrorCallout colors={colors} message="Reading progress failed" hint="The panel asks again on its own." onRetry={() => {}} />
          <TicketWhere colors={colors} ticket={ticket} place={{ id: "w-other", name: "other-worktree", path: "/repo/worktrees/other" }} />
          <EmptyState colors={colors} file="/repo/state.jsonl" />
          <DialogButton colors={colors} icon="Copy" label="Dialog action" onPress={() => {}} />
          <DialogButton colors={colors} icon="Copy" accessibilityLabel="Copy dialog item" onPress={() => {}} />
          <ReviewControls colors={colors} workspaceId="w" deliverableId="D1" title="Panel screenshot" addedAt="2026-11-26T09:00:00.000Z" />
          <ReviewControls
            colors={colors}
            workspaceId="w"
            deliverableId="D2"
            title="Release notes"
            addedAt="2026-11-26T09:00:00.000Z"
            review={{ state: "reviewed", at: "2026-11-26T10:10:00.000Z" }}
          />
          <AnswerFlow question={saved("Q1")} colors={colors} selected={null} text="" onText={() => {}} changing={false} onChanging={() => {}} />
          <AnswerFlow question={saved("Q2")} colors={colors} selected={null} text="" onText={() => {}} changing={false} onChanging={() => {}} />
          <AnswerFlow question={question("Q3")} colors={colors} selected="A" text="" onText={() => {}} changing onChanging={() => {}} />
        </View>
      </WorkspaceIdContext.Provider>
      <button onClick={() => setFullscreen(true)}>Show fullscreen fixture</button>
      {fullscreen && <FullScreenImage title="A long image" uri="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" naturalWidth={1200} ratio={0.05} dimmed={false} onExit={() => {}} />}
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
