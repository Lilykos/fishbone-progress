import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { isLight, luminance } from "./surfaces";
import type { TicketCategory, TicketFilter } from "./ticket-filter";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// One shared mapping from a ticket's state to the color the panel draws it in:
// the filter tab's selected underline and the row's own mark use the same values,
// so green, amber and red can never drift apart between them.
//
// The theme carries three status colors and no fourth. Working gets the blue
// "info" token below, defined once here beside them: a light blue on a dark panel
// and a deeper one on a light panel, both tuned against that background (the dark
// one clears 4.5:1). They are plain hex, picked at runtime from the panel's own
// background, because a style prop may reject a CSS function (#93): the theme
// hands the real panel `var(--orca-background)`, so `light-dark()` used to reach
// the border and be dropped, drawing the underline black.
const INFO = { light: "#3b82f6", dark: "#60a5fa" };

// What the panel can ask about the page it draws in: the bits of the DOM the
// background lives in. A structural type, so a test can stand in for the document
// it doesn't have.
export interface PanelPage {
  readonly documentElement: unknown;
  readonly body?: unknown;
  getComputedStyle(element: unknown): {
    getPropertyValue(name: string): string;
    readonly backgroundColor?: string;
    readonly colorScheme?: string;
  };
}

// The live page, if there is one: a server render and the test realm have none.
function livePanel(): PanelPage | null {
  if (typeof document === "undefined" || !document.documentElement) return null;
  const view = document.defaultView;
  if (!view?.getComputedStyle) return null;
  return {
    documentElement: document.documentElement,
    body: document.body,
    getComputedStyle: (element) => view.getComputedStyle(element as Element) as unknown as ReturnType<PanelPage["getComputedStyle"]>,
  };
}

// A color a style prop can actually draw: not empty, unreadable, or fully transparent.
function readable(colors: Colors, candidate: string | undefined): string | null {
  const value = candidate?.trim();
  if (!value || /^(transparent|rgba?\([^)]*[,/]\s*0(?:\.0+)?\s*\))$/i.test(value)) return null;
  return isLight({ ...colors, surface0: value }) === null ? null : value;
}

// The theme tokens a background can be painted with, as the theme names them: the
// panel's three surfaces plus the border colour a pressed row tints. A mark picks
// its ink from the one it is painted on, not from the page (#111 review).
export type PanelSurface = "surface0" | "surface1" | "surface2" | "border";

// The style a theme element answers with, as the token resolver needs it.
type PageStyle = ReturnType<PanelPage["getComputedStyle"]>;

// Every colour a theme token can stand for, in the order the browser would try
// them: a literal colour is itself, and `var(--x, var(--y, #fff))` is the first
// variable that answers, then its fallback. Orca sets its theme on the root or on
// the body, and the variable inherits either way.
function* tokenValues(value: string, root: PageStyle, body: PageStyle | null, depth = 0): Generator<string> {
  if (!value || depth > 4) return;
  const match = /var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)/.exec(value);
  if (!match) {
    yield value;
    return;
  }
  const [, name, fallback] = match;
  // Only the nearest element is asked, because its computed value already carries
  // what it inherits: a body that declares nothing answers with the root's value,
  // and a body Orca sets the variable on overrides the root. What a nearer
  // declaration can also do is make the name unusable — `initial` leaves the
  // guaranteed-invalid value (a browser answers "") and `transparent` paints
  // nothing — and CSS then uses the var()'s own fallback, never the outer
  // declaration. Asking the root again in those cases is what put white ink on a
  // white surface (#111 review).
  const nearest = (body ?? root).getPropertyValue(name) ?? "";
  if (nearest.trim()) yield nearest.trim();
  if (fallback) yield* tokenValues(fallback.trim(), root, body, depth + 1);
}

