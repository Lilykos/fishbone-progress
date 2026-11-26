// Orca's plugin frames can't draw a PDF (they block the blob: frame upstream's
// viewer uses), so in Orca a PDF opens in an Orca tab, in Orca's own viewer,
// the way an HTML page's row opens it: never in the panel's preview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canPreview, isPage } from "./attachments.ts";

const pdf = { ref: "D1", title: "Spec", path: "docs/spec.pdf" };

test("a PDF deliverable opens in an Orca tab, not the panel's preview", () => {
  assert.equal(canPreview(pdf, { browser: true }), false, "no preview: the panel can't draw it");
  assert.equal(isPage(pdf), true, "its row opens it in a tab, like a page");
  assert.equal(isPage({ ref: "D2", title: "Notes", path: "docs/notes.md" }), false);
});
