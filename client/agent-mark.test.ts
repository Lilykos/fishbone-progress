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
import { AgentMark, ThinkingDots } from "./agent-mark.tsx";

const directory = fileURLToPath(new URL("..", import.meta.url));

function marks() {
  return clientHarness(directory).load("client/agent-mark.tsx");
}

function icons() {
  return clientHarness(directory).load("client/agent-icons.ts");
}

function words() {
  return clientHarness(directory).load("client/i18n.ts").messagesFor("en");
}

test("every agent kind we ship a mark for resolves to one, and an unknown kind to none", () => {
  const { agentIconOf, AGENT_ICONS } = icons();
  // The kinds the owner asked for by name.
  for (const kind of ["claude", "codex", "pi", "antigravity", "grok", "deepseek", "muse", "opencode"]) {
    const icon = agentIconOf(kind);
    assert.ok(icon, `${kind} has a mark`);
    assert.ok(icon.paths.length > 0 && icon.paths.every((path: { d: string }) => path.d.length > 3), `${kind} has path data`);
    assert.match(icon.title, /[A-Za-z]/, `${kind} names its brand`);
  }
  // The wrapper modes and forks Orca launches run the same agent.
  assert.equal(agentIconOf("claude-agent-teams").title, "Claude");
  assert.equal(agentIconOf("openclaude").title, "Claude");
  assert.equal(agentIconOf("omp").title, "Pi");
  assert.equal(agentIconOf("opencode2").title, "OpenCode");
  // Orca's other kinds map onto their own brands, or onto nothing.
  assert.equal(agentIconOf("qwen-code").title, "Qwen");
  assert.equal(agentIconOf("mistral-vibe").title, "Mistral");
  assert.equal(agentIconOf("copilot").title, "GitHub Copilot");
  assert.equal(agentIconOf("command-code").title, "Command Code");
  for (const kind of ["aider", "crush", "continue", "droid", "rovo", "zcode"]) {
    assert.equal(agentIconOf(kind), null, `${kind} keeps the fallback`);
  }
  assert.equal(agentIconOf(null), null);
  assert.equal(agentIconOf(""), null);
  // A brand with its own colours draws them; a black/white brand follows the
  // row, so it stays visible on both themes (owner update to M8).
  const brandColour = (kind: string) => JSON.parse(JSON.stringify(agentIconOf(kind).paths.map((path: { fill?: string }) => path.fill ?? "currentColor")));
  assert.deepEqual(brandColour("claude"), ["#D97757"], "Claude draws its own colour");
  assert.deepEqual(brandColour("deepseek"), ["#4D6BFE"]);
  for (const kind of ["codex", "pi", "grok", "opencode", "cursor"]) {
    assert.ok(brandColour(kind).length > 0 && brandColour(kind).every((fill: string) => fill === "currentColor"), `${kind} follows the row's colour`);
  }
  // A gradient brand carries its gradients and points its paths at them.
  const gemini = agentIconOf("gemini");
  assert.equal(gemini.gradients.length, 3);
  assert.ok(gemini.paths.some((path: { fill?: string }) => /^url\(#orca-agent-gemini-/.test(path.fill ?? "")));
  assert.ok(gemini.gradients.every((gradient: { id: string }) => /^orca-agent-gemini-/.test(gradient.id)), "ids are ours, not Lobe's build ids");
  // Every vendored mark is a complete 24×24 path set with a name.
  for (const [name, icon] of Object.entries(AGENT_ICONS) as [string, any][]) {
    assert.ok(icon.paths.length, `${name} draws something`);
    assert.ok(icon.title.length, `${name} is named`);
  }
});

test("Orca's agent kinds map to a mark, and to a name people read", () => {
  const { agentMarkOf, agentNameOf, AGENT_INITIALS } = marks();
  const m = words();
  assert.equal(agentMarkOf("claude").kind, "icon");
  assert.equal(agentMarkOf("codex").kind, "icon");
  assert.equal(agentMarkOf("muse").kind, "icon");
  assert.equal(agentMarkOf("aider"), null, "a kind with no icon draws nothing of its own");
  assert.equal(agentMarkOf(null), null);
  // The initials are only the fallback for a brand whose icon we don't ship.
  // The harness loads the panel in its own realm, so compare the plain object.
  assert.deepEqual(JSON.parse(JSON.stringify(AGENT_INITIALS)), { claude: "C", codex: "X", pi: "π", opencode: "O" });
  assert.deepEqual(
    ["claude", "codex", "pi", "opencode", "muse", "qwen-code", "aider", null].map((kind) => agentNameOf(m, kind)),
    ["Claude", "Codex", "Pi", "OpenCode", "Muse", "Qwen", "Agent", "Agent"],
    "the four agents we translate keep their names; other brands use their own",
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

// M1: an owner Orca cannot place is no evidence about the run, as #48 already
// treats an unanswered first poll.
test("an unplaceable or unanswered owner holds the run neutral; only answered owners decide", () => {
  const { ownerRunState } = marks();
  assert.equal(ownerRunState("working"), "running");
  assert.equal(ownerRunState("permission"), "running", "a permission wait is still an active agent");
  assert.equal(ownerRunState("idle"), "stopped");
  assert.equal(ownerRunState("unavailable"), "stopped", "a session Orca lost is a stopped owner, not silence");
  assert.equal(ownerRunState("unknown"), "waiting", "Orca not knowing it says nothing either way");
});

// M5: the ticket dialog's timeline follows the ticket's own owner, not the run.
test("the dialog's timeline follows its ticket's owner, and the run only without one", () => {
  const { ownerLiveness } = marks();
  assert.equal(ownerLiveness("working", "running"), "running");
  assert.equal(ownerLiveness("permission", "running"), "running");
  assert.equal(ownerLiveness("idle", "running"), "paused", "an idle owner's step does not look active");
  assert.equal(ownerLiveness("unavailable", "running"), "paused");
  assert.equal(ownerLiveness("unknown", "running"), "paused", "no evidence is not activity");
  assert.equal(ownerLiveness(null, "stalled"), "stalled", "a ticket with no owner still follows the run");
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

// M8: the marks are the agents' own, monochrome, named on hover and to a reader.
test("each kind draws its brand mark, named on hover and to a screen reader; unknown kinds keep the bot", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const draw = async (kind: string | null) => {
    await act(async () => void root.render(h(AgentMark, { kind, color: "#71717a" })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  };
  await draw("claude");
  const titled = container.querySelector("[title]") as HTMLElement;
  assert.ok(titled, "the mark has a hover title");
  assert.equal(titled.getAttribute("title"), "Claude");
  assert.equal(titled.getAttribute("aria-label"), "Claude", "and the same name for a screen reader");
  const svg = container.querySelector("svg");
  assert.ok(svg, "the mark is drawn, not a letter");
  assert.equal(svg.getAttribute("aria-hidden"), "true", "the name is on the wrapper, not doubled");
  assert.equal(svg.getAttribute("fill"), "currentColor", "it takes the row's colour");
  assert.equal(container.textContent, "", "no initials left for a kind we ship an icon for");
  // A brand with no icon keeps the generic bot, named, with no borrowed brand.
  await draw("aider");
  assert.equal(container.querySelector("[title]"), null, "the bot claims no brand");
  assert.ok(container.querySelector("svg"), "the bot is still a glyph");
  assert.equal(container.textContent, "");
  await act(async () => root.unmount());
});
