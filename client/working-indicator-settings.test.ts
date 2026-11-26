// #103: the Display section's working indicator over Orca's own setting, and the
// mounted panel's rows following it live. A file of its own so the panel's
// settings store binds to this test's Orca stub.
import { clearThemeVariables, themeVariable } from "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:working-indicator:local";
const DIRECTORY = "/tmp/working-indicator-checkout";

function stubOrca(options: { tickets: unknown[]; agent: unknown; run: unknown }) {
  const writes: [string, unknown][] = [];
  const settings: Record<string, unknown> = {};
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "working-indicator-checkout",
    title: null,
    status: "done",
  };
  const dashboard = {
    configured: true,
    dashboard: {
      run: options.run,
      updatedAt: "2026-11-27T12:00:00.000Z",
      stale: false,
      headline: [],
      stuck: [],
      reporting: [],
      questions: { open: [], answered: [] },
      deliverables: [],
      activity: [],
      ticker: null,
      progress: { percent: 0, doneMin: 0, totalMin: 0, segments: [] },
      tickets: options.tickets,
      issues: [],
    },
    panelOpened: true,
    file: "/tmp/home/.local/state/orca-progress/workspaces/x.jsonl",
    savedTo: null,
    inRepo: true,
    lastSave: null,
    root: DIRECTORY,
    version: "v1",
  };
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string) => {
        switch (name) {
          case "adapter.workspace":
            return workspace;
          case "adapter.agent":
            return options.agent;
          case "progress.get":
            return dashboard;
          case "adapter.workspaces":
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "working-indicator-checkout", status: "done" }];
          case "progress.attention":
            return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true };
          case "progress.whats-new.get":
            return null;
          case "progress.launcher.status":
            return { path: "/tmp/home/.local/bin/orca-progress", state: "current", onPath: true };
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return { state: "current", targets: [{ path: "/tmp/home/.claude/skills/orca-progress", state: "current" }] };
          case "progress.skill.read":
            return { markdown: "# orca-progress", description: "Record progress" };
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : method === "agents.list" ? { agents: [] } : undefined) },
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
  return { writes };
}

// Every colour a mark paints inside its box: a ring's border, a dot's fill, a
// glyph's ink. The spinner's gap is transparent, which is not paint.
function ink(mark: Element | null): string[] {
  return mark
    ? [...mark.querySelectorAll<HTMLElement>("*")]
        .flatMap((node) => (["color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor"] as const).map((name) => node.style[name]))
        .filter((value) => Boolean(value) && value !== "transparent" && value !== "rgba(0, 0, 0, 0)")
    : [];
}

