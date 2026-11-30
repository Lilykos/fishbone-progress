// The folded Done row (#218) in a real browser: three finished tickets and one skipped
// one (or, with #case=long in the hash, a long count), drawn by FinishedRow exactly as the panel draws it. The pane is narrow when the
// page is 400px or less (as the panel's own NarrowProvider decides), and the palette is
// Orca's CSS variables (test-support/orca-fakes.ts), light by default and dark when the
// page's data-theme says so.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { NarrowProvider } from "../client/narrow.tsx";
import { FinishedRow } from "../client/panel.tsx";
import type { Ticket } from "../shared/dashboard.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;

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
`;
document.head.append(palette);

// A fixed clock: the done tickets' minutes are whole, so the figure is exact on every run.
const base = Date.parse("2026-11-26T12:00:00.000Z");
const ago = (minutes: number) => new Date(base - minutes * 60_000).toISOString();
const finishedTicket = (id: string, workedMin: number, statusMinAgo: number, status: "done" | "skipped"): Ticket => ({
  id,
  title: `${id}: Finished work`,
  estimateMin: 30,
  status,
  statusSince: ago(statusMinAgo),
  workingSince: ago(statusMinAgo + workedMin),
  lastUpdateAt: ago(statusMinAgo),
  history: [],
});

// Three done tickets (1h 58m in all) and one skipped one, so the count reads "3 done · 1 skipped".
// #case=long: a count too long for a 320px row, so the count must truncate while the
// figure keeps its width: 12,345 done tickets and 99,999 skipped ones (done ones took no
// time, so the figure is the short "Took" value).
const long = location.hash.includes("case=long");
const tickets: Ticket[] = long
  ? [
      ...Array.from({ length: 12345 }, (_, index) => finishedTicket(`D${index + 1}`, 0, 300, "done")),
      ...Array.from({ length: 99999 }, (_, index) => finishedTicket(`S${index + 1}`, 0, 400, "skipped")),
    ]
  : [
      finishedTicket("T01", 50, 200, "done"),
      finishedTicket("T02", 38, 150, "done"),
      finishedTicket("T03", 30, 100, "done"),
      finishedTicket("T04", 10, 60, "skipped"),
    ];

function App() {
  // The panel trims at a 400px pane; the page width stands in for that pane.
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 400);
  useEffect(() => {
    const measure = () => setNarrow(window.innerWidth <= 400);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return (
    <NarrowProvider value={narrow}>
      <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%", padding: 0 }}>
        <View id="host">
          <FinishedRow colors={colors} tickets={tickets} onPress={() => {}} />
        </View>
      </View>
    </NarrowProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
