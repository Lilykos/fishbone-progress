// #111: the working ink is a concrete black or white, chosen from the panel's own
// background so it always reads. Orca hands the panel a static theme of CSS
// variables and changes the values under it — a switch from the light theme to
// the dark one — without re-rendering anything, so a mark drawn once kept the old
// mode's ink until some unrelated poll repainted the row. This hook recomputes the
// ink whenever the theme can have changed, so a mounted panel follows Orca's
// theme both ways.
import { useEffect, useState } from "react";
import { useRowSurface } from "./row";
import { type PanelSurface, workingIndicatorColor } from "./ticket-colors";

type Colors = Parameters<typeof workingIndicatorColor>[0];

// Everything that can change the panel's theme while it is mounted: Orca sets the
// CSS variables on the root or the body (a style attribute, a class, a data
// attribute), or swaps or edits the stylesheet that holds them; and a theme that
// follows the system can change through `prefers-color-scheme` alone, with no DOM
// mutation at all.
function watchPanelTheme(onChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const observer = typeof MutationObserver === "function" ? new MutationObserver(onChange) : null;
  observer?.observe(document.documentElement, { attributes: true });
  if (document.body) observer?.observe(document.body, { attributes: true });
  if (document.head) observer?.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
  const media = typeof window === "undefined" ? null : window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  media?.addEventListener?.("change", onChange);
  return () => {
    observer?.disconnect();
    media?.removeEventListener?.("change", onChange);
  };
}

// One watch for the whole panel, however many marks are mounted; it runs only
// while at least one mark is.
const listeners = new Set<() => void>();
let unwatch: (() => void) | null = null;

export function subscribeToPanelTheme(listener: () => void): () => void {
  listeners.add(listener);
  unwatch ??= watchPanelTheme(() => {
    for (const mark of [...listeners]) mark();
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    unwatch?.();
    unwatch = null;
  };
}

// The ink for a working mark. It is read on every render — cheap, and the value
// the browser would paint right now — from the surface the mark is actually on:
// inside a pressable row, whatever that row paints behind it in this render (its
// card at rest, its hover and press tints under the pointer), else the `surface`
// the caller names (the panel body by default, a dialog or a settings card when
// they say so). A theme Orca swaps under the mounted panel forces a render, so the
// ink follows it too, without a value cached from an older theme.
export function useWorkingInk(colors: Colors, surface: PanelSurface = "surface0", restsOn: PanelSurface = "surface0"): string {
  const rowSurface = useRowSurface();
  const [, setRevision] = useState(0);
  useEffect(() => {
    // Only a theme change has to re-render a mark: everything else it depends on
    // (its own surface, the row's interaction) comes in as props or context.
    const update = () => setRevision((revision) => revision + 1);
    return subscribeToPanelTheme(update);
  }, [colors]);
  // Inside a row the row's own tint is the surface, and a row's tints rest on the
  // panel; anywhere else the caller names both its surface and what it rests on.
  return rowSurface ? workingIndicatorColor(colors, undefined, rowSurface) : workingIndicatorColor(colors, undefined, surface, restsOn);
}
