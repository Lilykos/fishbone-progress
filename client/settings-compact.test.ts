// Compact Settings: the Settings screen is compact like Orca's own plugin settings: grouped
// headings with one line of purpose, labelled rows whose control sits beside the
// label, and short helper text instead of a tall description card per option.
// Every existing choice and every immediate save stays.
//
// One test and one Orca stub: the panel's settings stores are created once per
// process and bind to the first stub, so a second mount would still write to the
// first test's fake (the same reason working-indicator-settings.test.ts has a file
// of its own).
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:settings-compact:local";
const DIRECTORY = "/tmp/settings-compact-checkout";

const STORED = { "questions.mode": "stop", "notifications.questions": true, "display.workingIndicator": "braille" };

function stubOrca(stored: Record<string, unknown>) {
  const writes: [string, unknown][] = [];
  // A rejected write, for the one test that needs to see the screen say so.
  const failures = { key: "" };
  const settings: Record<string, unknown> = { ...stored };
  const workspace = {
    id: WORKSPACE,
    projectId: "project",
    projectDisplayName: "repo",
    projectRootPath: DIRECTORY,
    directory: DIRECTORY,
    projectKind: "git",
    kind: "worktree",
    name: "settings-compact-checkout",
    title: null,
    status: "done",
  };
  const dashboard = {
    configured: false,
    dashboard: {
      run: null,
      updatedAt: null,
      stale: false,
      headline: [],
      stuck: [],
      reporting: [],
      questions: { open: [], answered: [] },
      deliverables: [],
      activity: [],
      ticker: null,
      progress: { percent: 0, doneMin: 0, totalMin: 0, segments: [] },
      tickets: [],
      issues: [],
    },
    panelOpened: false,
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
          case "progress.get":
            return dashboard;
          case "adapter.workspaces":
            return [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "settings-compact-checkout", status: "done" }];
          case "progress.attention":
            return { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: false };
          case "progress.whats-new.get":
            return null;
          case "progress.launcher.status":
            return { path: "/tmp/home/.local/bin/orca-progress", state: "current", onPath: true };
          case "progress.tools.status":
            return { state: "unsupported" };
          case "progress.skill.status":
            return { state: "current", targets: [{ path: "/tmp/home/.claude/skills/orca-progress", state: "current" }] };
          case "progress.skill.read":
            return { markdown: "# orca-progress\n\nRecord progress for this worktree.", description: "Record progress" };
          default:
            throw new Error(`Unexpected RPC ${name}`);
        }
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : method === "agents.list" ? { agents: [] } : undefined) },
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => {
        if (key === failures.key) throw new Error("Orca refused this change.");
        writes.push([key, value]);
        settings[key] = value;
      },
      onDidChange: () => ({ dispose() {} }),
    },
    on: () => ({ dispose() {} }),
  };
  return { writes, failures };
}

async function settle(predicate: () => boolean) {
  for (let wait = 0; wait < 80 && !predicate(); wait++) await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
}

