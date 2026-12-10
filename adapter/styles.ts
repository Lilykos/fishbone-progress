// The one adapter copy of the panel document styles (#301): every
// `ensure*Style` injection in the old ui.tsx was this same
// getElementById -> create -> append pattern, so it lives here once as
// ensurePageStyle(id, text). Ids are unchanged (`orca-focus-style`,
// `orca-scrollbar-style`, and `orca-md-style` from markdown.tsx) so tests
// and the panel keep finding the same elements.
//
// Panel-level copies of these rules (panel/index.html, panel/
// fishbone-tokens.css) are the sibling Batch 3 CSS issue's to remove; this
// module is the adapter's single home until then, and the only runtime home
// the adapter injects.
//
// Focus-ring decision (#301), adapter-wide: Pressable-based controls honour
// the global `:focus-visible` rule below. The composite div controls
// (Switch, RadioCards in controls.tsx) instead use the shared
// focusRingStyle() keyed off React focus state, because roving radio focus
// moves programmatically (arrow keys, Home/End) where the browser's
// :focus-visible heuristic may not match. Same 2px geometry; accent ink for
// the composite controls, Highlight for everything else. No other adapter
// control draws its own outline (the dialog container sets `none` so the
// ring belongs on its controls, #59).

// #59: a focus indicator that stays visible on every control, including the
// panel's tabs, and at 200% zoom. Inline styles still win where a view turns the
// ring off on purpose (the full-screen preview).
export const FOCUS_STYLE = `
:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
[role="tab"]:focus-visible { outline-offset: -2px; }
`;

// #108: the panel shows content, not scrollbars. Every scroll box keeps scrolling
// by wheel, trackpad, touch and keyboard; only the bar is hidden, so nothing shifts
// sideways when content starts to overflow. The rule is document-wide on purpose:
// the panel's ScrollViews, FlatLists, horizontal tab strips, Markdown code blocks
// and portaled dialogs are different elements. A frame's own document (the
// sandboxed HTML preview, the deliverable's page) is a separate document and is
// not touched.
export const SCROLLBAR_STYLE = `
* { scrollbar-width: none; }
*::-webkit-scrollbar { display: none; width: 0; height: 0; }
`;

/** Inject `text` as the `<style id>` element, once. The single style-injection helper. */
export function ensurePageStyle(id: string, text: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = text;
  document.head.append(style);
}

if (typeof document !== "undefined") {
  ensurePageStyle("orca-focus-style", FOCUS_STYLE);
  ensurePageStyle("orca-scrollbar-style", SCROLLBAR_STYLE);
}
