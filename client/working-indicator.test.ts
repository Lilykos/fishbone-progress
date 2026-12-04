// #103: the owner picks how a working ticket's row draws its agent at work.
// These are the marks themselves: each style, their fixed boxes and colours, the
// still frame under reduced motion, and how "Agent's own" follows the brand.
// #111: the colour is the panel's ink — black on a light panel, white on a dark
// one — for every style, the sparkle included, so a theme whose accent sinks into
// its background still shows the mark.
import { clearThemeVariables, themeVariable } from "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { clientHarness } from "../test-support/client-harness.mjs";
// The real component, so the reduced-motion and glyph renders are the panel's.
import { WorkingIndicator } from "./agent-mark.tsx";
import { RowSurfaceContext, rowTintSurface } from "./row.tsx";
import { DEFAULT_WORKING_INDICATOR, WORKING_INDICATORS } from "../shared/settings.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

function marks() {
  return clientHarness(directory).load("client/agent-mark.tsx");
}

// Where the mark's colours are decided, beside the panel's other state colours.
function tokens() {
  return clientHarness(directory).load("client/ticket-colors.ts");
}

// The panel in a light theme, and the same panel in Orca's dark one.
const LIGHT = {
  surface0: "#ffffff",
  surface1: "#f4f4f5",
  surface2: "#e4e4e7",
  border: "#d4d4d8",
  foreground: "#18181b",
  foregroundMuted: "#71717a",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};
const DARK = {
  ...LIGHT,
  surface0: "#101014",
  surface1: "#17171c",
  surface2: "#222228",
  border: "#33333b",
  foreground: "#ededf0",
  foregroundMuted: "#a1a1aa",
};

// The real panel's theme: Orca hands the plugin CSS variables (adapter/client.tsx),
// which no style prop can read as a colour (#93).
const THEMED = {
  surface0: "var(--orca-background)",
  surface1: "var(--orca-card, var(--orca-background))",
  surface2: "var(--orca-muted, var(--orca-card))",
  border: "var(--orca-border)",
  foreground: "var(--orca-foreground)",
  foregroundMuted: "var(--orca-muted-foreground)",
  accent: "var(--orca-primary)",
  accentForeground: "var(--orca-primary-foreground)",
  statusSuccess: "var(--fb-success, #30a46c)",
  statusWarning: "var(--fb-warning, #e2a336)",
  statusDanger: "var(--fb-danger, var(--orca-destructive, #e5484d))",
};

