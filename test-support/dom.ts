// A browser-like global for UI tests: every jsdom window global Node lacks.
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const window = dom.window as unknown as Record<string, unknown>;
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalThis && key !== "navigator") continue;
  try {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  } catch {
    // A few window properties can't be copied; tests don't read them.
  }
}
// Browsers have matchMedia; react-native-web's AccessibilityInfo reads it.
(dom.window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});
(globalThis as Record<string, unknown>).matchMedia = (dom.window as unknown as { matchMedia: unknown }).matchMedia;
Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true, writable: true });
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
export { dom };

// Set a theme variable the way a browser would answer it. jsdom gives an element
// no inherited custom properties, so a value set on the root alone is invisible to
// getComputedStyle(body) — which is where the panel's ink asks, because that answer
// already carries what a body inherits. Tests that mount against the real document
// therefore put the value on both elements; the browser itself is covered by
// test-support/browser-ticket-row.test.ts, where the root's stylesheet is enough.
export function themeVariable(name: string, value: string | null, doc: Document = document) {
  for (const element of [doc.documentElement, doc.body]) {
    if (value === null) element.style.removeProperty(name);
    else element.style.setProperty(name, value);
  }
}

// Put the document's inline styles back, whatever a test wrote.
export function clearThemeVariables(doc: Document = document) {
  doc.documentElement.removeAttribute("style");
  doc.body.removeAttribute("style");
}