// The colour a theme surface is painted as in the live page: the token's own value
// when it is a colour, else what Orca's CSS variables resolve it to (the body
// before the root), else the background the page paints. Orca's `color-scheme`
// answers when nothing paints. Null when there is nothing readable, so the caller
// picks its fallback.
export function surfaceBackground(colors: Colors, page: PanelPage | null = livePanel(), surface: PanelSurface = "surface0"): string | null {
  const own = readable(colors, colors[surface]);
  if (own) return own;
  if (!page?.documentElement) return null;
  const root = page.getComputedStyle(page.documentElement);
  const body = page.body ? page.getComputedStyle(page.body) : null;
  for (const candidate of tokenValues(colors[surface] ?? "", root, body)) {
    const value = readable(colors, candidate);
    if (value) return value;
  }
  for (const candidate of [root.backgroundColor, body?.backgroundColor]) {
    const value = readable(colors, candidate);
    if (value) return value;
  }
  // A painted page says which side it is on; `light dark` leaves the choice to the
  // browser, so it is no answer here.
  const scheme = root.colorScheme?.trim();
  if (scheme === "dark") return "#000000";
  if (scheme === "light") return "#ffffff";
  return null;
}

// The panel's own background (surface0), where most of the panel is drawn.
export function panelBackground(colors: Colors, page: PanelPage | null = livePanel()): string | null {
  return surfaceBackground(colors, page, "surface0");
}

export function infoColor(colors: Colors, page: PanelPage | null = livePanel()): string {
  const background = panelBackground(colors, page);
  const light = background === null ? null : isLight({ ...colors, surface0: background });
  return light === false ? INFO.dark : INFO.light;
}

// WCAG contrast between two readable colors, or null when either is unreadable.
function contrast(a: string, b: string): number | null {
  const [one, two] = [luminance(a), luminance(b)];
  if (one === null || two === null) return null;
  const [high, low] = one > two ? [one, two] : [two, one];
  return (high + 0.05) / (low + 0.05);
}

// The mark beside an agent at work — the ring, the dot, the braille glyph, the
// sparkle and the thinking dots — is ink, not a fill: the panel's own black on a
// light panel and white on a dark one. The accent is a fill token (buttons paint
// it behind `accentForeground` text), and a theme can make it as dark as its
// background, which loses a thin ring entirely. The owner asked for white in a
// dark theme and black in a light one for every working style, and the choice is
// made by contrast rather than by a light-or-dark cutoff: a mid-gray panel
// (#a0a0a0, luminance about 0.35) is neither side, and white on it is only 2.6:1,
// under the 3:1 a graphical mark needs (WCAG 1.4.11). Whichever of black and
// white reads better is never worse than 4.5:1. The theme's own foreground is the
// same answer, and stands in when the panel's background cannot be read at all.
export const WORKING_INK = { light: "#000000", dark: "#ffffff" } as const;

// The ink for a background: the one of the panel's black and white that reads on
// it, never the one that happens to match a guessed mode.
function inkOn(background: string): string | null {
  const black = contrast(WORKING_INK.light, background);
  const white = contrast(WORKING_INK.dark, background);
  if (black === null || white === null) return null;
  return black > white ? WORKING_INK.light : WORKING_INK.dark;
}

// The ink for a surface (`surface`, defaulting to the panel's own background): the
// colour is chosen against what the mark is painted on, so a row that rests on
// surface1 reads there and one on the panel body reads there. Reading the wrong
// surface is what drew a black ring at 2.60:1 on a dark card under a mid-gray page
// (#111 review): the page answered black, the card needed white.
export function workingIndicatorColor(colors: Colors, page: PanelPage | null = livePanel(), surface: PanelSurface = "surface0"): string {
  const background = surfaceBackground(colors, page, surface);
  const ink = background === null ? null : inkOn(background);
  return ink ?? colors.foreground;
}

// The row marks and the filter underlines read states the same way: a finished
// ticket is the green check, waiting the amber clock, blocked the red ban, and
// working the blue info token.
export function ticketStateColor(colors: Colors, category: TicketCategory, page: PanelPage | null = livePanel()): string {
  switch (category) {
    case "finished":
      return colors.statusSuccess;
    case "waiting":
      return colors.statusWarning;
    case "blocked":
      return colors.statusDanger;
    case "working":
      return infoColor(colors, page);
  }
}

// A filter tab: All keeps the theme accent, and the status tabs take their
// state's color (Done is the finished tickets' green).
export function ticketFilterColor(colors: Colors, filter: TicketFilter, page: PanelPage | null = livePanel()): string {
  return filter === "all" ? colors.accent : ticketStateColor(colors, filter === "done" ? "finished" : filter, page);
}
