// A real browser page for the header's progress bar: one segment per task, each in
// its own ticket's state (done, working, quiet, blocked, waiting, not started). The
// theme is the panel's own CSS variables (see test-support/orca-fakes.ts).
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { NarrowProvider } from "../client/narrow.tsx";
import { ProgressBar } from "../client/progress-bar-view.tsx";
import type { Dashboard, ReportingGap } from "../shared/dashboard.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f4f4f5; --orca-muted: #e4e4e7;
    --orca-border: #d4d4d8; --orca-foreground: #18181b; --orca-muted-foreground: #666666;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
    --orca-warning: #b45309; --orca-destructive: #b91c1c;
  }
`;
document.head.append(palette);

// Six segments of different widths, one per state the bar draws. T03 is working past
// its reporting gap, so it is quiet; T06 is blocked on T01, so it is waiting.
const progress: Dashboard["progress"] = {
  percent: 30,
  donePoints: 2,
  totalPoints: 13,
  forecastLeftMin: null,
  segments: [
    { id: "T01", points: 2, status: "done" },
    { id: "T02", points: 3, status: "working" },
    { id: "T03", points: 2, status: "working" },
    { id: "T04", points: 2, status: "blocked" },
    { id: "T05", points: 2, status: "not_started" },
    { id: "T06", points: 2, status: "blocked", waiting: true },
  ],
};

const reporting: ReportingGap[] = [{ ticketId: "T03", title: "T03: Gap", since: "2026-11-26T10:00:00.000Z" }];

function App() {
  return (
    <NarrowProvider value={false}>
      <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%" }}>
        <View id="bar-host">
          <ProgressBar colors={colors} progress={progress} tickets={[]} now={Date.parse("2026-11-26T12:00:00.000Z")} liveness="running" reporting={reporting} />
        </View>
      </View>
    </NarrowProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