const groups = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid^="settings-group-"]')];
const group = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="settings-group-${id}"]`);
const radiosIn = (root: HTMLElement | null) => [...(root?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
// What a reader sees, as opposed to text that is in the document for a screen
// reader only: a hidden hint is absolutely positioned into a 1px clipped box.
const hidden = (node: HTMLElement) => node.style.position === "absolute" && node.style.width === "1px" && node.style.overflow === "hidden";
const hintOn = (row: HTMLElement) => document.getElementById(row.getAttribute("aria-describedby") ?? "");

test("Settings is compact, grouped and still every choice, over Orca's own settings", async () => {
  const { writes, failures } = stubOrca(STORED);
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  await settle(() => /No progress recorded yet/.test(element.textContent ?? ""));
  const cog = element.querySelector<HTMLElement>('[aria-label="Open Progress settings"]');
  assert.ok(cog, "the panel has its settings cog");
  await act(async () => void cog.click());
  await settle(() => /Working indicator/.test(document.body.textContent ?? ""));

  try {
    // Saving is immediate, so the screen says so once, the way Orca's own plugin
    // settings do, instead of a Save button that would only add a click.
    const note = document.body.querySelector<HTMLElement>('[data-testid="settings-saves"]');
    assert.ok(note, "the screen tells the reader how saving works");
    assert.match(note.textContent ?? "", /Changes save on their own/, "one quiet line");

    // Every group is a heading, one line of purpose, then one card of rows.
    assert.deepEqual(
      groups().map((node) => node.getAttribute("data-testid")?.replace("settings-group-", "")),
      ["setup", "display", "questions", "agent"],
      "the screen keeps its four groups",
    );
    for (const node of groups()) {
      assert.ok(node.querySelector('[data-testid="settings-panel"]'), `${node.getAttribute("data-testid")} draws its rows in one card`);
    }
    // Luna's review of cb78b48: each group's title is a heading, so a screen
    // reader can move between groups by heading instead of reading the screen.
    assert.deepEqual(
      groups().map((node) => {
        const heading = node.querySelector<HTMLElement>('[role="heading"]');
        return { heading: heading?.textContent ?? "", level: heading?.tagName === "H2" ? "2" : heading?.getAttribute("aria-level") ?? null };
      }),
      [
        { heading: "Setup", level: "2" },
        { heading: "Display", level: "2" },
        { heading: "Questions", level: "2" },
        { heading: "Agent Skills", level: "2" },
      ],
      "every group is named by its own second-level heading, below the dialog's title",
    );
    assert.equal(document.body.querySelectorAll('[data-testid^="settings-group-"] [role="heading"]').length, 4, "and nothing else in the screen claims to be a heading");
    assert.ok(!group("display")?.querySelector('[role="heading"]')?.textContent?.includes("How a ticket"), "the purpose line stays text, not a heading");
    assert.match(group("display")?.textContent ?? "", /How a ticket's row shows its agent at work/, "Display leads with what the choice does");
    assert.match(group("questions")?.textContent ?? "", /What agents do while a question waits/, "Questions leads with what the choices do");

    // A healthy setup keeps to one quiet row and offers no repair buttons.
    assert.match(group("setup")?.textContent ?? "", /The orca-progress command, the agent skill and its sync are up to date\./);
    assert.equal(
      [...document.body.querySelectorAll<HTMLElement>("[role=button]")].filter((button) => /^(Install|Update|Sync) (command|skill)$/.test(button.textContent ?? "")).length,
      0,
      "healthy setup offers no repairs",
    );

    // The working indicator: still six labelled previews, now compact chips.
    const display = group("display");
    const chooser = display?.querySelector<HTMLElement>('[role="radiogroup"]');
    assert.ok(chooser, "the working indicator is still a radio group");
    assert.equal(chooser.getAttribute("aria-label"), "Working indicator");
    assert.equal(chooser.getAttribute("data-orca-radio-variant"), "chips", "it draws as compact chips, not stacked cards");
    const chips = radiosIn(chooser);
    assert.deepEqual(
      chips.map((chip) => chip.getAttribute("aria-label")),
      ["Spinner", "Sparkle", "Braille", "Pulse", "Dots", "Agent's own"],
      "all six styles are still offered",
    );
    assert.deepEqual(chips.map((chip) => chip.getAttribute("aria-checked")), ["false", "false", "true", "false", "false", "false"], "the stored braille is checked");
    assert.deepEqual(
      chips.map((chip) => chip.querySelector("[data-testid]")?.getAttribute("data-testid") ?? ""),
      ["working-indicator-spinner", "working-indicator-sparkle", "working-indicator-braille", "working-indicator-pulse", "thinking-dots", "working-indicator-spinner"],
      "every chip still draws its own live mark",
    );
    // Compact without losing the explanation: each option's hint stays the radio's
    // accessible description, hidden on screen, and the chosen one is shown once.
    for (const chip of chips) {
      const hint = hintOn(chip);
      assert.ok(hint, `${chip.getAttribute("aria-label")} keeps its description`);
      assert.ok(hidden(hint), `${chip.getAttribute("aria-label")}'s hint costs no height on screen`);
      assert.match(hint.textContent ?? "", /\w/, "and still says something");
    }
    const shown = () => display?.querySelector<HTMLElement>('[data-testid="settings-indicator-hint"]')?.textContent ?? "";
    assert.match(shown(), /The classic terminal spinner\./, "the chosen style's line is shown under the chips");
    assert.equal(hidden(display?.querySelector<HTMLElement>('[data-testid="settings-indicator-hint"]')!), false, "and it is on screen, not hidden");
    assert.ok(display?.textContent?.includes("Braille"), "the chips keep their names beside their marks");

    // One tab stop, and the arrow keys pick the next style and save it at once.
    assert.deepEqual(chips.map((chip) => chip.tabIndex), [-1, -1, 0, -1, -1, -1], "only the chosen chip is in the tab order");
    await act(async () => void chips[2].focus());
    await act(async () => {
      chips[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    await settle(() => writes.some(([key, value]) => key === "display.workingIndicator" && value === "pulse"));
    assert.ok(writes.some(([key, value]) => key === "display.workingIndicator" && value === "pulse"), "one write, to Orca's own setting");
    assert.equal(document.activeElement, chips[3], "the arrow key moves the focus with the choice");
    assert.equal(chips[3].getAttribute("aria-checked"), "true", "and picks it");
    await settle(() => /One dot fading in and out\./.test(shown()));
    assert.match(shown(), /One dot fading in and out\./, "the shown hint follows the choice");

    // A click works the same way, and the hint of the agent's own mark explains it.
    await act(async () => void chips[5].click());
    await settle(() => writes.some(([key, value]) => key === "display.workingIndicator" && value === "agent"));
    assert.ok(writes.some(([key, value]) => key === "display.workingIndicator" && value === "agent"), "the chip saves the style it names");
    await settle(() => /Sparkle for Claude, braille for Codex and Pi/.test(shown()));
    assert.match(shown(), /Sparkle for Claude, braille for Codex and Pi/, "the shown hint follows the choice");

    // The question modes are compact rows with their control on the right, and the
    // notifications switch is a row of the same card.
    const questions = group("questions");
    const panel = questions?.querySelector<HTMLElement>('[data-testid="settings-panel"]');
    assert.ok(panel, "the group draws one card");
    const modeGroup = panel.querySelector<HTMLElement>('[role="radiogroup"]');
    assert.ok(modeGroup, "the modes are a radio group");
    assert.equal(modeGroup.getAttribute("aria-label"), "When an agent asks you a question");
    assert.equal(modeGroup.getAttribute("data-orca-radio-variant"), "rows", "they draw as rows, not stacked cards");
    const rows = radiosIn(modeGroup);
    assert.equal(rows.length, 3, "all three modes stay");
    assert.deepEqual(rows.map((row) => row.getAttribute("aria-checked")), ["true", "false", "false"], "the stored mode is checked");
    for (const row of rows) {
      const hint = hintOn(row);
      assert.ok(hint && !hidden(hint), `${row.getAttribute("aria-label")} explains itself on its own row`);
      const control = row.lastElementChild as HTMLElement | null;
      assert.equal(control?.getAttribute("data-orca-radio-dot"), "", `${row.getAttribute("aria-label")}'s control is the last thing on its row`);
      assert.ok(!hidden(control), "and it is drawn beside the label, not hidden");
    }
    const toggle = panel.querySelector<HTMLElement>('[role="switch"]');
    assert.ok(toggle, "the notifications switch sits in the Questions card");
    assert.equal(toggle.getAttribute("aria-checked"), "true", "and shows Orca's own setting");

    await act(async () => void rows[2].click());
    await settle(() => writes.some(([key]) => key === "questions.mode"));
    assert.deepEqual(writes.find(([key]) => key === "questions.mode"), ["questions.mode", "keep-building"], "the mode saves on its own");
    await act(async () => void toggle.click());
    await settle(() => writes.some(([key]) => key === "notifications.questions"));
    assert.deepEqual(writes.find(([key]) => key === "notifications.questions"), ["notifications.questions", false], "and so does the switch");

    // A rejected save is explained where the choice is: the row keeps the old
    // mode, and the group says why instead of staying silent (#112 review P2).
    failures.key = "questions.mode";
    const before = writes.length;
    await act(async () => void rows[0].click());
    const explained = group("questions")?.querySelector<HTMLElement>('[data-testid="settings-mode-error"]');
    await settle(() => Boolean(explained?.textContent));
    assert.match(group("questions")?.querySelector<HTMLElement>('[data-testid="settings-mode-error"]')?.textContent ?? "", /Orca refused this change/, "the mode's own group explains the refusal");
    assert.deepEqual(radiosIn(modeGroup).map((row) => row.getAttribute("aria-checked")), ["false", "false", "true"], "the selection stays where the stored mode is");
    assert.equal(writes.length, before, "nothing was written");
    failures.key = "";
  } finally {
    await act(async () => void unmount());
  }
});
