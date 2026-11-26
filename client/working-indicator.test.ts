// #103: the owner picks how a working ticket's row draws its agent at work.
// These are the marks themselves: each style, their fixed boxes and colours, the
// still frame under reduced motion, and how "Agent's own" follows the brand.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { clientHarness } from "../test-support/client-harness.mjs";
// The real component, so the reduced-motion and glyph renders are the panel's.
import { WorkingIndicator } from "./agent-mark.tsx";
import { DEFAULT_WORKING_INDICATOR, WORKING_INDICATORS } from "../shared/settings.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

function marks() {
  return clientHarness(directory).load("client/agent-mark.tsx");
}

async function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  const draw = () => container.firstElementChild as HTMLElement | null;
  const text = () => container.textContent ?? "";
  return {
    container,
    draw,
    text,
    // The glyph styles put one character inside their fixed box.
    box: () => container.querySelector<HTMLElement>("[data-testid^=\"working-indicator-\"]:not([data-testid$=\"-still\"])") ?? container.querySelector<HTMLElement>("[data-testid^=\"working-indicator-\"]"),
    stop: () => act(async () => root.unmount()),
  };
}

// react-native-web writes colours as the browser normalizes them.
const rgb = (hex: string) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};

test("every working style draws its own mark, and the dots stay the three dots (#103)", async () => {
  const expected: Record<string, string> = {
    spinner: "working-indicator-spinner",
    sparkle: "working-indicator-sparkle",
    braille: "working-indicator-braille",
    pulse: "working-indicator-pulse",
    dots: "thinking-dots",
  };
  for (const style of WORKING_INDICATORS.filter((value) => value !== "agent")) {
    const view = await mount(h(WorkingIndicator, { style, color: "#71717a", reduced: false }));
    assert.ok(view.container.querySelector(`[data-testid="${expected[style]}"]`), `${style} draws its own mark`);
    await view.stop();
  }
  // The issue's list of styles is what Settings offers.
  assert.deepEqual([...WORKING_INDICATORS], ["spinner", "sparkle", "braille", "pulse", "dots", "agent"]);
  assert.equal(DEFAULT_WORKING_INDICATOR, "spinner", "the default is the spinner");
});

