import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };

const Markdown = () => null;
const deliverable = (id: string, path: string) => ({ id, title: id, path, kind: "file", addedAt: "2026-10-30T00:00:00Z" });

function linkTargets(platform: string, deliverables = [deliverable("D1", "docs/My spec (v2).pdf"), deliverable("D2", "docs/notes.md")]): string[] {
  let messages: unknown;
  const h = clientHarness(directory, {
    react: { ...React, useState: (initial: unknown) => [initial, () => {}], useContext: () => ({ locale: "en", messages }) },
    "react-native": { Platform: { OS: platform }, View: "View", Text: "Text" },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, Markdown, useToast: () => ({}), copyText: async () => {} },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  const { DeliverablesList } = h.load("client/deliverables.tsx");
  const drawn = DeliverablesList({
    colors: {},
    now: Date.parse("2026-10-30T01:00:00Z"),
    workspaceId: "w",
    workspaceDirectory: "/repo",
    deliverables,
  });
  const links: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const element = node as Element;
    if (element.type === Markdown) links.push(element.props.children.replace(/^\[[^\]]*\]\((.*)\)$/, "$1"));
    // A row is its own component now that it carries the owner's review (#53).
    if (typeof element.type === "function" && ("target" in element.props || "link" in element.props || "deliverable" in element.props))
      walk((element.type as (props: unknown) => unknown)(element.props));
    walk(element.props?.children);
  };
  walk(drawn);
  return links;
}

// Orca: a PDF's row links to it, so pressing it opens Orca's own viewer in a tab.
test("a PDF deliverable's row links to its full path, with no separate tab button", () => {
  for (const platform of ["web", "ios", "android"]) {
    assert.deepEqual(linkTargets(platform), ["/repo/docs/My%20spec%20%28v2%29.pdf"], platform);
  }
});

test("an HTML deliverable's row links to its full path, so pressing it opens Paseo's preview in a tab on desktop and phones", () => {
  for (const platform of ["web", "ios", "android"]) {
    assert.deepEqual(linkTargets(platform, [deliverable("D1", "report/My report.html")]), ["/repo/report/My%20report.html"], platform);
  }
});

test("in a browser a page row's press clicks its hidden link once, and the click it sends back to the row is no second press", () => {
  const h = clientHarness(directory, {
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text" },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, Markdown, useToast: () => ({}), copyText: async () => {} },
  });
  const { followPageLink } = h.load("client/attachments.tsx");
  let clicks = 0;
  const echoes: boolean[] = [];
  const link = {
    current: {
      querySelector: (selector: string) =>
        selector === "a"
          ? {
              click() {
                clicks++;
                echoes.push(followPageLink(link));
              },
            }
          : null,
    },
  };
  assert.equal(followPageLink(link), true);
  assert.equal(clicks, 1);
  assert.deepEqual(echoes, [false]);
});

// #53: a deliverable distinguishes Ready to review, Reviewed and Changes
// requested; the state is the owner's, recorded elsewhere and drawn as it is.
const reviewed = (id: string, title: string, review?: Record<string, unknown>) => ({
  id,
  title,
  path: `out/${id}.md`,
  kind: "report",
  addedAt: "2026-10-30T00:00:00Z",
  ...(review ? { review } : {}),
});

type Element2 = { type: unknown; props: Record<string, any> };

// Enough of a theme for the review tag's tint and the row's depth.
const testColors = {
  surface0: "#111111",
  surface1: "#222222",
  surface2: "#333333",
  border: "#444444",
  foreground: "#ffffff",
  foregroundMuted: "#aaaaaa",
  statusSuccess: "#33aa33",
  statusWarning: "#aaaa33",
  statusDanger: "#aa3333",
};

