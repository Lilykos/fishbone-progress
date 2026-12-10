import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
type Element = { type: unknown; props: Record<string, any> };

const Markdown = () => null;
const deliverable = (id: string, path: string) => ({ id, title: id, path, kind: "file", addedAt: "2026-10-30T00:00:00Z" });

function linkTargets(platform: string, deliverables = [deliverable("D1", "docs/My spec (v2).pdf"), deliverable("D2", "docs/notes.md")]): string[] {
  const h = clientHarness(directory, {
    react: { ...React, useState: (initial: unknown) => [initial, () => {}] },
    "react-native": { Platform: { OS: platform }, View: "View", Text: "Text" },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, Markdown, useToast: () => ({}), copyText: async () => {} },
  });
  // A task's dialog lists its deliverables with the same attachment rows as any other attachment.
  const { AttachmentList, deliverableAttachment } = h.load("client/attachments.tsx");
  const drawn = AttachmentList({
    colors: {},
    attachments: deliverables.map(deliverableAttachment),
    root: "/repo",
    onOpen() {},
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
// #153: the row asks the worker by reference on the web, so the worker can resolve
// a copy in this dashboard's attachments. A phone keeps the link its viewer opens.
test("a PDF deliverable's row has no hidden link on the web, and one on a phone", () => {
  assert.deepEqual(linkTargets("web"), [], "the browser asks the worker by reference");
  for (const platform of ["ios", "android"]) {
    assert.deepEqual(linkTargets(platform), ["/repo/docs/My%20spec%20%28v2%29.pdf"], platform);
  }
});

// #153, the headline: pressing a PDF's row on the web asks the worker by
// reference (so a copy in this dashboard's attachments opens), exactly once, and
// the request carries the run and add time the panel knows.
test("pressing a PDF's row on the web opens it by reference, once", async () => {
  const requests: Array<[string, unknown]> = [];
  const h = clientHarness(directory, {
    react: { ...React, useState: (initial: unknown) => [initial, () => {}] },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text" },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({ opened: true }) },
    "@getpaseo/plugin/client/ui": { Icon: () => null, Markdown, useToast: () => ({ show() {}, error() {} }), copyText: async () => {} },
  });
  // The opener reads the frame from the client-core module, as the panel does.
  const clientCore = h.load("adapter/client-core");
  clientCore.orcaFrame = () => ({ plugin: { request: async (name: string, input: unknown) => (requests.push([name, input]), { opened: true }) } });
  const { useAttachmentOpener } = h.load("client/attachments.tsx");
  const opener = useAttachmentOpener({ workspaceId: "w", workspaceDirectory: "/repo", runId: 3 });
  await opener.open({ ref: "D1", title: "Report", path: "docs/report.pdf", addedAt: "2026-10-30T00:00:00Z" } as never);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    ["adapter.open-file", { ref: "D1", runId: 3, addedAt: "2026-10-30T00:00:00Z", path: "/repo/docs/report.pdf" }],
  ], "one request, naming the reference the worker resolves");
  assert.equal(requests.length, 1, "a press is one action, not two");
});

test("an HTML deliverable's row opens the panel's page preview on desktop, and keeps its link on a phone", () => {
  // A browser reads the page by its reference (so a repaired copy opens), which
  // the row's own press asks for; a phone still needs the row's Markdown link.
  assert.deepEqual(linkTargets("web", [deliverable("D1", "report/My report.html")]), [], "no hidden link on the web: the row opens the preview itself");
  for (const platform of ["ios", "android"]) {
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