test("glyph styles cycle a concrete warm sparkle and the braille frames (no CSS functions, #93)", async () => {
  const { SPARKLE_FRAMES, BRAILLE_FRAMES, SPARKLE_COLOR } = marks();
  assert.deepEqual([...SPARKLE_FRAMES], ["·", "✢", "✳", "✶", "✻", "✽"], "the sparkle frames the issue names");
  assert.deepEqual([...BRAILLE_FRAMES], ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], "the classic terminal spinner");
  assert.match(SPARKLE_COLOR, /^#[0-9a-fA-F]{6}$/, "sparkle uses a concrete hex, never light-dark()");
  assert.doesNotMatch(SPARKLE_COLOR, /var\(|light-dark|color-mix/);

  const sparkle = await mount(h(WorkingIndicator, { style: "sparkle", color: "#71717a", reduced: true }));
  assert.equal(sparkle.text(), SPARKLE_FRAMES[0], "the first sparkle frame");
  const sparkleGlyph = sparkle.box()?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
  assert.equal(sparkleGlyph?.style.color, rgb(SPARKLE_COLOR), "sparkle keeps its own warm accent, not the row colour");
  await sparkle.stop();

  const braille = await mount(h(WorkingIndicator, { style: "braille", color: "#2563eb", reduced: true }));
  assert.equal(braille.text(), BRAILLE_FRAMES[0], "the first braille frame");
  const brailleGlyph = braille.box()?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
  assert.equal(brailleGlyph?.style.color, rgb("#2563eb"), "braille follows the row's accent");
  await braille.stop();
});

test("glyph styles sit in a fixed box at the row's size, so text never shifts", async () => {
  for (const style of ["sparkle", "braille"] as const) {
    for (const size of [14, 20]) {
      const view = await mount(h(WorkingIndicator, { style, color: "#71717a", size, reduced: false }));
      const box = view.box();
      assert.ok(box, `${style} at ${size} draws`);
      assert.equal(box?.style.width, `${size}px`, `${style} keeps a fixed width`);
      assert.equal(box?.style.height, `${size}px`, `${style} keeps the row's height`);
      const glyph = box?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
      assert.equal(glyph?.style.fontSize, `${size}px`, "one glyph at the row's size");
      assert.equal(glyph?.style.lineHeight, `${size}px`, "and the row's line height");
      await view.stop();
    }
  }
});

test("reduced motion shows a still frame for every style (#59)", async () => {
  for (const style of WORKING_INDICATORS) {
    const moving = await mount(h(WorkingIndicator, { style, color: "#71717a", agentKind: "claude", reduced: false }));
    const movingIds = [...moving.container.querySelectorAll<HTMLElement>("[data-testid]")].map((node) => node.dataset.testid ?? "");
    assert.ok(movingIds.some((id) => !id.endsWith("-still")), `${style} animates while motion is allowed`);
    await moving.stop();

    const still = await mount(h(WorkingIndicator, { style, color: "#71717a", agentKind: "claude", reduced: true }));
    const stillIds = [...still.container.querySelectorAll<HTMLElement>("[data-testid]")].map((node) => node.dataset.testid ?? "");
    assert.ok(stillIds.length > 0 && stillIds.every((id) => id.endsWith("-still")), `${style} holds a still frame under reduced motion`);
    await still.stop();
  }
});

test("Agent's own follows the brand: sparkle for Claude, braille for Codex and Pi, spinner otherwise", () => {
  const { agentIndicatorOf, workingIndicatorOf } = marks();
  for (const kind of ["claude", "claude-agent-teams", "openclaude"]) {
    assert.equal(agentIndicatorOf(kind), "sparkle", `${kind} reads as Claude`);
  }
  for (const kind of ["codex", "pi", "omp"]) {
    assert.equal(agentIndicatorOf(kind), "braille", `${kind} reads as Codex or Pi`);
  }
  for (const kind of ["opencode", "opencode2", "gemini", "aider", null, undefined, ""]) {
    assert.equal(agentIndicatorOf(kind), "spinner", `${String(kind)} keeps the plain spinner`);
  }
  // The row resolves the setting the same way.
  assert.equal(workingIndicatorOf("agent", "claude"), "sparkle");
  assert.equal(workingIndicatorOf("agent", "pi"), "braille");
  assert.equal(workingIndicatorOf("agent", "opencode"), "spinner");
  assert.equal(workingIndicatorOf("braille", "claude"), "braille", "an explicit style beats the agent's own");
  // A stored value this build doesn't know is not allowed to break the row.
  assert.equal(workingIndicatorOf("mystery" as never, "claude"), "spinner");
});

test("Agent's own renders the agent's mark for the row's agent kind", async () => {
  const claude = await mount(h(WorkingIndicator, { style: "agent", color: "#71717a", agentKind: "claude", reduced: true }));
  assert.ok(claude.container.querySelector('[data-testid="working-indicator-sparkle-still"]'), "Claude gets the sparkle");
  await claude.stop();
  const pi = await mount(h(WorkingIndicator, { style: "agent", color: "#71717a", agentKind: "pi", reduced: true }));
  assert.ok(pi.container.querySelector('[data-testid="working-indicator-braille-still"]'), "Pi gets braille");
  await pi.stop();
  const unknown = await mount(h(WorkingIndicator, { style: "agent", color: "#71717a", agentKind: null, reduced: true }));
  assert.ok(unknown.container.querySelector('[data-testid="working-indicator-spinner-still"]'), "an unknown brand gets the spinner");
  await unknown.stop();
});
