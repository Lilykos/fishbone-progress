// A real browser page for the ticket row's two proofs: the estimate stays visible
// when the stage is long, and a working mark is drawn in ink that reads against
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
import { RadioCards, SettingsCard } from "@getpaseo/plugin/client/ui";
import { WorkingIndicator } from "../client/agent-mark.tsx";
import { ProgressLanguageProvider } from "../client/language.tsx";
import { NarrowProvider } from "../client/narrow.tsx";
import { TicketRow } from "../client/panel.tsx";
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
  :root[data-theme="gray"] {
    --orca-background: #a0a0a0; --orca-card: #505050; --orca-muted: #eeeeee;
    --orca-border: #ffffff; --orca-foreground: #18181b; --orca-muted-foreground: #2c2c2c;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
`;
document.head.append(palette);

const now = Date.parse("2026-11-26T12:00:00.000Z");

// The row that lost its estimate: a working ticket with a long stage name, seven
// minutes of work and a one-hour estimate (#55's meta line).
const ticket: Ticket = {
  id: "T01",
  title: "T01: Signed URLs",
  estimateMin: 60,
  status: "working",
  statusSince: "2026-11-26T10:20:00.000Z",
  stage: "Verifying both regressions against a narrow panel, at 320 and 430",
  stageSince: "2026-11-26T11:00:00.000Z",
  workingSince: "2026-11-26T11:53:00.000Z",
  lastUpdateAt: "2026-11-26T11:57:00.000Z",
  history: [],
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
          {/* The panel body: surface0. The working row is painted surface1 (#1026/#10). */}
          <View id="panel" style={{ backgroundColor: colors.surface0, width: "100%", padding: 0 }}>
            <View id="host">
              <TicketRow colors={colors} ticket={ticket} liveness="running" now={now} onOpen={() => {}} deliverables={0} />
            </View>
          </View>
          {/* The Settings screen's own composition (#103/#111, T03): the working
              indicator's compact chips, where the chosen chip paints surface2 and an
              unchosen one surface0, over the SettingsCard that paints surface1 — so a
              transparent surface shows the card, not the page. */}
          <View id="settings" style={{ backgroundColor: colors.surface0, width: "100%", padding: 12 }}>
            <SettingsCard>
              <View style={{ padding: 12, gap: 6 }}>
                <RadioCards
                  variant="chips"
                  label="Working indicator"
                  value="sparkle"
                  options={[
                    {
                      // The chosen chip paints surface2 (adapter/ui.tsx RadioCards).
                      value: "sparkle",
                      label: "Sparkle",
                      description: "A four-point sparkle, turning.",
                      preview: (
                        <View id="settings-chosen">
                          <WorkingIndicator style="sparkle" colors={colors} surface="surface2" restsOn="surface1" reduced />
                        </View>
                      ),
                    },
                    {
                      // An unchosen chip paints surface0 — the page token — on the
                      // same SettingsCard.
                      value: "braille",
                      label: "Braille",
                      description: "A braille spinner.",
                      preview: (
                        <View id="settings-unchosen">
                          <WorkingIndicator style="braille" colors={colors} surface="surface0" restsOn="surface1" reduced />
                        </View>
                      ),
                    },
                  ]}
                  onValueChange={() => {}}
                />
              </View>
            </SettingsCard>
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
      </ProgressLanguageProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