async function settle(predicate: () => boolean) {
  for (let wait = 0; wait < 80 && !predicate(); wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
}

// #103: the working indicator is one more Orca setting. It defaults to the
// spinner, round-trips through `display.workingIndicator`, offers each style
// with a live preview, and the mounted panel's rows follow it without a reload.
test("the working indicator round-trips and the mounted rows follow it live (#103)", async () => {
  const { writes } = stubOrca({
      run: {
        title: "Indicator run",
        itemLabel: "Ticket",
        startedAt: "2026-11-27T09:00:00.000Z",
        finished: { at: "2026-11-27T12:00:00.000Z", outcome: "Done" },
      },
      tickets: [
        {
          id: "T01",
          title: "T01: Signed URLs",
          estimateMin: 60,
          status: "working",
          statusSince: "2026-11-27T09:00:00.000Z",
          workingSince: "2026-11-27T09:00:00.000Z",
          lastUpdateAt: "2026-11-27T11:55:00.000Z",
          owner: { agentId: "agent-live", claimed: true },
          history: [],
        },
      ],
      agent: { title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" },
  });
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  const panelText = () => element.textContent ?? "";
  await settle(() => /T01: Signed URLs/.test(panelText()));
  // The owner poll and the settings read both answer after the first paint.
  await settle(() => Boolean(element.querySelector('[data-testid="working-indicator-spinner"]')));

  // The default: the spinner, and the words on the row, so the animation is
  // never the only signal.
  assert.ok(element.querySelector('[data-testid="working-indicator-spinner"]'), "the default working indicator is the spinner");
  assert.ok(
    [...element.querySelectorAll<HTMLElement>("[aria-label]")].some((node) => /is working on T01: Signed URLs/.test(node.getAttribute("aria-label") ?? "")),
    "the row still says the agent is working in words",
  );

  const cog = element.querySelector<HTMLElement>('[aria-label="Open Progress settings"]');
  assert.ok(cog, "the panel has its settings cog");
  await act(async () => void cog.click());
  await settle(() => /Working indicator/.test(document.body.textContent ?? ""));
  const display = [...document.body.querySelectorAll<HTMLElement>('[role="radiogroup"]')].find((group) => group.getAttribute("aria-label") === "Working indicator");
  assert.ok(display, "the Display section offers the working indicator as a radio group");
  const cards = [...display.querySelectorAll<HTMLElement>('[role="radio"]')];
  assert.deepEqual(
    cards.map((card) => card.getAttribute("aria-label")),
    ["Spinner", "Sparkle", "Braille", "Pulse", "Dots", "Agent's own"],
    "all six styles are offered",
  );
  assert.deepEqual(cards.map((card) => card.getAttribute("aria-checked")), ["true", "false", "false", "false", "false", "false"], "the default spinner is checked");
  assert.match(cards[5].textContent ?? "", /Sparkle for Claude, braille for Codex and Pi/, "Agent's own explains its mapping");
  // Every option carries a live preview of its own mark; Agent's own previews
  // the spinner it falls back to when no agent is there to ask.
  assert.deepEqual(
    cards.map((card) => card.querySelector("[data-testid]")?.getAttribute("data-testid") ?? ""),
    [
      "working-indicator-spinner",
      "working-indicator-sparkle",
      "working-indicator-braille",
      "working-indicator-pulse",
      "thinking-dots",
      "working-indicator-spinner",
    ],
    "each card draws its own style beside the label",
  );

  // #111: the previews are drawn in the panel's ink — the sparkle too — and never
  // in the theme's accent, so a theme whose accent sinks into its background can't
  // hide the mark in Settings either; the preview and the row decide the same way.
  const previews = cards.map((card) => card.querySelector("[data-testid]"));
  for (const [index, mark] of previews.entries()) {
    assert.ok(ink(mark).length > 0, "every preview paints its mark");
    assert.ok(
      ink(mark).every((value) => value === "var(--orca-foreground)"),
      `${cards[index].getAttribute("aria-label")} previews the panel's ink and nothing else: ${ink(mark).join(", ")}`,
    );
  }
  assert.deepEqual(
    ink(element.querySelector('[data-testid="working-indicator-spinner"]')),
    ink(previews[0]),
    "the Settings preview and the row draw the same ink",
  );

  // Picking braille writes Orca's own setting, and the mounted row changes mark
  // without a reload (the panel reads the same store).
  await act(async () => void cards[2].click());
  await settle(() => writes.some(([key, value]) => key === "display.workingIndicator" && value === "braille"));
  assert.ok(writes.some(([key, value]) => key === "display.workingIndicator" && value === "braille"), "one write, to Orca's own setting");
  await settle(() => Boolean(element.querySelector('[data-testid="working-indicator-braille"]')));
  assert.ok(element.querySelector('[data-testid="working-indicator-braille"]'), "the row follows the saved style live");
  assert.equal(element.querySelector('[data-testid="working-indicator-spinner"]'), null, "and stops drawing the old one");
  assert.ok(
    [...element.querySelectorAll<HTMLElement>("[aria-label]")].some((node) => /is working on T01: Signed URLs/.test(node.getAttribute("aria-label") ?? "")),
    "the words stay the same whatever the style",
  );

  // The three dots are still one of the choices.
  const dotsCard = [...display.querySelectorAll<HTMLElement>('[role="radio"]')][4];
  await act(async () => void dotsCard.click());
  await settle(() => Boolean(element.querySelector('[data-testid="thinking-dots"]')));
  assert.ok(element.querySelector('[data-testid="thinking-dots"]'), "dots is the old mark, now a choice");
  assert.ok(writes.some(([key, value]) => key === "display.workingIndicator" && value === "dots"));
  await act(async () => void unmount());
});

// Luna's review of #111: the ink is a concrete black or white, chosen from the
// background the panel paints, so a mounted panel has to notice Orca switching the
// theme's CSS variables. The row used to keep the previous mode's ink until an
// unrelated poll repainted it.
test("a mounted panel's working ink follows Orca switching the theme's variables", async () => {
  const root = document.documentElement;
  stubOrca({
    run: {
      title: "Theme run",
      itemLabel: "Ticket",
      startedAt: "2026-11-27T09:00:00.000Z",
      finished: { at: "2026-11-27T12:00:00.000Z", outcome: "Done" },
    },
    tickets: [
      {
        id: "T01",
        title: "T01: Signed URLs",
        estimateMin: 60,
        status: "working",
        statusSince: "2026-11-27T09:00:00.000Z",
        workingSince: "2026-11-27T09:00:00.000Z",
        lastUpdateAt: "2026-11-27T11:55:00.000Z",
        owner: { agentId: "agent-live", claimed: true },
        history: [],
      },
    ],
    agent: { title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" },
  });
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  try {
    // Orca's real theme: the variables live on the root, and they change under a
    // mounted panel when someone picks the other theme (in jsdom they go on the
    // body too, which is where the ink asks; see themeVariable).
    themeVariable("--orca-background", "#101014");
    await act(async () => void (unmount = mountClient(contribute, element)));
    // Whatever style the panel's own store last saved (the test above leaves one
    // behind) draws the same ink; the three dots paint it three times.
    const rowMark = () => element.querySelector('[data-testid^="working-indicator-"]') ?? element.querySelector('[data-testid="thinking-dots"]');
    const painted = () => [...new Set(ink(rowMark()))];
    await settle(() => Boolean(rowMark()));
    assert.ok(rowMark(), "the row draws its working mark");
    assert.deepEqual(painted(), ["rgb(255, 255, 255)"], "a dark panel paints the row's mark white");

    await act(async () => {
      themeVariable("--orca-background", "#ffffff");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle(() => painted()[0] === "rgb(0, 0, 0)");
    assert.deepEqual(painted(), ["rgb(0, 0, 0)"], "the same mounted row turns black with the panel");

    // A theme that paints its background instead of naming a variable counts too.
    await act(async () => {
      themeVariable("--orca-background", null);
      root.style.backgroundColor = "#0b0b0d";
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle(() => painted()[0] === "rgb(255, 255, 255)");
    assert.deepEqual(painted(), ["rgb(255, 255, 255)"], "a painted dark theme turns it white again");
  } finally {
    clearThemeVariables();
    await act(async () => void unmount());
    element.remove();
  }
});