// Renders one of the deliverables views with its props, and returns the text it
// drew plus the deliverable titles it drew.
function draw(component: "DeliverablesList" | "ReviewableOutputs", deliverables: unknown[]): { texts: string[] } {
  let messages: unknown;
  const h = clientHarness(directory, {
    react: { ...React, useState: (initial: unknown) => [initial, () => {}], useContext: () => ({ locale: "en", messages }) },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text", TextInput: "TextInput" },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}), orcaFrame: () => ({ plugin: { request: async () => ({ state: "recorded" }) } }) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, Markdown, useToast: () => ({ show() {}, error() {} }), copyText: async () => {} },
    "@tanstack/react-query": { useQueryClient: () => ({ invalidateQueries: async () => {} }) },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  const view = h.load("client/deliverables.tsx")[component];
  const drawn = view({ colors: testColors, now: Date.parse("2026-10-30T01:00:00Z"), workspaceId: "w", workspaceDirectory: "/repo", deliverables });
  const texts: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const element = node as Element2;
    if (element.type === "Text") {
      const children = element.props?.children;
      for (const child of Array.isArray(children) ? children : [children]) if (typeof child === "string") texts.push(child);
    }
    // Draw the plain components the rows are built from; the animation helpers
    // read react-native internals the stub lacks, and draw no text.
    if (typeof element.type === "function") {
      try {
        walk((element.type as (props: unknown) => unknown)(element.props));
      } catch {
        // nothing drawn by this helper matters to the test
      }
    }
    walk(element.props?.children);
  };
  // The row helpers read react-native internals the stub lacks; their complaint
  // is noise, and what they draw is not what this test checks.
  const complaint = console.error;
  console.error = () => {};
  try {
    walk(drawn);
  } finally {
    console.error = complaint;
  }
  return { texts };
}

test("each deliverable row says whether it is Ready to review, Reviewed, or needs changes, with the comment", () => {
  const { texts } = draw("DeliverablesList", [
    reviewed("D1", "First", undefined),
    reviewed("D2", "Second", { state: "reviewed", at: "2026-10-30T00:30:00Z" }),
    reviewed("D3", "Third", { state: "changes_requested", comment: "Use the Orca mark", at: "2026-10-30T00:40:00Z" }),
  ]);
  assert.ok(texts.includes("Ready to review"), "an unreviewed deliverable says so");
  assert.ok(texts.includes("Reviewed"));
  assert.ok(texts.includes("Changes requested"));
  assert.ok(texts.includes("Use the Orca mark"), "the comment the owner asked for is on the row");
});

test("the top-of-panel list offers only the newest outputs still waiting for a first look", () => {
  const { texts } = draw("ReviewableOutputs", [
    reviewed("D4", "Newest", { state: "reviewed", at: "2026-10-30T00:40:00Z" }),
    reviewed("D3", "Needs work", { state: "changes_requested", comment: "Rename it", at: "2026-10-30T00:30:00Z" }),
    reviewed("D2", "Waiting", undefined),
    reviewed("D1", "Older", undefined),
  ]);
  assert.ok(texts.includes("To review"), "the compact list has a heading");
  const shown = ["Needs work", "Waiting", "Older", "Newest"].filter((title) => texts.includes(title));
  assert.deepEqual(shown, ["Waiting", "Older"], "only Ready to review, newest first");
  assert.ok(!texts.includes("Rename it"), "a changes request is with the agent, so it leaves the strip");
  assert.ok(!texts.includes("Ready to review"), "a calm row: the state tag waits until Review is pressed");
  assert.ok(texts.includes("Review"), "one small Review press per row");
  assert.ok(!texts.includes("Mark reviewed"), "the actions wait behind that press");
});

test("the strip draws nothing when every output is reviewed or already needs changes", () => {
  const allReviewed = draw("ReviewableOutputs", [reviewed("D1", "All done", { state: "reviewed", at: "2026-10-30T00:30:00Z" })]);
  assert.deepEqual(allReviewed.texts, [], "nothing to review draws nothing");
  const withChanges = draw("ReviewableOutputs", [reviewed("D1", "Needs work", { state: "changes_requested", comment: "Rename it", at: "2026-10-30T00:30:00Z" })]);
  assert.deepEqual(withChanges.texts, [], "a deliverable already with the agent is not waiting for a first look");
});

test("a reviewed row in the Deliverables tab keeps its actions behind one Change press", () => {
  const { texts } = draw("DeliverablesList", [
    reviewed("D1", "First", undefined),
    reviewed("D2", "Second", { state: "reviewed", at: "2026-10-30T00:30:00Z" }),
  ]);
  assert.ok(texts.includes("Reviewed"));
  assert.ok(texts.includes("Change"), "a reviewed row offers Change");
  assert.equal(texts.filter((text) => text === "Mark reviewed").length, 1, "only the unreviewed row draws the actions");
});