// A page whose theme variables resolve the way a browser resolves Orca's: what
// getComputedStyle answers, which the test realm has no document to ask.
function page(vars: Record<string, string> = {}, painted: Record<string, string> = {}, scheme = "", bodyVars: Record<string, string> = vars) {
  return {
    documentElement: "html",
    body: "body",
    getComputedStyle: (element: string) => ({
      getPropertyValue: (name: string) => (element === "body" ? bodyVars : vars)[name] ?? "",
      backgroundColor: painted[element],
      colorScheme: scheme,
    }),
  };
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

// Every colour a mark paints inside its box: a ring's border, a dot's fill, a
// glyph's ink. The spinner's gap is transparent, which is not paint.
function painted(container: HTMLElement): string[] {
  const colours = new Set<string>();
  const properties = ["color", "backgroundColor", "borderColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor"] as const;
  for (const node of [container, ...container.querySelectorAll<HTMLElement>("*")]) {
    // The badge's own disc (its fill and hairline edge) is the row's surface, not a
    // mark; only what is drawn inside it is the ink.
    const disc = node.dataset?.testid?.startsWith("working-indicator-") ?? false;
    for (const property of properties) {
      if (disc && property !== "color") continue;
      const value = node.style?.[property];
      if (value && value !== "transparent" && value !== "rgba(0, 0, 0, 0)") colours.add(value);
    }
  }
  return [...colours];
}

// WCAG relative luminance and contrast, for a mark's non-text contrast (1.4.11
// asks 3:1; the ink clears body-text contrast as well).
function contrastRatio(a: string, b: string): number {
  const luminance = (color: string) => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const channel = parseInt(color.slice(at, at + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

test("every working style draws its own mark, and the dots stay the three dots (#103)", async () => {
  const expected: Record<string, string> = {
    spinner: "working-indicator-spinner",
    sparkle: "working-indicator-sparkle",
    braille: "working-indicator-braille",
    pulse: "working-indicator-pulse",
    dots: "working-indicator-dots",
    bars: "working-indicator-bars",
    orbit: "working-indicator-orbit",
    pie: "working-indicator-pie",
  };
  for (const style of WORKING_INDICATORS.filter((value) => value !== "agent")) {
    const view = await mount(h(WorkingIndicator, { style, colors: LIGHT, reduced: false }));
    assert.ok(view.container.querySelector(`[data-testid="${expected[style]}"]`), `${style} draws its own mark`);
    await view.stop();
  }
  // The issue's list of styles is what Settings offers.
  assert.deepEqual([...WORKING_INDICATORS], ["spinner", "sparkle", "braille", "pulse", "dots", "bars", "orbit", "pie", "agent"]);
  assert.equal(DEFAULT_WORKING_INDICATOR, "spinner", "the default is the spinner");
});

test("glyph styles cycle the sparkle and braille frames in the panel's ink (no CSS functions, #93)", async () => {
  const { SPARKLE_FRAMES, BRAILLE_FRAMES } = marks();
  assert.deepEqual([...SPARKLE_FRAMES], ["·", "✢", "✳", "✶", "✻", "✽"], "the sparkle frames the issue names");
  assert.deepEqual([...BRAILLE_FRAMES], ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], "the classic terminal spinner");

  const sparkle = await mount(h(WorkingIndicator, { style: "sparkle", colors: DARK, reduced: true }));
  assert.equal(sparkle.text(), SPARKLE_FRAMES[0], "the first sparkle frame");
  const sparkleGlyph = sparkle.box()?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
  assert.equal(sparkleGlyph?.style.color, rgb("#ffffff"), "the sparkle is the panel's ink too, not a warm accent of its own");
  await sparkle.stop();

  const braille = await mount(h(WorkingIndicator, { style: "braille", colors: DARK, reduced: true }));
  assert.equal(braille.text(), BRAILLE_FRAMES[0], "the first braille frame");
  const brailleGlyph = braille.box()?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
  assert.equal(brailleGlyph?.style.color, rgb("#ffffff"), "braille follows the panel's own ink, not the accent");
  await braille.stop();

  const lightBraille = await mount(h(WorkingIndicator, { style: "braille", colors: LIGHT, reduced: true }));
  const lightGlyph = lightBraille.box()?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
  assert.equal(lightGlyph?.style.color, rgb("#000000"), "and black on a light panel");
  await lightBraille.stop();
});

test("glyph styles sit in a fixed box at the row's size, so text never shifts", async () => {
  for (const style of ["sparkle", "braille"] as const) {
    for (const size of [14, 20]) {
      const view = await mount(h(WorkingIndicator, { style, colors: LIGHT, size, reduced: false }));
      const box = view.box();
      assert.ok(box, `${style} at ${size} draws`);
      assert.equal(box?.style.width, `${size}px`, `${style} keeps a fixed width`);
      assert.equal(box?.style.height, `${size}px`, `${style} keeps the row's height`);
      const glyph = box?.firstElementChild?.firstElementChild as HTMLElement | null | undefined;
      // The glyph sits inside the badge's disc, three pixels smaller than the badge.
      assert.equal(glyph?.style.fontSize, `${size - 3}px`, "one glyph inside the badge");
      assert.equal(glyph?.style.lineHeight, `${size - 3}px`, "and its own line height");
      await view.stop();
    }
  }
});

test("reduced motion shows a still frame for every style (#59)", async () => {
  for (const style of WORKING_INDICATORS) {
    const moving = await mount(h(WorkingIndicator, { style, colors: LIGHT, agentKind: "claude", reduced: false }));
    const movingIds = [...moving.container.querySelectorAll<HTMLElement>("[data-testid]")].map((node) => node.dataset.testid ?? "");
    assert.ok(movingIds.some((id) => !id.endsWith("-still")), `${style} animates while motion is allowed`);
    await moving.stop();

    const still = await mount(h(WorkingIndicator, { style, colors: LIGHT, agentKind: "claude", reduced: true }));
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
  const claude = await mount(h(WorkingIndicator, { style: "agent", colors: LIGHT, agentKind: "claude", reduced: true }));
  assert.ok(claude.container.querySelector('[data-testid="working-indicator-sparkle-still"]'), "Claude gets the sparkle");
  await claude.stop();
  const pi = await mount(h(WorkingIndicator, { style: "agent", colors: LIGHT, agentKind: "pi", reduced: true }));
  assert.ok(pi.container.querySelector('[data-testid="working-indicator-braille-still"]'), "Pi gets braille");
  await pi.stop();
  const unknown = await mount(h(WorkingIndicator, { style: "agent", colors: LIGHT, agentKind: null, reduced: true }));
  assert.ok(unknown.container.querySelector('[data-testid="working-indicator-spinner-still"]'), "an unknown brand gets the spinner");
  await unknown.stop();
});

// #111: the owner reported working indicators disappearing against the panel.
// Every working mark, the sparkle and Agent's own included, is drawn in the
// panel's ink: black on a light panel and white on a dark one, whatever the
// theme's accent is, and never a warm colour of the sparkle's own.
test("every working mark is drawn in the panel's ink: black on a light panel, white on a dark one", async () => {
  for (const [name, colors, ink] of [
    ["light", LIGHT, "#000000"],
    ["dark", DARK, "#ffffff"],
  ] as const) {
    for (const style of ["spinner", "sparkle", "braille", "pulse", "dots"] as const) {
      const view = await mount(h(WorkingIndicator, { style, colors, reduced: true }));
      assert.deepEqual(painted(view.container), [rgb(ink)], `${style} on the ${name} panel paints only the panel's ink`);
      await view.stop();
    }
    // Agent's own resolves to a brand mark, and both brands are the same ink.
    for (const agentKind of ["claude", "pi", "opencode"] as const) {
      const agent = await mount(h(WorkingIndicator, { style: "agent", colors, agentKind, reduced: true }));
      assert.deepEqual(painted(agent.container), [rgb(ink)], `Agent's own (${agentKind}) on the ${name} panel paints the ink`);
      await agent.stop();
    }
    const contrast = contrastRatio(ink, colors.surface0);
    assert.ok(contrast >= 4.5, `the ${name} panel's ink has ${contrast.toFixed(2)}:1 against its background`);
  }

  // The reported case: a theme whose accent sinks into its own background. The
  // mark must not be drawn in it.
  const sunk = { ...DARK, accent: "#0b0b0d" };
  const view = await mount(h(WorkingIndicator, { style: "spinner", colors: sunk, reduced: true }));
  assert.deepEqual(painted(view.container), [rgb("#ffffff")], "a black accent on a dark panel never takes the working mark with it");
  await view.stop();
  assert.equal(contrastRatio(sunk.accent, sunk.surface0) < 1.2, true, "the accent really is invisible on that panel");
});

// #111: the sparkle used to keep #103's warm amber, which was only 2.2:1 on a
// light panel and is not what the owner asked for. It keeps its frames and draws
// in the panel's ink like every other style; no style paints a warm colour now.
test("the sparkle keeps its frames and draws in the panel's ink, with no warm accent left", async () => {
  const { SPARKLE_FRAMES } = marks();
  assert.equal(Object.keys(tokens()).includes("SPARKLE_COLOR"), false, "no sparkle colour of its own is left to reach a mark");
  assert.equal(Object.keys(tokens()).includes("SPARKLE_ON_LIGHT"), false);
  for (const [name, colors, ink] of [
    ["light", LIGHT, "#000000"],
    ["dark", DARK, "#ffffff"],
  ] as const) {
    const view = await mount(h(WorkingIndicator, { style: "sparkle", colors, reduced: true }));
    assert.equal(view.text(), SPARKLE_FRAMES[0], `${name}: the first sparkle frame`);
    assert.deepEqual(painted(view.container), [rgb(ink)], `${name}: the sparkle paints the panel's ink and nothing else`);
    await view.stop();
    assert.ok(contrastRatio(ink, colors.surface0) >= 3, `${name}: the sparkle clears a mark's 3:1`);
  }
  // And the amber that used to be drawn is gone from every working style.
  for (const style of WORKING_INDICATORS.filter((value) => value !== "agent")) {
    const view = await mount(h(WorkingIndicator, { style, colors: LIGHT, reduced: true }));
    assert.equal(painted(view.container).includes(rgb("#f59e0b")), false, `${style} paints no warm amber`);
    await view.stop();
  }
});

// The review of T37 found two holes in the concrete ink: a mid-gray panel was
// classified by `isLight`'s 0.4 cutoff and got white at 2.6:1, and a mounted panel
// kept the old ink after Orca swapped its theme variables.
test("a mid-gray panel gets the ink that actually reads on it, not a light-or-dark cutoff", async () => {
  const { workingIndicatorColor } = tokens();
  // #a0a0a0 is the pane: luminance about 0.35, so a 0.4 cutoff called it dark and
  // painted white at 2.6:1, under the 3:1 a graphical mark needs (WCAG 1.4.11).
  const cases: [string, string][] = [
    ["#ffffff", "#000000"],
    ["#f4f4f5", "#000000"],
    ["#d4d4d8", "#000000"],
    ["#a0a0a0", "#000000"],
    ["#808080", "#000000"],
    ["#3f3f46", "#ffffff"],
    ["#101014", "#ffffff"],
    ["#000000", "#ffffff"],
  ];
  for (const [background, ink] of cases) {
    assert.equal(workingIndicatorColor({ ...LIGHT, surface0: background }, null), ink, `${background} takes ${ink}`);
  }
  assert.ok(contrastRatio("#ffffff", "#a0a0a0") < 3, "the white this used to draw is under 3:1");
  // Every gray clears a mark's contrast with the ink it gets, from black to white.
  for (let channel = 0; channel <= 255; channel += 3) {
    const gray = `#${[channel, channel, channel].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
    const ink = workingIndicatorColor({ ...LIGHT, surface0: gray }, null);
    assert.ok(contrastRatio(ink, gray) >= 4.5, `${gray} takes ${ink} at ${contrastRatio(ink, gray).toFixed(2)}:1`);
  }
  const mid = await mount(h(WorkingIndicator, { style: "sparkle", colors: { ...LIGHT, surface0: "#a0a0a0" }, reduced: true }));
  assert.deepEqual(painted(mid.container), [rgb("#000000")], "on #a0a0a0 the mark is black");
  await mid.stop();
});

// Sol's review of the integrated branch: a working ticket's row is painted on
// surface1 (the card), not on surface0 (the page), so a theme whose page is
// mid-gray and whose card is dark drew the ring black on #505050 — 2.60:1.
test("the ink is chosen from the surface the mark is drawn on, not the page behind it", async () => {
  const { workingIndicatorColor } = tokens();
  const grayPage = page({ "--orca-background": "#a0a0a0", "--orca-card": "#505050" });
  assert.equal(workingIndicatorColor(THEMED, grayPage, "surface0"), "#000000", "the page itself takes black");
  assert.equal(workingIndicatorColor(THEMED, grayPage, "surface1"), "#ffffff", "the card the working row is painted takes white");
  assert.ok(contrastRatio(workingIndicatorColor(THEMED, grayPage, "surface0"), "#a0a0a0") >= 4.5, "black reads on the page");
  assert.ok(contrastRatio("#000000", "#505050") < 3, `the black it used to draw on the card was ${contrastRatio("#000000", "#505050").toFixed(2)}:1`);
  assert.ok(contrastRatio(workingIndicatorColor(THEMED, grayPage, "surface1"), "#505050") >= 4.5, "white reads on the card");
  // The card's own variable is followed through the panel's token chain, and its
  // fallback answers when the theme names no card at all.
  assert.equal(workingIndicatorColor(THEMED, page({ "--orca-background": "#a0a0a0" }), "surface1"), "#000000", "with no --orca-card the card falls back to the page");
  assert.equal(workingIndicatorColor(THEMED, page({ "--orca-muted": "#3f3f46" }), "surface2"), "#ffffff", "surface2's own variable is read too");
  assert.equal(workingIndicatorColor({ ...LIGHT, surface1: "#505050" }, null, "surface1"), "#ffffff", "a hex theme's surface1 is read as it is");
  assert.equal(workingIndicatorColor({ ...THEMED, surface1: "#505050" }, null, "surface1"), "#ffffff", "and a literal surface1 beside CSS variables");
  // Orca can move a variable onto the body, where CSS lets it override the root;
  // the browser paints the body's value, so the ink must be chosen from that one.
  const overridden = page({ "--orca-background": "#a0a0a0", "--orca-card": "#505050" }, {}, "", { "--orca-background": "#a0a0a0", "--orca-card": "#ffffff" });
  assert.equal(workingIndicatorColor(THEMED, overridden, "surface1"), "#000000", "the body's own card wins over the root's");
  // A browser's body answers with what it inherits, so a body that declares
  // nothing is the root's card again (the fake's default does the same).
  assert.equal(workingIndicatorColor(THEMED, page({ "--orca-background": "#a0a0a0", "--orca-card": "#505050" }), "surface1"), "#ffffff", "a body that declares nothing inherits the root's card");
  // A nearer declaration can make the name unusable instead of overriding it:
  // `initial` leaves the guaranteed-invalid value (a browser's getComputedStyle
  // answers "") and the root's card is not consulted — the var()'s own fallback
  // is painted, so the ink comes from the page.
  const cleared = page({ "--orca-background": "#a0a0a0", "--orca-card": "#505050" }, {}, "", { "--orca-background": "#a0a0a0" });
  assert.equal(workingIndicatorColor(THEMED, cleared, "surface1"), "#000000", "a cleared card falls to the page, not the root's card");
  // `transparent` is a colour, but it paints nothing, so what is behind it shows.
  const seeThrough = page({ "--orca-background": "#a0a0a0", "--orca-card": "#505050" }, {}, "", { "--orca-background": "#a0a0a0", "--orca-card": "transparent" });
  assert.equal(workingIndicatorColor(THEMED, seeThrough, "surface1"), "#000000", "a transparent card falls to the page too");
  // The same for a tint: surface2's own fallback names the card, but a
  // transparent `--orca-muted` paints nothing, so the row shows the panel — the
  // fallback was a colour that is never on screen, and white ink came with it.
  const seeThroughTint = page(
    { "--orca-background": "#ffffff", "--orca-card": "#505050", "--orca-muted": "#eeeeee" },
    {},
    "",
    { "--orca-background": "#ffffff", "--orca-card": "#505050", "--orca-muted": "transparent" },
  );
  assert.equal(workingIndicatorColor(THEMED, seeThroughTint, "surface2"), "#000000", "a transparent hover tint takes the panel's ink, not the card's");
  // Sol's Settings case: the chosen option card paints surface2 inside a
  // SettingsCard that paints surface1, over the same white page. A transparent
  // step shows the card underneath, so the ink must come from there.
  const settings = page(
    { "--orca-background": "#ffffff", "--orca-card": "#050505", "--orca-muted": "#eeeeee" },
    {},
    "",
    { "--orca-background": "#ffffff", "--orca-card": "#050505", "--orca-muted": "transparent" },
  );
  assert.equal(workingIndicatorColor(THEMED, settings, "surface2"), "#000000", "resting on the page, a transparent surface reads the page");
  assert.equal(workingIndicatorColor(THEMED, settings, "surface2", "surface1"), "#ffffff", "a Settings option card rests on its card instead");
  // Sol's surface0 case: the *unchosen* option card paints surface0 — the page
  // token — on the same SettingsCard. With that token transparent, the card under
  // it is what is painted, while the document behind everything is dark: reading
  // the document put a white mark on a white card.
  const unchosen = page({ "--orca-background": "transparent", "--orca-card": "#ffffff" }, { body: "#050505" }, "", { "--orca-background": "transparent", "--orca-card": "#ffffff" });
  assert.equal(workingIndicatorColor(THEMED, unchosen, "surface0", "surface1"), "#000000", "a transparent page token over a white card takes black");
  assert.equal(workingIndicatorColor(THEMED, unchosen, "surface0"), "#ffffff", "on the document itself the same token takes white");
  // …and when the card it rests on paints nothing too, the document is what is
  // left, so the chain has to end there rather than stop at the first surface.
  const bare = page({ "--orca-background": "transparent", "--orca-card": "transparent" }, { body: "#050505" }, "", { "--orca-background": "transparent", "--orca-card": "transparent" });
  assert.equal(workingIndicatorColor(THEMED, bare, "surface0", "surface1"), "#ffffff", "nothing painted at all leaves the document, and its white ink");
  // And the fallback is resolved the same way, body first: a white page under a
  // cleared card takes black, never the white the root's dark card would.
  const white = page({ "--orca-background": "#ffffff", "--orca-card": "#505050" }, {}, "", { "--orca-background": "#ffffff" });
  assert.equal(workingIndicatorColor(THEMED, white, "surface1"), "#000000", "a white page under a cleared card takes black");
  // A mark mounted on a card is drawn in that card's ink, in every style.
  const card = await mount(h(WorkingIndicator, { style: "sparkle", colors: { ...LIGHT, surface0: "#a0a0a0", surface1: "#505050" }, surface: "surface1", reduced: true }));
  assert.deepEqual(painted(card.container), [rgb("#ffffff")], "on the dark card the mark is white");
  await card.stop();
});

test("a mark inside a pressable row follows the surface the row paints under the pointer", async () => {
  // The rest of the row's tints: a plain row is transparent at rest, a working one
  // (onSurface1) rests on its card, and both step up when the pointer arrives.
  assert.deepEqual(
    [rowTintSurface({ hovered: false, pressed: false }), rowTintSurface({ hovered: true, pressed: false }), rowTintSurface({ hovered: false, pressed: true })],
    [null, "surface1", "surface2"],
    "a transparent row rests on the panel, hovers to surface1 and presses surface2",
  );
  assert.deepEqual(
    [
      rowTintSurface({ hovered: false, pressed: false }, true),
      rowTintSurface({ hovered: true, pressed: false }, true),
      rowTintSurface({ hovered: false, pressed: true }, true),
    ],
    ["surface1", "surface2", "border"],
    "a working row rests on surface1, hovers surface2 and presses the border colour",
  );

  // Sol's theme: card #505050, its hover step #eeeeee, its border #ffffff. Ink
  // fixed at the resting surface was white on #eeeeee (1.16:1) and on #ffffff (1:1).
  const colors = { ...LIGHT, surface1: "#505050", surface2: "#eeeeee", border: "#ffffff" };
  const resting = await mount(h(WorkingIndicator, { style: "sparkle", colors, surface: "surface1", reduced: true }));
  assert.deepEqual(painted(resting.container), [rgb("#ffffff")], "at rest on the dark card the mark is white");
  await resting.stop();
  for (const [surface, expected] of [["surface2", "#000000"], ["border", "#000000"]] as const) {
    const view = await mount(h(RowSurfaceContext.Provider, { value: surface }, h(WorkingIndicator, { style: "sparkle", colors, surface: "surface1", reduced: true })));
    assert.deepEqual(painted(view.container), [rgb(expected)], `on the row's ${surface} tint the mark is ${expected}`);
    await view.stop();
  }
});

test("a mounted mark follows Orca changing the theme's variables, without remounting", async () => {
  try {
    themeVariable("--orca-background", "#101014");
    const view = await mount(h(WorkingIndicator, { style: "spinner", colors: THEMED, reduced: true }));
    assert.deepEqual(painted(view.container), [rgb("#ffffff")], "a dark panel opens white");
    // Orca switches the panel to a light theme under the mounted row.
    await act(async () => {
      themeVariable("--orca-background", "#ffffff");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(painted(view.container), [rgb("#000000")], "the same mounted mark turns black with the panel");
    // A mid-gray theme gets the ink that reads on it.
    await act(async () => {
      themeVariable("--orca-background", "#a0a0a0");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(painted(view.container), [rgb("#000000")], "a mid-gray panel takes black");
    // A theme that paints its background instead of naming a variable counts too.
    await act(async () => {
      themeVariable("--orca-background", null);
      document.documentElement.style.backgroundColor = "#0b0b0d";
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(painted(view.container), [rgb("#ffffff")], "a painted dark theme turns it white again");
    await view.stop();
  } finally {
    clearThemeVariables();
  }
});

// #93: in the real panel the theme is CSS variables, so the mark's colour is
// chosen from the background the browser resolves, never passed as a CSS function.
test("a CSS-variable theme still gets a real ink, from the background the panel resolves", () => {
  const { workingIndicatorColor } = tokens();
  const dark = page({ "--orca-background": "#0b0b0d" });
  const light = page({ "--orca-background": "#ffffff" });
  assert.equal(workingIndicatorColor(THEMED, dark), "#ffffff", "a dark panel gets white");
  assert.equal(workingIndicatorColor(THEMED, light), "#000000", "a light panel gets black");
  assert.equal(workingIndicatorColor(THEMED, page({}, { html: "rgb(12, 12, 14)" })), "#ffffff", "a painted dark background counts when the variable is unset");
  assert.equal(workingIndicatorColor(THEMED, page({}, {}, "dark")), "#ffffff", "and Orca's color-scheme when nothing paints");
  assert.equal(workingIndicatorColor(THEMED, null), THEMED.foreground, "with no document to ask, the theme's own foreground");
  assert.equal(workingIndicatorColor(LIGHT, dark), "#000000", "a hex theme is read on its own, whatever the page paints");
  assert.equal(workingIndicatorColor(DARK, light), "#ffffff");
  assert.equal(workingIndicatorColor(LIGHT, null), "#000000");
});
