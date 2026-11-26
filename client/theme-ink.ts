// #111: the working ink is a concrete black or white, chosen from the panel's own
// background so it always reads. Orca hands the panel a static theme of CSS
// variables and changes the values under it — a switch from the light theme to
// the dark one — without re-rendering anything, so a mark drawn once kept the old
// mode's ink until some unrelated poll repainted the row. This hook recomputes the
// ink whenever the theme can have changed, so a mounted panel follows Orca's
// theme both ways.
import { useEffect, useState } from "react";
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

// The ink for a working mark, kept current with the panel's theme. Reading the
// background is cheap and happens once per mark per render, so the value is
// always the one the browser would paint now. `surface` is the theme surface the
// mark is drawn on — the panel body by default, a row's card when a caller says so
// — because the ink is chosen against what is actually behind it.
export function useWorkingInk(colors: Colors, surface: PanelSurface = "surface0"): string {
  const [ink, setInk] = useState(() => workingIndicatorColor(colors, undefined, surface));
  useEffect(() => {
    // The first run also catches a theme that changed between render and mount;
    // every later run is Orca switching the theme under a mounted panel.
    const update = () => setInk(workingIndicatorColor(colors, undefined, surface));
    update();
    return subscribeToPanelTheme(update);
  }, [colors, surface]);
  return ink;
}
