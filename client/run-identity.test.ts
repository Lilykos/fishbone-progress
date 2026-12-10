// #55: the run header states where the run is worked and when it started, so the
// focused workspace is explicit and this telling of the run is distinguishable
// from an archived one beside it.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import { contextCurrentValue } from "../test-support/react-context.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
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
  const h = clientHarness(directory, {
    react: {
      ...React,
      // The narrow context starts false (#55); the null-default contexts stay null.
      useContext: (context: unknown) => (contextCurrentValue(context) === null ? null : narrow),
    },
    "react-native": {
      Platform: { OS: "web" },
      View: "View",
      Text: "Text",
      Pressable: "Pressable",
    },
  });
  return h;
}

const startedAt = "2026-11-26T10:00:00.000Z";
// The clock is the reader's own, exactly as formatClientClock draws it elsewhere.
const clock = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(startedAt));

function identity(workspace: { name: string; branch: string | null } | null, narrow = false, title: string | null = null) {
  const h = harness(narrow);
  const { RunIdentity } = h.load("client/run-identity");
  const tree = expand(RunIdentity({ colors, workspace, narrow, title }) as unknown);
  return {
    tree,
    text: text(tree),
    parts: findAll(tree, (element) => element.type === "Text").map((element) => text(element)),
    pressables: findAll(tree, (element) => typeof element.props?.onPress === "function"),
  };
}

test("the run's identity is the workspace name alone, faded (owner: the branch is already known inside it)", () => {
  const drawn = identity({ name: "panel-hierarchy", branch: "Lilykos/panel-hierarchy" });
  assert.equal(drawn.text, "panel-hierarchy", "no branch");
  const name = findAll(drawn.tree, (element) => element.type === "Text")[0]!;
  assert.equal(name.props.style.color, colors.foregroundMuted, "in the faded colour");
  assert.notEqual(name.props.style.fontWeight, "600", "and not bold");
  assert.equal(drawn.pressables.length, 0, "the identity is a line of text, not a control the keyboard must pass");
  assert.equal(identity({ name: "scratch", branch: null }).text, "scratch");
  assert.equal(identity({ name: "", branch: "main" }).tree, null, "a branch alone says nothing");
  assert.equal(identity(null).tree, null, "a workspace Orca hasn't answered for draws no identity line");
});

test("Started and every dated line share one label column, so their dates start at the same place (owner request)", () => {
  const h = harness();
  const { RunStarted, DatedLine, DATE_LABEL_WIDTH } = h.load("client/run-identity");
  const started = expand(RunStarted({ colors, startedAt }) as unknown);
  assert.equal(text(started), `Started${clock}`, "the label, then the date, in separate texts");
  const label = (tree: unknown) => findAll(tree, (element) => element.props?.style?.width === DATE_LABEL_WIDTH);
  assert.equal(label(started).length, 1, "Started's label has the shared fixed width");
  const finished = expand(DatedLine({ colors, label: "Finished", children: "Nov 26" }) as unknown);
  assert.equal(label(finished).length, 1, "so does Finished's");
  assert.equal(RunStarted({ colors, startedAt: null }), null, "no start, no line");
});

// The fishbone wordmark's header: the run's title is no longer beside the logo but leads the
// line under the lockup, then " · " and the workspace's name (owner-approved design).
test("with a run, the line under the lockup is the title (the panel's heading), a dot, then the faded workspace name", () => {
  const drawn = identity({ name: "panel-hierarchy", branch: null }, false, "Checkout redesign");
  assert.equal(drawn.text, "Checkout redesign\u00a0· panel-hierarchy", "a no-break space keeps the dot with the title");
  const texts = findAll(drawn.tree, (element) => element.type === "Text");
  const line = texts[0]!;
  const title = texts[1]!;
  const name = texts[3]!;
  assert.equal(title.props.accessibilityRole, "header", "the run's title is still the panel's heading");
  assert.deepEqual(
    { color: title.props.style.color, fontSize: title.props.style.fontSize, lineHeight: title.props.style.lineHeight, fontWeight: title.props.style.fontWeight },
    { color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600" },
    "the title is foreground, 13/18, semibold",
  );
  assert.deepEqual({ color: line.props.style.color, fontSize: line.props.style.fontSize, lineHeight: line.props.style.lineHeight }, { color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }, "the workspace name is muted, 12/18");
  assert.equal(text(name), "panel-hierarchy");
  assert.equal(identity(null, false, "Checkout redesign").text, "Checkout redesign", "no workspace: the title alone, no dangling dot");
});

test("a long title or workspace name wraps within the panel instead of widening it", () => {
  const long = identity({ name: "a-very-long-worktree-name-for-a-feature", branch: "Lilykos/a-very-long-branch-name" }, false, "A long run title that will not fit beside anything");
  const line = findAll(long.tree, (element) => element.type === "Text")[0]!;
  assert.equal(line.props.numberOfLines, undefined, "one flow of text that wraps, not one clipped line");
  assert.equal(line.props.style.maxWidth, "100%", "never wider than the panel");
});
