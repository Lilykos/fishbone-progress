// Focused checks for #108 and #302: the panel's own document hides scrollbars in its base
// styles, before the app bundle loads, and the adapter's UI kit injects the same rule so
// dialogs and every other scroll box in the panel stay scrollbar-free. #302 makes
// panel/index.html the single panel-side home for the scrollbar and focus rules: the
// tokens file's copies (and its 56px page padding) are gone. The adapter copies remain
// until the #301 adapter split deletes them (adapter/ui.tsx is that sibling's file);
// until then they re-apply identical rules in the same document.
import "./dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import "@getpaseo/plugin/client/ui";

const base = readFileSync(new URL("../panel/index.html", import.meta.url), "utf8");
const baseStyles = base.slice(base.indexOf("<style>"), base.indexOf("</style>"));
const tokens = readFileSync(new URL("../panel/fishbone-tokens.css", import.meta.url), "utf8");

function hidesScrollbars(styles: string) {
  assert.match(styles, /scrollbar-width:\s*none/, "the standard property hides the scrollbar");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*display:\s*none/, "WebKit/Chromium scrollbars are hidden");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*width:\s*0/, "the hidden scrollbar takes no width");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*height:\s*0/, "the hidden scrollbar takes no height");
}

test("the panel document hides scrollbars in its base styles", () => {
  hidesScrollbars(baseStyles);
});

test("the panel document is the single panel-side home for the focus ring, tab offset included (#302)", () => {
  assert.match(baseStyles, /:focus-visible\s*\{[^}]*outline:\s*2px solid Highlight/, "the focus ring");
  assert.match(baseStyles, /\[role="tab"\]:focus-visible\s*\{[^}]*outline-offset:\s*-2px/, "the tab offset the tokens copy lacked");
});

test("the tokens file carries no scrollbar, focus or page-padding rules (#302)", () => {
  assert.doesNotMatch(tokens, /scrollbar-width|::-webkit-scrollbar|:focus-visible/, "no second scrollbar/focus home");
  assert.doesNotMatch(tokens, /padding-bottom:\s*56px/, "the contradicted page padding is gone");
  assert.match(baseStyles, /body\s*\{\s*padding-bottom:\s*0/, "the panel's own 0 is the one page padding");
});

test("the tokens file ships only consumed rules: no dead scale or classes (#302)", () => {
  assert.doesNotMatch(tokens, /^\.(fb-label|fb-num|fb-tone)\b/m, "no unconsumed classes");
  assert.doesNotMatch(tokens, /--fb-(space|radius|raised|floating|backdrop|ease|dur)-/, "no unconsumed scale");
  assert.doesNotMatch(tokens, /--fb-(success|warning|danger|info)-ink/, "the ink recipes live only in client/surfaces.ts");
  assert.match(tokens, /--fb-success:/, "the consumed status colours stay");
  assert.match(tokens, /--fb-danger:\s*var\(--orca-destructive/, "danger still follows Orca's destructive");
});

test("the adapter injects a document-wide scrollbar rule for the panel and its dialogs", () => {
  const injected = document.getElementById("orca-scrollbar-style")?.textContent ?? "";
  assert.match(injected, /(?:^|\})\s*\*\s*\{\s*scrollbar-width:\s*none/, "every scroll box in the document is covered");
  assert.match(injected, /\*::-webkit-scrollbar\s*\{/, "every Chromium scrollbar is covered");
  hidesScrollbars(injected);
});
