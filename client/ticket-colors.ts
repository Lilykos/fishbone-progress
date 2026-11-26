import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { isLight } from "./surfaces";
import type { TicketCategory, TicketFilter } from "./ticket-filter";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// One shared mapping from a ticket's state to the color the panel draws it in:
// the filter tab's selected underline and the row's own mark use the same values,
// so green, amber and red can never drift apart between them.
//
// The theme carries three status colors and no fourth. Working gets the blue
// "info" token below, defined once here beside them. Its light and dark values
// are tuned against each theme's background (they clear 4.5:1 in both), and
// `light-dark()` lets the real panel, whose backgrounds arrive as CSS variables,
// pick the matching one from the `color-scheme` Orca sets. A readable hex
// background is measured here instead, as surfaces.ts already does elsewhere.
const INFO = { light: "#1d4ed8", dark: "#60a5fa", themed: "light-dark(#1d4ed8, #60a5fa)" };

export function infoColor(colors: Colors): string {
  const light = isLight(colors);
  return light === null ? INFO.themed : light ? INFO.light : INFO.dark;
}

// The row marks and the filter underlines read states the same way: a finished
// ticket is the green check, waiting the amber clock, blocked the red ban, and
// working the blue info token.
export function ticketStateColor(colors: Colors, category: TicketCategory): string {
  switch (category) {
    case "finished":
      return colors.statusSuccess;
    case "waiting":
      return colors.statusWarning;
    case "blocked":
      return colors.statusDanger;
    case "working":
      return infoColor(colors);
  }
}

// A filter tab: All keeps the theme accent, and the status tabs take their
// state's color (Done is the finished tickets' green).
export function ticketFilterColor(colors: Colors, filter: TicketFilter): string {
  return filter === "all" ? colors.accent : ticketStateColor(colors, filter === "done" ? "finished" : filter);
}
