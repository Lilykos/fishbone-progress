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
