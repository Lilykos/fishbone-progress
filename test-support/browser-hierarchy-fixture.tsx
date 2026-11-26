// A real browser page for the panel hierarchy checks (#55): the run identity
// line and a question's option card, in Orca's CSS-variable palettes, at narrow
// and wide widths and under the keyboard. The palette is resolved by the browser
// exactly as the Orca panel's is, so light and dark are the same component.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Text, View } from "react-native";
import { ToastHost } from "@getpaseo/plugin/client/ui";
import { ProgressLanguageProvider } from "../client/language.tsx";
import { NarrowProvider } from "../client/narrow.tsx";
import { WorkspaceIdContext } from "../client/orca-workspace.ts";
import { QuestionDetail } from "../client/questions.tsx";
import { RunIdentity } from "../client/run-identity.tsx";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

// Orca's theme arrives as these variables; a page with only a light palette
// would hide a theme bug, so both are defined here.
const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f6f6f6; --orca-muted: #ececec;
    --orca-border: #d4d4d4; --orca-foreground: #18181b; --orca-muted-foreground: #666666;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
  :root[data-theme="dark"] {
    --orca-background: #111113; --orca-card: #1b1b1f; --orca-muted: #26262b;
    --orca-border: #34343b; --orca-foreground: #f4f4f5; --orca-muted-foreground: #a1a1aa;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #111113;
  }
`;
document.head.append(palette);

const workspace = { name: "a-very-long-worktree-name-for-the-feature", branch: "Lilykos/a-very-long-branch-name-for-this-feature" };
const startedAt = "2026-11-26T18:08:00.000Z";

const question = {
  id: "Q7",
  title: "Export format",
  question: "Which format should the first export support, and how should its columns be ordered when a spreadsheet opens it?",
  options: [
    { letter: "A", label: "CSV, in the order the table shows on screen", consequence: "Works in every spreadsheet and keeps this release small." },
    { letter: "B", label: "PDF, one page per record with a fixed header", consequence: "Better for sending a finished report to somebody else." },
    { letter: "C", label: "XLSX, with one sheet per workspace", consequence: "Keeps every workspace apart, but needs a new dependency." },
  ],
  recommended: "A",
  state: "waiting" as const,
  files: [],
  askedAt: "2026-11-26T17:58:00.000Z",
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
      <ProgressLanguageProvider>
        <NarrowProvider value={narrow}>
          <WorkspaceIdContext.Provider value="workspace-check">
            <View id="panel" style={{ padding: 12, gap: 10, backgroundColor: colors.surface0 }}>
              <button id="before">Before the panel</button>
              <View id="identity">
                <RunIdentity colors={colors} workspace={workspace} startedAt={startedAt} />
              </View>
              <Text id="scope" style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>
                Other local workspaces on this computer
              </Text>
              <View id="question-card" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 6, padding: 8 }}>
                <QuestionDetail
                  colors={colors}
                  question={question}
                  now={Date.parse("2026-11-26T18:00:00.000Z")}
                  root="/repo"
                  onCopy={() => {}}
                  onOpenAttachment={() => {}}
                />
              </View>
              <button id="theme" onClick={() => (document.documentElement.dataset.theme = document.documentElement.dataset.theme === "dark" ? "" : "dark")}>
                Theme
              </button>
              <button id="after">After the panel</button>
            </View>
            <ToastHost />
          </WorkspaceIdContext.Provider>
        </NarrowProvider>
      </ProgressLanguageProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
