// A real browser page for a progress bar segment's tooltip (#237): the header's bar with six
// tasks in five states, mounted at the panel's own width. The fixed clock keeps the Started
// times exact. The fragment's spacer=N adds N px of room above the bar, so the check can see
// the tooltip above it (room) and below it (no room).
import { createRoot } from "react-dom/client";
import { Text, View } from "react-native";
import { NarrowProvider } from "../client/narrow.tsx";
import { ProgressBar } from "../client/progress-bar-view.tsx";
import type { Dashboard, Ticket } from "../shared/dashboard.ts";
import { cssVariableTheme } from "./orca-fakes.ts";

const colors = cssVariableTheme.colors;
const NOW = "2026-11-26T12:00:00.000Z";
const params = new URLSearchParams(location.hash.slice(1));
const spacer = Number(params.get("spacer") ?? 0) || 0;
// total=20 adds two tasks (5 and 1 points), so the 1-point task is a narrow segment in a 20-point bar (#237 review).
const wide = params.get("total") === "20";
// card=translucent: the card colour is see-through (the owner's palettes can be), and the text behind the
// spacer is drawn so a card that lets text through shows it (#239).
const translucent = params.get("card") === "translucent";

// Orca's palette as CSS variables: light by default, dark under data-theme="dark".
const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
    --orca-warning: #b45309; --orca-destructive: #b91c1c;
  }
  :root[data-theme="dark"] {
    --orca-background: #121216; --orca-card: #1a1a20; --orca-muted: #26262e;
    --orca-border: #35353f; --orca-foreground: #ededef; --orca-muted-foreground: #a6a6b0;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
    --orca-warning: #f59e0b; --orca-destructive: #f87171;
  }
`;
document.head.append(palette);
if (translucent) {
  const see = document.createElement("style");
  see.textContent = `
    :root { --orca-card: rgba(0, 0, 0, 0.04); }
    :root[data-theme="dark"] { --orca-card: rgba(255, 255, 255, 0.06); }
  `;
  document.head.append(see);
}

const LONG = "Rebuild the signed-URL export flow with retries, an audit trail, a migration for the staging copies and the reviewers notes";

const ticket = (overrides: Partial<Ticket> & Pick<Ticket, "id" | "title" | "points" | "status">): Ticket =>
  ({ statusSince: "2026-11-26T10:00:00.000Z", history: [], ...overrides }) as Ticket;

// Six tasks, one per state the bar draws, with a long title on T03 and a wait on T06.
const tickets: Ticket[] = [
  ticket({
    id: "T01",
    title: "Rebuild the export",
    points: 1,
    status: "done",
    workingSince: "2026-11-26T10:00:00.000Z",
    history: [
      { at: "2026-11-26T10:00:00.000Z", status: "working" },
      { at: "2026-11-26T10:21:00.000Z", status: "done" },
    ],
  }),
  ticket({ id: "T02", title: "Build the parser", points: 3, status: "working", stage: "Build", workingSince: "2026-11-26T10:30:00.000Z", history: [{ at: "2026-11-26T10:30:00.000Z", status: "working" }] }),
  ticket({ id: "T03", title: LONG, points: 2, status: "working", workingSince: "2026-11-26T11:00:00.000Z", history: [{ at: "2026-11-26T11:00:00.000Z", status: "working" }] }),
  ticket({ id: "T04", title: "Notarize the app", points: 5, status: "not_started" }),
  ticket({ id: "T05", title: "Sign <b>the</b> build", points: 2, status: "blocked", workingSince: "2026-11-26T10:45:00.000Z", history: [{ at: "2026-11-26T10:45:00.000Z", status: "working" }, { at: "2026-11-26T11:30:00.000Z", status: "blocked" }] }),
  ticket({ id: "T06", title: "Ship it", points: 1, status: "not_started", waitingFor: { id: "T04", title: "T04: Notarize the app" } }),
];

const all: Ticket[] = wide
  ? [
      ...tickets,
      ticket({ id: "T07", title: "Wide task", points: 5, status: "not_started" }),
      ticket({ id: "T08", title: "Another wide task", points: 1, status: "not_started" }),
    ]
  : tickets;

const progress: Dashboard["progress"] = {
  percent: 7,
  donePoints: 1,
  totalPoints: wide ? 20 : 14,
  forecastLeftMin: null,
  segments: all.map((t) => ({ id: t.id, points: t.points, status: t.status, waiting: Boolean(t.waitingFor) })),
};

function App() {
  return (
    <NarrowProvider value={false}>
      <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%" }}>
        {spacer ? (
          <View style={{ height: spacer, justifyContent: "flex-end", paddingHorizontal: 10 }}>
            {translucent ? (
              <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "700", color: colors.foreground, marginBottom: 8 }}>
                DONE ~7% · DONE ~7% · DONE ~7% · DONE ~7%
              </Text>
            ) : null}
          </View>
        ) : null}
        <View id="bar-host">
          <ProgressBar colors={colors} progress={progress} tickets={all} now={Date.parse(NOW)} liveness="running" reporting={[]} />
        </View>
      </View>
    </NarrowProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
