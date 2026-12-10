// Focused checks for #108, #301 and #302: the adapter's injected styles
// (adapter/styles.ts) are the one runtime home for the scrollbar and focus
// rules in every context the UI kit renders in — the single panel bundle
// carries them, host frames included. panel/index.html keeps only a static
// scrollbar copy so no scrollbar flashes before the bundle loads (#302
// kept that one rule per the #301 review). The tokens file's copies (and
// its 56px page padding) are gone.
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

test("the focus ring's runtime home is the adapter injection, tab offset included (#301/#302)", () => {
  assert.doesNotMatch(baseStyles, /:focus-visible/, "no second focus home in the panel document; the static copy covers scrollbars only (pre-load flash)");
  const injected = document.getElementById("orca-focus-style")?.textContent ?? "";
  assert.match(injected, /:focus-visible\s*\{[^}]*outline:\s*2px solid Highlight/, "the focus ring");
  assert.match(injected, /\[role="tab"\]:focus-visible\s*\{[^}]*outline-offset:\s*-2px/, "the tab offset");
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
