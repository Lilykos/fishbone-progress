import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
type Element = { type: unknown; props: Record<string, any> };

// Renders StackedDialog by calling it, with hook state kept between calls by order.
function dialogHarness(pluginRequest: (name: string, input: unknown) => Promise<unknown> = async () => ({})) {
  const slots: unknown[] = [];
  let slot = 0;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState(initial: unknown) {
        const index = slot++;
        if (!(index in slots)) slots[index] = initial;
        return [
          slots[index],
          (next: unknown) => {
            slots[index] = typeof next === "function" ? next(slots[index]) : next;
          },
        ];
      },
      useRef(initial: unknown) {
        const index = slot++;
        if (!(index in slots)) slots[index] = { current: initial };
        return slots[index];
      },
      useEffect() {},
      useMemo(make: () => unknown) { return make(); },
    },
    "@getpaseo/plugin/client": { useRpc: () => async () => ({}) },
    "@tanstack/react-query": {
      useQueryClient: () => ({ setQueryData() {}, prefetchQuery: async () => {} }),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
        if (queryKey[1] === "can-open") return { data: { canOpen: false } };
        if (queryKey[1] === "preview") return { isPending: false, isPlaceholderData: false, error: new Error("too large") };
        return { data: queryKey[1] === "preview-long" ? false : undefined };
      },
    },
    "react-native": { Platform: { OS: "web" }, useWindowDimensions: () => ({ width: 1200, height: 800 }), View: "View", Text: "Text", Image: "Image", ActivityIndicator: "ActivityIndicator" },
    "@getpaseo/plugin/client/ui": {
      Modal: Object.assign(() => null, { Content: () => null }),
      Icon: () => null,
      ScrollView: "ScrollView",
      Markdown: () => null,
      useToast: () => ({ show() {}, error() {} }),
      copyText: async () => {},
    },
  });
  const clientCore = h.load("adapter/client-core");
  clientCore.orcaFrame = () => ({ plugin: { request: pluginRequest } });
  const { StackedDialog } = h.load("client/dialog-stack.tsx");
  const { PreviewContent } = h.load("client/preview.tsx");
  const find = (node: unknown, type: unknown): Element | undefined => {
    if (!node || typeof node !== "object") return undefined;
    if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean);
    const element = node as Element;
    return element.type === type ? element : find(element.props?.children, type);
  };
  return (props: Record<string, unknown>) => {
    slot = 0;
    const modal: Element = StackedDialog(props);
    return { modal, preview: find(modal, PreviewContent) };
  };
}

test("Esc leaves a full-screen image for the preview dialog, and a second Esc closes it", () => {
  const render = dialogHarness();
  let closed = 0;
  const shot = { ref: "d1", title: "Home screen", path: "shots/home.png" };
  const props = {
    colors: {},
    now: 0,
    onClose: () => closed++,
    context: { workspaceId: "w", workspaceDirectory: "/w" },
    root: { kind: "preview", attachment: shot, group: [shot], fullScreen: false },
  };

  render(props).preview!.props.onFullScreen(true);
  let { modal, preview } = render(props);
  assert.equal(preview!.props.fullScreen, true);
  assert.equal(modal.props.children.props.scrollable, false, "the dialog's scroll view would hold the image inside the dialog");

  modal.props.onOpenChange(false);
  ({ modal, preview } = render(props));
  assert.equal(closed, 0, "the dialog stays open");
  assert.equal(preview!.props.fullScreen, false);
  assert.equal(preview!.props.leftFullScreen, true, "focus goes back to the Full screen button");
  assert.equal(modal.props.open, true);

  modal.props.onOpenChange(false);
  assert.equal(closed, 1);
});

test("stepping through the gallery keeps full screen for images and drops to the dialog for other files", () => {
  const render = dialogHarness();
  const home = { ref: "d1", title: "Home screen", path: "shots/home.png" };
  const settings = { ref: "d2", title: "Settings", path: "shots/settings.png" };
  const notes = { ref: "d3", title: "Notes", path: "notes.md" };
  const props = {
    colors: {},
    now: 0,
    onClose() {},
    context: { workspaceId: "w", workspaceDirectory: "/w" },
    root: { kind: "preview", attachment: home, group: [home, settings, notes], fullScreen: false },
  };
  render(props).preview!.props.onFullScreen(true);

  render(props).preview!.props.gallery.onSelect(settings);
  assert.equal(render(props).preview!.props.fullScreen, true);
  render(props).preview!.props.gallery.onSelect(notes);
  assert.equal(render(props).preview!.props.fullScreen, false);
});

// #153: the request names the reference too, so the worker can resolve a copy
// this dashboard owns rather than only the workspace path.
test("Open in Orca requests the attachment by reference and path only after the button is clicked", () => {
  const requests: Array<[string, unknown]> = [];
  const render = dialogHarness(async (name, input) => (requests.push([name, input]), { opened: true }));
  const shot = { ref: "d1", title: "Large image", path: "shots/large.png" };
  const props = {
    colors: { surface0: "#000000", surface1: "#000000", surface2: "#000000", border: "#000000" },
    now: 0,
    onClose() {},
    context: { workspaceId: "workspace-1", workspaceDirectory: "/repo" },
    root: { kind: "preview", attachment: shot, group: [shot], fullScreen: false },
  };
  const { preview } = render(props);
  assert.deepEqual(requests, [], "opening the preview does not call the worker");
  const previewTree = (preview!.type as (props: Record<string, unknown>) => unknown)(preview!.props);
  const action = find(previewTree, "Open in Orca");
  assert.ok(action, "the preview exposes the fallback button");
  assert.deepEqual(requests, [], "rendering the action does not call the worker");
  action!.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [["adapter.open-file", { ref: "d1", path: "/repo/shots/large.png" }]]);
});

function find(node: unknown, accessibilityLabel: string): Element | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map((child) => find(child, accessibilityLabel)).find(Boolean);
  const element = node as Element;
  if (element.props?.accessibilityLabel === accessibilityLabel) return element;
  return find(element.props?.children, accessibilityLabel);
}
