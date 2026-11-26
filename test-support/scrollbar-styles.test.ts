// Focused checks for #108: the panel's own document hides scrollbars in its base
// styles, before the app bundle loads, and the adapter's UI kit injects the same
// rule so dialogs and every other scroll box in the panel stay scrollbar-free.
import "./dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import "@getpaseo/plugin/client/ui";

const base = readFileSync(new URL("../panel/index.html", import.meta.url), "utf8");
const baseStyles = base.slice(base.indexOf("<style>"), base.indexOf("</style>"));

function hidesScrollbars(styles: string) {
  assert.match(styles, /scrollbar-width:\s*none/, "the standard property hides the scrollbar");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*display:\s*none/, "WebKit/Chromium scrollbars are hidden");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*width:\s*0/, "the hidden scrollbar takes no width");
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*height:\s*0/, "the hidden scrollbar takes no height");
}

test("the panel document hides scrollbars in its base styles", () => {
  hidesScrollbars(baseStyles);
});

test("the adapter injects a document-wide scrollbar rule for the panel and its dialogs", () => {
  const injected = document.getElementById("orca-scrollbar-style")?.textContent ?? "";
  assert.match(injected, /(?:^|\})\s*\*\s*\{\s*scrollbar-width:\s*none/, "every scroll box in the document is covered");
  assert.match(injected, /\*::-webkit-scrollbar\s*\{/, "every Chromium scrollbar is covered");
  hidesScrollbars(injected);
});
