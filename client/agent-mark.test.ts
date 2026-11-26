// #74: the ticket rows name the agent working on a ticket, as far as Orca can
// say. These are the pieces that decide what that mark is and what it claims.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { clientHarness } from "../test-support/client-harness.mjs";
// The real component, for the render under a reduced-motion preference.
import { ThinkingDots } from "./agent-mark.tsx";

const directory = fileURLToPath(new URL("..", import.meta.url));

function marks() {
  return clientHarness(directory).load("client/agent-mark.tsx");
}

function words() {
  return clientHarness(directory).load("client/i18n.ts").messagesFor("en");
}

test("Orca's agent kinds map to a shipped mark, and to a name people read", () => {
  const { agentKindOf, agentNameOf } = marks();
  const m = words();
  assert.equal(agentKindOf("claude"), "claude");
  assert.equal(agentKindOf("codex"), "codex");
  assert.equal(agentKindOf("pi"), "pi");
  assert.equal(agentKindOf("opencode"), "opencode");
  // Orca's wrapper modes run the same agent.
  assert.equal(agentKindOf("claude-agent-teams"), "claude");
  assert.equal(agentKindOf("gemini"), "other", "a kind we ship no mark for");
  assert.equal(agentKindOf(null), null, "Orca knows no kind, so there is no mark");
  assert.equal(agentKindOf(""), null);
  assert.deepEqual(
    ["claude", "codex", "pi", "opencode", "gemini", null].map((kind) => agentNameOf(m, kind)),
    ["Claude", "Codex", "Pi", "OpenCode", "Agent", "Agent"],
  );
});

test("each agent state draws one mark, and only a live working agent gets the dots", () => {
  const { ownerIndicator, ownerHasMark } = marks();
  assert.equal(ownerIndicator("working"), "dots");
  assert.equal(ownerIndicator("permission"), "clock");
  assert.equal(ownerIndicator("idle"), "ring");
  assert.equal(ownerIndicator("unavailable"), "bot");
  assert.equal(ownerIndicator("unknown"), "still", "a session Orca can't place keeps the plain dot");
  assert.deepEqual(
    ["working", "permission", "idle", "unavailable", "unknown"].map((presence) => ownerHasMark(presence)),
    [true, true, true, false, false],
    "a gone or unplaced session shows no agent mark",
  );
  assert.equal(ownerHasMark(null), false, "a ticket with no owner shows none either");
});

// The dots read reduced motion from the panel's shared check (#59); a caller that
// already knows the preference can hand it down, which is how this is rendered.
async function mountDots(reduced: boolean) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(h(ThinkingDots, { color: "#71717a", reduced })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return {
    container,
    // The three dots themselves, inside their container.
    dots: container.querySelectorAll("[data-testid^=thinking-dots] > div").length,
    still: container.querySelector("[data-testid=thinking-dots-still]") !== null,
    stop: () => act(async () => root.unmount()),
  };
}

test("the thinking dots hold still when the system asks for less motion", async () => {
  const moving = await mountDots(false);
  assert.equal(moving.dots, 3, "three dots beside the agent's mark");
  assert.equal(moving.still, false, "they pulse while motion is allowed");
  await moving.stop();
  const still = await mountDots(true);
  assert.equal(still.dots, 3, "the same three dots, not a different mark");
  assert.equal(still.still, true, "they read still rather than vanishing");
  await still.stop();
});
