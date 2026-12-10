// Fishbone (guide §5.1, §6): every state of the panel opens with the plugin's header (the
// logo, the fishbone wordmark and the gear), a read that fails is a danger callout that says
// what to do and offers Try again, loading shows nothing for its first second and then
// blocks in the dashboard's shape, and no workspace at all still shows the header.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { orcaTheme } from "@getpaseo/plugin/client";
import { mountClient } from "./host.tsx";
import contribute from "../index.client.tsx";
import { EMPTY_DASHBOARD } from "../shared/dashboard.ts";
import { LoadingSkeleton } from "../client/brand-header.tsx";
import { waitFor, WAIT_STEP_MS } from "../test-support/wait.ts";

const WORKSPACE = "identity:wt2:local:states";
const DIRECTORY = "/work/shop/states";
const workspace = { id: WORKSPACE, projectId: "shop", projectDisplayName: "shop", projectRootPath: DIRECTORY, directory: DIRECTORY, projectKind: "git", kind: "worktree", name: "states", title: null, status: "active" };
const notConfigured = { configured: false, dashboard: EMPTY_DASHBOARD, panelOpened: true, file: "~/.local/state/fishbone-progress/states/progress.jsonl", savedTo: null, inRepo: true, lastSave: null, root: DIRECTORY, version: "v1", runId: null };

function stubOrca(options: { focused: string | null; progress: () => unknown }) {
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string) => {
        if (name === "progress.get") return options.progress();
        if (name === "adapter.workspace") return workspace;
        if (name === "adapter.workspaces") return [workspace];
        if (name === "progress.launcher.status") return { path: "/Users/you/.local/bin/fishbone-progress", state: "current", onPath: true };
        if (name === "progress.skill.status") return { state: "current", targets: [] };
        if (name === "progress.tools.status") return { state: "unsupported" };
        if (name === "progress.needs-you") return { at: new Date().toISOString(), count: 0, remote: 0, workspaces: [] };
        return null;
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: options.focused } : method === "agents.list" ? { agents: [] } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
}

async function mount(t: test.TestContext) {
  document.body.innerHTML = "";
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
  const when = (done: () => boolean, label: string) => waitFor(async () => (await settle(), done()), Boolean, label, { step: 0 });
  return { element, when };
}

// #302: in the lockup the logo is decorative (the wordmark announces the brand), so it is
// found by its svg's 512 viewBox — the wordmark's is 225.6 wide.
const logo = (root: ParentNode) =>
  [...root.querySelectorAll("svg")].find((svg) => svg.getAttribute("viewBox") === "0 0 512 512")?.parentElement ?? null;
// A heading's name: its text, or the name of the image it holds (the fishbone wordmark is one
// image named fishbone Progress, the panel's heading until a run's title takes over).
const headingName = (node: Element) => node.textContent || [...node.querySelectorAll('[role="img"][aria-label]')].map((image) => image.getAttribute("aria-label")).join(" ");
const heading = (root: ParentNode, name: string) => [...root.querySelectorAll('[role="heading"], h1, h2, h3')].find((node) => headingName(node) === name);

test("a worktree with no run opens with the header: the logo, fishbone Progress, the gear and the workspace", async (t) => {
  stubOrca({ focused: WORKSPACE, progress: () => notConfigured });
  const { element, when } = await mount(t);
  await when(() => /No progress recorded yet/.test(element.textContent ?? ""), "the empty state");
  assert.ok(logo(element), "the logo");
  assert.ok(heading(element, "fishbone Progress"), "the plugin's name as the panel's heading");
  assert.ok(element.querySelector('[aria-label="fishbone Progress menu"]'), "the gear, in the header");
  assert.equal(element.querySelectorAll('[aria-label="fishbone Progress menu"]').length, 1, "one gear, not a second one in the empty state");
  assert.match(element.textContent ?? "", /states/, "the workspace's name under the title");
});

test("a read that fails says what to do and offers Try again, under the header, and Try again asks at once", async (t) => {
  let healthy = false;
  let asked = 0;
  stubOrca({
    focused: WORKSPACE,
    progress: () => {
      asked++;
      if (!healthy) throw new Error("Connection unavailable");
      return notConfigured;
    },
  });
  const { element, when } = await mount(t);
  await when(() => Boolean(element.querySelector('[role="alert"]')), "the error");
  const alert = element.querySelector('[role="alert"]')!;
  assert.match(alert.textContent ?? "", /^Couldn't read progress: Connection unavailable\. Check that Orca is still running this plugin\./, "what happened, then what to do");
  assert.ok(logo(element) && heading(element, "fishbone Progress"), "the header stays above the error");
  const retry = [...element.querySelectorAll<HTMLElement>('[role="button"]')].find((node) => node.textContent === "Try again");
  assert.ok(retry, "Try again");
  healthy = true;
  const before = asked;
  await act(async () => void retry!.click());
  await when(() => asked > before, "Try again to ask for the dashboard");
  await when(() => /No progress recorded yet/.test(element.textContent ?? ""), "the panel to recover");
  assert.equal(element.querySelector('[role="alert"]'), null, "the error is gone once a read succeeds");
});

test("with no workspace focused, the panel still shows the header and says what to do", async (t) => {
  stubOrca({ focused: null, progress: () => notConfigured });
  const { element, when } = await mount(t);
  await when(() => /Open a workspace to see its progress\./.test(element.textContent ?? ""), "the no-workspace state");
  assert.ok(logo(element), "the logo");
  assert.ok(heading(element, "fishbone Progress"), "the plugin's name");
  assert.match(element.textContent ?? "", /No workspace open/);
});

test("loading shows nothing for its first second, then blocks in the dashboard's shape, named for a screen reader", async () => {
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(h(LoadingSkeleton, { colors: orcaTheme.colors, delayMs: 60 })));
  const bar = container.querySelector('[role="progressbar"]') as HTMLElement;
  assert.equal(bar?.getAttribute("aria-label"), "Loading progress");
  assert.equal(getComputedStyle(bar).opacity, "0", "hidden at first: a fast load never flashes");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
  assert.equal(getComputedStyle(container.querySelector('[role="progressbar"]') as HTMLElement).opacity, "1", "then shown");
  await act(async () => root.unmount());
});
