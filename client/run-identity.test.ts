// #55: the run header states where the run is worked and when it started, so the
// focused workspace is explicit and this telling of the run is distinguishable
// from an archived one beside it.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

type Element = { type: unknown; props: Record<string, any> };

function findAll(node: unknown, match: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!node || typeof node !== "object") return [];
  const element = node as Element;
  const here = match(element) ? [element] : [];
  return [...here, ...findAll(element.props?.children, match)];
}

function text(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (!node || typeof node !== "object") return "";
  return text((node as Element).props?.children);
}

// Draw function components as their elements, so the line's own parts are plain text.
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  const element = node as Element;
  if (typeof element.type === "function") return expand((element.type as (props: unknown) => unknown)(element.props));
  return { ...element, props: { ...element.props, children: expand(element.props?.children) } };
}

const colors = new Proxy({}, { get: () => "#112233" }) as Record<string, string>;

function harness(narrow = false) {
  let messages: any;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useContext: (context: any) => (context?._currentValue === null ? { locale: "en", messages } : narrow),
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
    },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  return h;
}

const startedAt = "2026-11-26T10:00:00.000Z";
// The clock is the reader's own, exactly as formatClientClock draws it elsewhere.
const clock = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(startedAt));

function identity(workspace: { name: string; branch: string | null } | null, start: string | null, narrow = false) {
  const h = harness(narrow);
  const { RunIdentity } = h.load("client/run-identity");
  const tree = expand(RunIdentity({ colors, workspace, startedAt: start, narrow }) as unknown);
  return {
    tree,
    text: text(tree),
    parts: findAll(tree, (element) => element.type === "Text").map((element) => text(element)),
    pressables: findAll(tree, (element) => typeof element.props?.onPress === "function"),
  };
}

test("the run's identity is stated once: workspace, branch and when the run started", () => {
  const drawn = identity({ name: "panel-hierarchy", branch: "Lilykos/panel-hierarchy" }, startedAt);
  assert.equal(drawn.text, `panel-hierarchy · Lilykos/panel-hierarchy · Started ${clock}`);
  assert.equal(drawn.pressables.length, 0, "the identity is a line of text, not a control the keyboard must pass");
});

test("a branch is shown in a monospace token that truncates rather than widening the panel", () => {
  const drawn = identity({ name: "panel-hierarchy", branch: "Lilykos/panel-hierarchy-with-a-very-long-name" }, startedAt);
  const branch = findAll(drawn.tree, (element) => element.props?.style?.fontFamily === "monospace")[0];
  assert.ok(branch, "the branch keeps its monospace face");
  assert.equal(branch.props.numberOfLines, 1, "a long branch truncates on its own line");
  assert.equal(branch.props.style.flexShrink, 1, "it shrinks instead of pushing the line wide");
  assert.equal(branch.props.style.minWidth, 0);
});

test("a workspace with no branch says only what it knows, with no dangling separator", () => {
  const drawn = identity({ name: "scratch", branch: null }, startedAt);
  assert.equal(drawn.text, `scratch · Started ${clock}`);
  assert.doesNotMatch(drawn.text, /·\s*·/);
  const bare = identity({ name: "scratch", branch: null }, null);
  assert.equal(bare.text, "scratch");
  assert.equal(identity(null, startedAt).text, `Started ${clock}`, "a workspace Orca hasn't answered for still marks the run");
});

test("long names wrap beside the start marker instead of running off a narrow panel", () => {
  const long = identity({ name: "a-very-long-worktree-name-for-a-feature", branch: "Lilykos/a-very-long-branch-name" }, startedAt);
  // Both name and branch are one-line tokens; the line itself wraps between them
  // and the start marker, so nothing is clipped and the marker stays readable.
  const line = findAll(long.tree, (element) => element.props?.style?.flexWrap === "wrap")[0];
  assert.ok(line, "the identity line wraps at narrow widths");
  const name = findAll(long.tree, (element) => element.props?.style?.fontWeight === "600")[0];
  assert.equal(name?.props.numberOfLines, 1, "a long workspace name truncates rather than overflowing");
  assert.match(long.text, /Started /, "the start marker is still drawn");
});
