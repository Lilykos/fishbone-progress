import { createContext, useContext } from "react";

// Paseo opens the Explorer sidebar at 320px and plugins can't ask for more,
// so at or below this width the panel trims what it shows to fit.
export const NARROW_MAX = 400;

const Narrow = createContext(false);

export const NarrowProvider = Narrow.Provider;

export function useNarrow(): boolean {
  return useContext(Narrow);
}

// Fishbone (guide §3, §4): at Orca's narrowest sidebar (220px, up to this width) a row's
// line 2 has no room for the chat link beside the state and the issue: its title has already
// shrunk away, and the bare arrow pushed the issue number off the edge. The row leaves the chat
// out there; the task's dialog still shows it.
export const TIGHT_MAX = 260;

const Tight = createContext(false);

export const TightProvider = Tight.Provider;

export function useTight(): boolean {
  return useContext(Tight);
}
