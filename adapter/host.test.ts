import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { mountClient } from "./host.tsx";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { waitFor } from "../test-support/wait.ts";

type Listener = (payload: unknown) => void;

// An Orca panel's global `orca`: the focused workspace, and the worker's answers.
function stubOrca(context: { workspaceId: string } | null, answers: Record<string, (input: unknown) => unknown> = {}) {
  const listeners = new Map<string, Listener[]>();
  const requests: [string, unknown][] = [];
  // An Orca panel bridge: the focused workspace comes from the realistic fake,
  // which scopes agents.list and refuses nothing while handling a panel request.
  const fake = fakeOrcaHost({
    workspaces: context ? [{ id: context.workspaceId, kind: "worktree", name: "main", path: `/repo/${context.workspaceId}` }] : [],
    focused: context?.workspaceId ?? null,
    allowWorkerCalls: true,
  });
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => (requests.push([name, input]), answers[name]?.(input)) },
    host: fake.host,
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: (event: string, handler: Listener) => (listeners.set(event, [...(listeners.get(event) ?? []), handler]), { dispose() {} }),
  };
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((handler) => handler(payload));
  return { emit, requests };
}

async function mount(contribute: (client: PluginClientContext) => () => void) {
  const root = document.createElement("div");
  document.body.append(root);
  let unmount!: () => void;
  await act(async () => {
    unmount = mountClient(contribute, root);
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return { root, unmount: () => act(async () => unmount()) };
}

const panelSays = (text: string) => (client: PluginClientContext) =>
  client.addWorkspacePanel({ id: "progress", title: "Progress", icon: "ListChecks", Component: (props) => h("p", null, `${text} ${props.workspaceId}`) });

test("the panel draws for the workspace focused in Orca, and follows a switch", async () => {
  const { emit } = stubOrca({ workspaceId: "w-1" });
  const view = await mount(panelSays("progress of"));
  assert.match(view.root.textContent ?? "", /progress of w-1/);
  await act(async () => emit("workspace.changed", { context: { workspaceId: "w-2" } }));
  assert.match(view.root.textContent ?? "", /progress of w-2/);
  assert.doesNotMatch(view.root.textContent ?? "", /w-1/);
  await view.unmount();
});

test("with no workspace focused, the panel says to open one", async () => {
  stubOrca(null);
  const view = await mount(panelSays("progress of"));
  assert.match(view.root.textContent ?? "", /Open a workspace/);
  await view.unmount();
});

// #49: a click in the Needs you view opens the workspace through the worker,
// and nothing opens a workspace before the person clicks.
test("a click in the panel opens another workspace through the worker", async () => {
  const { requests } = stubOrca({ workspaceId: "w-1" });
  const view = await mount((client) =>
    client.addWorkspacePanel({
      id: "progress",
      title: "Progress",
      icon: "ListChecks",
      Component: (props: { navigation?: { openWorkspace(workspace: { workspaceId: string }): void } }) =>
        h("button", { onClick: () => props.navigation?.openWorkspace({ workspaceId: "w-2" }) }, "Open w-2"),
    } as never),
  );
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace"), [], "nothing opens on its own");
  const button = view.root.querySelector("button") as HTMLElement;
  await act(async () => void button.click());
  assert.deepEqual(requests.filter(([name]) => name === "adapter.open-workspace"), [["adapter.open-workspace", { workspaceId: "w-2" }]]);
  await view.unmount();
});

test("openSettings shows the settings screen over the panel", async () => {
  stubOrca({ workspaceId: "w-1" });
  let open!: () => void;
  const view = await mount((client) => {
    open = () => client.openSettings("settings");
    const stopPanel = panelSays("progress of")(client);
    const stopSettings = client.addSettingsScreen({ id: "settings", title: "Settings", Component: () => h("p", null, "Question mode") });
    return () => (stopPanel(), stopSettings());
  });
  assert.doesNotMatch(document.body.textContent ?? "", /Question mode/);
  await act(async () => open());
  assert.match(document.body.textContent ?? "", /Question mode/);
  await view.unmount();
});

test("a composer pill for the focused workspace shows in the strip, and its popover opens on press", async () => {
  stubOrca({ workspaceId: "w-1" });
  const view = await mount((client) => {
    const stopPanel = panelSays("progress of")(client);
    const content = () => h("p", null, "Q1 waits for you");
    client.addComposerPill({ id: "progress-attention", workspaceId: "w-1", agentId: "a", button: { title: "Needs you", label: "1 question", behavior: { kind: "popover", Content: content } } as never });
    client.addComposerPill({ id: "progress-attention", workspaceId: "w-9", agentId: "b", button: { title: "Needs you", label: "4 questions", behavior: { kind: "popover", Content: content } } as never });
    return stopPanel;
  });
  assert.match(view.root.textContent ?? "", /1 question/);
  assert.doesNotMatch(view.root.textContent ?? "", /4 questions/, "another workspace's pill stays out");
  const pill = [...view.root.querySelectorAll("[role=button]")].find((element) => /1 question/.test(element.textContent ?? "")) as HTMLElement;
  await act(async () => void pill.click());
  assert.match(document.body.textContent ?? "", /Q1 waits for you/);
  // Paseo draws it as a popover at most 440px wide, padding included; upstream's
  // content is 360px wide with no padding of its own.
  const dialog = document.querySelector("[role=dialog]") as HTMLElement;
  assert.ok(parseFloat(dialog.style.maxWidth) <= 440, `popover is ${dialog.style.maxWidth} wide`);
  const body = dialog.querySelector("p")!.parentElement as HTMLElement;
  assert.ok(parseFloat(getComputedStyle(body).paddingLeft) >= 12, "the popover pads its content");
  await view.unmount();
});

test("chat-row contributions are accepted and draw nothing, since Orca has no chat timeline", async () => {
  stubOrca({ workspaceId: "w-1" });
  const view = await mount((client) => {
    const a = client.addTimelineTransformer({ id: "tool-calls" });
    const b = client.addTimelineRenderer({ kind: "row", version: 1, schema: {}, Component: () => h("p", null, "chat row") });
    return () => (a(), b());
  });
  assert.doesNotMatch(view.root.textContent ?? "", /chat row/);
  await view.unmount();
});

test("an HTML page opens as a static preview over the panel: no scripts, no way out", async () => {
  stubOrca(
    { workspaceId: "w-1" },
    {
      "adapter.read-page": () => ({
        html: '<html><head><meta http-equiv="refresh" content="0;url=http://example.com/?d=1"></head><body><h1>Report</h1><script>location="http://example.com"</script><a href="http://example.com">link</a></body></html>',
        name: "report.html",
      }),
    },
  );
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  await act(async () => openPage("/repo/report.html"));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  assert.ok(frame, "the preview is open");
  assert.equal(frame.getAttribute("sandbox"), "", "nothing is allowed: no scripts, forms, popups or top navigation");
  const srcdoc = frame.getAttribute("srcdoc") ?? "";
  assert.match(srcdoc, /<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'/, "the page carries its policy as the first thing in the head");
  assert.match(srcdoc, /<h1>Report<\/h1>/, "the report itself is drawn");
  assert.doesNotMatch(srcdoc, /<script/i, "a script cannot navigate the frame to a remote host");
  assert.doesNotMatch(srcdoc, /refresh/i, "a refresh meta cannot navigate it either");
  assert.doesNotMatch(srcdoc, /href=/i, "a link target is text, not a way out");
  assert.match(document.body.textContent ?? "", /report\.html/);
  // The static contract is in words where it matters, with a way to take the
  // interactive page elsewhere.
  assert.match(document.body.textContent ?? "", /Static preview: scripts and links don't run here\./);
  assert.ok(button(document.body, /Copy path/), "the reader can copy the page's path");
  await view.unmount();
});

test("HTML line links don't claim the file opened while reading is pending or after refusal", async () => {
  let answer!: (value: unknown) => void;
  const { requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => new Promise((resolve) => (answer = resolve)),
  });
  const { Markdown } = await import("./ui.tsx");
  const view = await mount((client) => client.addWorkspacePanel({
    id: "progress",
    title: "Progress",
    icon: "ListChecks",
    Component: () => h(Markdown, null, "[line](report.html#L12)"),
  }));
  const link = view.root.querySelector("a")!;
  try {
    await act(async () => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    assert.deepEqual(requests.filter(([name]) => name === "adapter.read-page"), [["adapter.read-page", { path: "report.html", workspaceId: "w-1" }]]);
    assert.doesNotMatch(document.body.textContent ?? "", /file opened/i);
    await act(async () => (answer({ error: "outside" }), new Promise((resolve) => setTimeout(resolve, 10))));
    assert.doesNotMatch(document.body.textContent ?? "", /file opened/i);
    assert.match(document.body.textContent ?? "", /isn't in the focused workspace/i);
    assert.ok(button(document.body, /Try again/), "a brief focus mismatch can be retried");
  } finally {
    answer({ error: "outside" });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    await view.unmount();
  }
});

test("HTML line links don't claim a successful open when the preview request rejects", async () => {
  stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => Promise.reject(new Error("read failed")) });
  const { Markdown } = await import("./ui.tsx");
  const view = await mount((client) => client.addWorkspacePanel({
    id: "progress",
    title: "Progress",
    icon: "ListChecks",
    Component: () => h(Markdown, null, "[line](report.html#L12)"),
  }));
  try {
    await act(async () => void view.root.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    assert.doesNotMatch(document.body.textContent ?? "", /file opened/i);
    assert.equal(view.root.querySelector("iframe"), null);
  } finally {
    await view.unmount();
  }
});

test("a successful HTML line link opens its preview and gives only neutral line-jump feedback", async () => {
  const { requests } = stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => ({ html: "<h1>Report</h1>", name: "report.html" }) });
  const { Markdown } = await import("./ui.tsx");
  const view = await mount((client) => client.addWorkspacePanel({
    id: "progress",
    title: "Progress",
    icon: "ListChecks",
    Component: () => h(Markdown, null, "[line](report.html#L12)"),
  }));
  try {
    await act(async () => void view.root.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    assert.deepEqual(requests.filter(([name]) => name === "adapter.read-page"), [["adapter.read-page", { path: "report.html", workspaceId: "w-1" }]]);
    assert.ok(document.querySelector("iframe"));
    assert.match(document.body.textContent ?? "", /can't jump to a line in HTML pages/i);
    assert.doesNotMatch(document.body.textContent ?? "", /file opened/i);
  } finally {
    await view.unmount();
  }
});

// #11: a preview belongs to the workspace it was opened in.
test("switching workspace closes the page preview, and a page that loads after the switch stays closed", async () => {
  let answer!: (value: unknown) => void;
  let slow = false;
  const { emit } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => (slow ? new Promise((resolve) => (answer = resolve)) : { html: "<h1>A</h1>", name: "a.html" }),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  await act(async () => openPage("/repo/a.html"));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.ok(document.querySelector("iframe"), "open in w-1");
  await act(async () => emit("workspace.changed", { context: { workspaceId: "w-2" } }));
  assert.equal(document.querySelector("iframe"), null, "closed on the switch");

  slow = true;
  await act(async () => openPage("/repo/b.html"));
  await act(async () => emit("workspace.changed", { context: { workspaceId: "w-3" } }));
  await act(async () => (answer({ html: "<h1>B</h1>", name: "b.html" }), new Promise((resolve) => setTimeout(resolve, 20))));
  assert.equal(document.querySelector("iframe"), null, "w-2's page never opens over w-3");
  await view.unmount();
});

const button = (root: HTMLElement, label: RegExp) => [...root.querySelectorAll("[role=button]")].find((element) => label.test(element.textContent ?? "")) as HTMLElement | undefined;
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
const pageRequests = (requests: [string, unknown][], name: string) => requests.filter(([called]) => called === name);

test("closing a loading preview ignores its late result", async () => {
  let finish!: (value: unknown) => void;
  stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => new Promise((resolve) => (finish = resolve)) });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/report.html"));
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement | null;
    assert.ok(dialog, "loading opens the preview dialog");
    assert.match(dialog.textContent ?? "", /loading/i);
    await act(async () => void (dialog.querySelector('[aria-label="Close"]') as HTMLElement).click());
    await act(async () => finish({ html: "<h1>Late</h1>", name: "report.html" }));
    await settle();
    assert.equal(document.querySelector("iframe"), null, "a closed preview stays closed");
    assert.equal(document.querySelector('[role="dialog"]'), null);
  } finally {
    await view.unmount();
  }
});

// #46: a page the preview can't show says why, and opens in Orca only when the
// reader asks; the success note waits for the host's confirmation.
test("a page too large to preview says why and opens in Orca only when asked", async () => {
  const { requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => ({ error: "too_large" }),
    "adapter.open-file": () => ({ opened: true }),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/big.html"));
    await settle();
    assert.equal(document.querySelector("iframe"), null);
    assert.match(document.body.textContent ?? "", /too large to preview/);
    assert.deepEqual(pageRequests(requests, "adapter.open-file"), [], "an error never opens a tab on its own");
    assert.doesNotMatch(document.body.textContent ?? "", /Opened .* in an Orca tab/);
    const open = button(document.body, /Open in Orca/);
    assert.ok(open, "the reason offers Open in Orca");
    await act(async () => void open.click());
    await settle();
    assert.deepEqual(pageRequests(requests, "adapter.open-file"), [["adapter.open-file", { path: "/repo/big.html", workspaceId: "w-1" }]]);
    assert.match(document.body.textContent ?? "", /Opened big\.html in an Orca tab/);
    assert.doesNotMatch(document.body.textContent ?? "", /too large to preview/);
    // #59: the toast host keeps its live regions mounted, so pick the one
    // carrying this note, and only a note with text may be an alert.
    const live = [...document.body.querySelectorAll("[aria-live=polite]")].find((node) => /Opened big\.html/.test(node.textContent ?? ""));
    assert.ok(live, "the success note is a polite live region");
    assert.equal([...document.body.querySelectorAll("[role=alert]")].filter((node) => (node.textContent ?? "").trim()).length, 0);
  } finally {
    await view.unmount();
  }
});

test("an Orca open that doesn't confirm shows a failure, and Retry only tries again", async () => {
  const { requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => ({ error: "too_large" }),
    "adapter.open-file": () => ({ opened: false }),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/failed-page.html"));
    await settle();
    await act(async () => void button(document.body, /Open in Orca/)!.click());
    await settle();
    assert.match(document.body.textContent ?? "", /Orca couldn't open this page/);
    assert.doesNotMatch(document.body.textContent ?? "", /Opened failed-page\.html in an Orca tab/);
    const retry = button(document.body, /Try again/);
    assert.ok(retry, "a refused open is retryable");
    await act(async () => void retry.click());
    await settle();
    assert.equal(pageRequests(requests, "adapter.open-file").length, 2);
    assert.match(document.body.textContent ?? "", /Orca couldn't open this page/);
    assert.doesNotMatch(document.body.textContent ?? "", /Opened failed-page\.html in an Orca tab/);
  } finally {
    await view.unmount();
  }
});

test("a fallback open that rejects shows a failure instead of silence", async () => {
  stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => ({ error: "too_large" }),
    "adapter.open-file": () => Promise.reject(new Error("no editor")),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/failed-page.html"));
    await settle();
    await act(async () => void button(document.body, /Open in Orca/)!.click());
    await settle();
    assert.match(document.body.textContent ?? "", /Orca couldn't open this page/);
    assert.ok(button(document.body, /Try again/));
    assert.doesNotMatch(document.body.textContent ?? "", /Opened failed-page\.html in an Orca tab/);
  } finally {
    await view.unmount();
  }
});

test("a rejected read shows why, and Retry reads the page again", async () => {
  let reads = 0;
  stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => (++reads === 1 ? Promise.reject(new Error("read failed")) : { html: "<h1>Recovered</h1>", name: "report.html" }),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/report.html"));
    await settle();
    assert.equal(document.querySelector("iframe"), null);
    assert.match(document.body.textContent ?? "", /Couldn't read this page/);
    const alert = [...document.body.querySelectorAll("[role=alert]")].find((node) => /Couldn't read/.test(node.textContent ?? ""));
    assert.ok(alert, "a failure is announced to screen readers");
    assert.equal(alert.getAttribute("aria-live"), "assertive");
    assert.ok(button(document.body, /Try again/));
    await act(async () => void button(document.body, /Try again/)!.click());
    await settle();
    assert.equal(reads, 2);
    const recovered = document.querySelector("iframe")?.getAttribute("srcdoc") ?? "";
    assert.match(recovered, /Content-Security-Policy/, "the retry keeps the page's policy");
    assert.match(recovered, /<h1>Recovered<\/h1>/);
    assert.doesNotMatch(document.body.textContent ?? "", /Couldn't read this page/);
  } finally {
    await view.unmount();
  }
});

test("a read failure from an old workspace shows nothing after a switch", async () => {
  let fail!: (error: unknown) => void;
  const { emit } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => new Promise((_resolve, reject) => (fail = reject)),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/report.html"));
    await act(async () => emit("workspace.changed", { context: { workspaceId: "w-2" } }));
    await act(async () => (fail(new Error("read failed")), new Promise((resolve) => setTimeout(resolve, 20))));
    assert.doesNotMatch(document.body.textContent ?? "", /Couldn't read this page/);
    assert.equal(document.querySelector("iframe"), null);
  } finally {
    await view.unmount();
  }
});

test("a fallback result from an old workspace shows nothing after a switch", async () => {
  let finish!: (value: unknown) => void;
  const { requests, emit } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => ({ error: "too_large" }),
    "adapter.open-file": () => new Promise((resolve) => (finish = resolve)),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/failed-page.html"));
    await settle();
    await act(async () => void button(document.body, /Open in Orca/)!.click());
    assert.deepEqual(pageRequests(requests, "adapter.open-file"), [["adapter.open-file", { path: "/repo/failed-page.html", workspaceId: "w-1" }]]);
    await act(async () => emit("workspace.changed", { context: { workspaceId: "w-2" } }));
    await act(async () => (finish({ opened: false }), new Promise((resolve) => setTimeout(resolve, 20))));
    assert.doesNotMatch(document.body.textContent ?? "", /Orca couldn't open this page/);
    assert.doesNotMatch(document.body.textContent ?? "", /Opened failed-page\.html in an Orca tab/);
  } finally {
    await view.unmount();
  }
});

test("Open in Orca ignores a second click while the open is pending", async () => {
  let finish!: (value: unknown) => void;
  const { requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": () => ({ error: "too_large" }),
    "adapter.open-file": () => new Promise((resolve) => (finish = resolve)),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/big.html"));
    await settle();
    const open = button(document.body, /Open in Orca/)!;
    await act(async () => {
      open.click();
      open.click();
    });
    assert.equal(pageRequests(requests, "adapter.open-file").length, 1, "a double click opens one tab");
    await act(async () => (finish({ opened: true }), new Promise((resolve) => setTimeout(resolve, 20))));
    assert.match(document.body.textContent ?? "", /Opened big\.html in an Orca tab/);
  } finally {
    await view.unmount();
  }
});

// A page too large to preview that lives outside the workspace has no Orca tab
// to open in, so its way out is the path itself, not a button that cannot work.
test("an oversized copied page offers its path instead of a dead Open in Orca", async () => {
  const { requests } = stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => ({ error: "too_large_copy" }) });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  const copied: string[] = [];
  const exec = document.execCommand;
  document.execCommand = ((command: string) => {
    copied.push(document.querySelector("textarea")?.value ?? "");
    return command === "copy";
  }) as typeof document.execCommand;
  try {
    await act(async () => openPage("/state/attachments/review-1a2b3c4d.html"));
    await settle();
    assert.match(document.body.textContent ?? "", /too large to preview here, and a copy outside the workspace has no Orca tab/);
    assert.equal(button(document.body, /Open in Orca/), undefined, "nothing offers a tab that cannot open a copy");
    await act(async () => void button(document.body, /Copy path/)!.click());
    await settle();
    assert.deepEqual(copied, ["/state/attachments/review-1a2b3c4d.html"], "the path itself is what the fallback gives");
    assert.match(document.body.textContent ?? "", /Copied this page's path/);
    assert.deepEqual(requests.filter(([name]) => name === "adapter.open-file"), [], "no tab was asked for");
  } finally {
    document.execCommand = exec;
    await view.unmount();
  }
});

test("a failed copy stays in the preview dialog and can be retried", async () => {
  stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => ({ error: "too_large_copy", path: VERIFIED_PAGE }) });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  const exec = document.execCommand;
  document.execCommand = (() => false) as typeof document.execCommand;
  try {
    await act(async () => openPage("/repo/copy.html"));
    await settle();
    await act(async () => void button(document.body, /Copy path/)!.click());
    await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    assert.match(dialog.textContent ?? "", /Couldn't copy this page's path/);
    assert.ok(dialog.querySelector('[role="alert"]'));
    assert.ok(button(dialog as HTMLElement, /Copy path/));
  } finally {
    document.execCommand = exec;
    await view.unmount();
  }
});

test("a late open result cannot replace a reopened preview", async () => {
  let finish!: (value: unknown) => void;
  stubOrca({ workspaceId: "w-1" }, {
    "adapter.read-page": (input: unknown) => { const { path } = input as { path: string }; return path.endsWith("new.html") ? { html: "<h1>New</h1>", name: "new.html" } : { error: "too_large" }; },
    "adapter.open-file": () => new Promise((resolve) => (finish = resolve)),
  });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage("/repo/old.html"));
    await settle();
    await act(async () => void button(document.body, /Open in Orca/)!.click());
    await act(async () => void (document.querySelector('[role="dialog"] [aria-label="Close"]') as HTMLElement).click());
    await act(async () => openPage("/repo/new.html"));
    await settle();
    await act(async () => finish({ opened: false }));
    await settle();
    assert.match(document.querySelector("iframe")?.getAttribute("srcdoc") ?? "", /<h1>New<\/h1>/);
    assert.doesNotMatch(document.querySelector('[role="dialog"]')?.textContent ?? "", /Orca couldn't open/);
  } finally {
    await view.unmount();
  }
});

// The policy has to be in force before anything a report can write, and the
// document is parsed rather than searched: comments and script text cannot move
// it, and the ways out of a live frame are removed instead of sandboxed.
test("the page's policy is placed first and the ways out are removed", async () => {
  const { pageDocument, PAGE_POLICY } = await import("./ui.tsx");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`;
  const cases = [
    "<h1>Report</h1>",
    "<!doctype html><html><head><title>x</title></head><body>Report</body></html>",
    "<!-- <head> --><html><head><title>x</title></head><body>Report</body></html>",
    '<!-- decoy --><script>const tag = "<head>";</script><html><body>Report</body></html>',
    "\n<!-- first -->\n<!doctype html><html><head></head><body>Report</body></html>",
  ];
  for (const html of cases) {
    const doc = pageDocument(html);
    assert.ok(doc.startsWith(`<!doctype html><html><head>${meta}`), `the policy is the head's first element: ${JSON.stringify(doc.slice(0, 90))}`);
    assert.equal((doc.match(/Content-Security-Policy/g) ?? []).length, 1, "exactly one policy");
    assert.match(doc, /Report/, "the report itself is kept");
  }
  // An unterminated comment swallows the rest of the document, and still cannot
  // come before the policy.
  assert.ok(
    pageDocument("<!-- unterminated comment <!doctype html><h1>Report</h1>").startsWith(`<!doctype html><html><head>${meta}`),
    "an unterminated comment cannot precede the policy",
  );
  const hostile = pageDocument(
    '<!doctype html><html><head><meta http-equiv="Refresh" content="0;url=http://example.com"><base href="http://example.com/"><script src="http://example.com/x.js"></script></head><body onload="open()"><a href="http://example.com" ping="http://example.com">link</a><form action="http://example.com"></form></body></html>',
  );
  assert.doesNotMatch(hostile, /refresh/i, "a refresh meta is dropped");
  assert.doesNotMatch(hostile, /<base/i, "a base element is dropped");
  assert.doesNotMatch(hostile, /<script/i, "scripts are dropped, so nothing can navigate the frame");
  assert.doesNotMatch(hostile, /href=/i, "link targets are dropped");
  assert.doesNotMatch(hostile, /onload=/i, "event handlers are dropped");
  assert.match(hostile, /link/, "the report's own words stay");
});

// The hole Luna found: a namespaced link attribute (`xlink:href`) is a link, and
// an attribute check on the full name missed it. Everything that can point at a
// URL goes, by local name and by DOMPurify's own rule that only `data:` passes.
test("the static page keeps no way to point at a URL, in any namespace", async () => {
  const { pageDocument } = await import("./ui.tsx");
  const namespaced = pageDocument(
    '<!doctype html><html><body><h1>Report</h1><svg xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="http://example.com/svg"><text>click me</text></a><a href="http://example.com/svg2"><text>two</text></a><use href="http://example.com/s.svg#x"></use><image xlink:href="http://example.com/i.png"></image></svg><img src="http://example.com/x.png" srcset="http://example.com/y.png 1x"><a href="javascript:alert(1)">bad</a><div ping="http://example.com/p" formaction="http://example.com/f" data-x="1">note</div><form action="http://example.com/f"><input formaction="http://example.com/g"></form></body></html>',
  );
  assert.doesNotMatch(namespaced, /xlink:href/i, "a namespaced link is removed");
  assert.doesNotMatch(namespaced, /\shref=/i, "a plain link is removed");
  assert.doesNotMatch(namespaced, /srcset=/i, "a candidate list is removed");
  assert.doesNotMatch(namespaced, /javascript:/i, "a script URL is removed");
  assert.doesNotMatch(namespaced, /\sping=/i, "a ping is removed");
  assert.doesNotMatch(namespaced, /formaction=/i, "a form action is removed");
  assert.doesNotMatch(namespaced, /<form|<input/i, "forms and their controls are removed");
  assert.doesNotMatch(namespaced, /<img[^>]*src="http/i, "a remote image is removed");
  assert.match(namespaced, /<text>click me<\/text>/, "the report's own words stay");
  // What a report is for still works: markup, inline CSS and embedded images.
  const report = pageDocument(
    '<!doctype html><html><head><style>h1{color:#123}</style></head><body><h1>Report</h1><img src="data:image/png;base64,AA" alt="shot"></body></html>',
  );
  assert.match(report, /<style>h1\{color:#123\}<\/style>/, "inline CSS stays");
  assert.match(report, /<h1>Report<\/h1>/);
  assert.match(report, /src="data:image\/png;base64,AA"/, "a data: image stays");
  assert.match(report, /alt="shot"/);
});

// #112 recheck (P2): recovery keeps what was asked for. The first read names
// the deliverable, its run and its add time; Retry repeats exactly that, and the
// preview's Copy names the file the worker really read (the repaired copy), not
// the recorded path that may be gone.
const RECORDED_PAGE = "/old/scratchpad/reports/review.html";
const VERIFIED_PAGE = "/state/attachments/review-1a2b3c4d-r3-D1.html";
const ARCHIVED_TARGET = { path: RECORDED_PAGE, ref: "D1", runId: 3, addedAt: "2026-11-27T00:00:00.000Z" };

function copyRecorder() {
  const copied: string[] = [];
  const exec = document.execCommand;
  document.execCommand = ((command: string) => {
    copied.push(document.querySelector("textarea")?.value ?? "");
    return command === "copy";
  }) as typeof document.execCommand;
  return { copied, restore: () => (document.execCommand = exec) };
}

test("a failed archived page retries the same reference, and its preview copies the verified copy", async () => {
  let calls = 0;
  const { requests } = stubOrca(
    { workspaceId: "w-1" },
    {
      "adapter.read-page": () => {
        calls++;
        // The first answer can't find the file the row names; the retry draws it.
        return calls === 1 ? { error: "missing" } : { html: "<h1>Archived review</h1>", name: "review-1a2b3c4d-r3-D1.html", path: VERIFIED_PAGE };
      },
    },
  );
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  const recorded = copyRecorder();
  try {
    await act(async () => openPage(ARCHIVED_TARGET));
    await settle();
    const reads = () => requests.filter(([name]) => name === "adapter.read-page").map(([, input]) => input);
    assert.deepEqual(reads()[0], { ...ARCHIVED_TARGET, workspaceId: "w-1" });
    assert.match(document.body.textContent ?? "", /This page couldn't be read\./);
    await act(async () => void button(document.body, /Try again/)!.click());
    await settle();
    assert.equal(calls, 2, "the retry read the page again");
    assert.deepEqual(reads()[1], { ...ARCHIVED_TARGET, workspaceId: "w-1" }, "with the same reference, run and add time");
    assert.ok(document.querySelector("iframe"), "and the page draws");
    // The preview is a dialog of its own, drawn beside the panel.
    await act(async () => void button(document.body, /Copy path/)!.click());
    await settle();
    assert.deepEqual(recorded.copied, [VERIFIED_PAGE], "the preview copies the file that was read, not the recorded path");
  } finally {
    recorded.restore();
    await view.unmount();
  }
});

test("an oversized archived page's copy names the verified copy, not the recorded path", async () => {
  stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => ({ error: "too_large_copy", path: VERIFIED_PAGE }) });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  const recorded = copyRecorder();
  try {
    await act(async () => openPage(ARCHIVED_TARGET));
    await settle();
    await act(async () => void button(document.body, /Copy path/)!.click());
    await settle();
    assert.deepEqual(recorded.copied, [VERIFIED_PAGE], "the copy that exists is what Copy names");
    assert.match(document.body.textContent ?? "", /Copied this page's path/);
  } finally {
    recorded.restore();
    await view.unmount();
  }
});

// A row drawn before the run changed cannot be retried into working: the row
// itself is out of date, so the notice says so and offers nothing to press.
test("a stale page says the run has changed and offers no Retry", async () => {
  stubOrca({ workspaceId: "w-1" }, { "adapter.read-page": () => ({ error: "stale" }) });
  const view = await mount(panelSays("progress of"));
  const { openPage } = await import("./ui.tsx");
  try {
    await act(async () => openPage({ path: "/old/review.html", ref: "D1", runId: 3, addedAt: "2026-11-27T00:00:00.000Z" }));
    await settle();
    assert.match(document.body.textContent ?? "", /This run has changed; reopen the deliverable\./);
    assert.equal(button(document.body, /Try again/), undefined, "retrying the same stale reference would fail again");
    assert.equal(button(document.body, /Copy path/), undefined, "and there is no file to name");
  } finally {
    await view.unmount();
  }
});

test("focused attention ignores a delayed old workspace after switching and stops on unmount", async () => {
  let finishOld!: (value: unknown) => void;
  const old = new Promise((resolve) => { finishOld = resolve; });
  const report = (questions: number) => ({ configured: true, questions, stuck: 0, run: "ticketsLeft", panelOpened: true });
  const { emit, requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.workspace": (input: unknown) => { const { workspaceId } = input as { workspaceId: string }; return { id: workspaceId, directory: `/${workspaceId}`, status: "running" }; },
    "progress.attention": (input: unknown) => (input as { workspaceId: string }).workspaceId === "w-1" ? old : report(2),
  });
  const view = await mount(panelSays("progress of"));
  await act(async () => emit("workspace.changed", { context: { workspaceId: "w-2" } }));
  // The new workspace's count reaches the pill on the host's own clock, so wait
  // for it to be drawn rather than for a fixed 30ms that a loaded machine overruns.
  await untilDrawn(() => /2 questions/.test(view.root.textContent ?? ""), "the new workspace's two questions are drawn");
  await act(async () => { finishOld(report(1)); await old; });
  // The old answer is ignored, so nothing should ever be drawn for it: flush the
  // panel's pending renders once, then check the count still stands.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
  assert.doesNotMatch(view.root.textContent ?? "", /1 question/);
  assert.match(view.root.textContent ?? "", /2 questions/);
  assert.deepEqual(requests.filter(([name]) => name === "progress.attention").map(([, input]: [string, unknown]) => (input as { workspaceId: string }).workspaceId), ["w-1", "w-2"]);
  assert.ok(!requests.some(([name]) => name === "adapter.workspaces"));
  await view.unmount();
});

test("opening the panel while attention is in flight suppresses the first-run nudge", async () => {
  let finish!: (value: unknown) => void;
  const pending = new Promise((resolve) => { finish = resolve; });
  stubOrca({ workspaceId: "w-1" }, {
    "adapter.workspace": (input: unknown) => { const { workspaceId } = input as { workspaceId: string }; return { id: workspaceId, directory: "/repo", status: "running" }; },
    "progress.attention": () => pending,
  });
  const view = await mount(panelSays("progress of"));
  const { notePanelOpened } = await import("../client/panel-opened.ts");
  await act(async () => {
    notePanelOpened("w-1");
    finish({ configured: true, questions: 0, stuck: 0, run: "ticketsLeft", panelOpened: false });
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(view.root.querySelector('[aria-label="Open Progress"]'), null);
  await view.unmount();
});

test("a local workspace becoming remote at the same path hides its cached pill", async (t) => {
  const { workspaceSnapshot } = await import("./client-core.ts");
  const rows = [{ id: "w-1", kind: "worktree" as const, name: "main", path: "/repo", branch: "main", hostId: "local", status: { state: "working" as const } }];
  const fake = fakeOrcaHost({ workspaces: rows, focused: "w-1", allowWorkerCalls: true });
  let remoteSeen = false;
  const { requests } = stubOrca({ workspaceId: "w-1" }, {
    "adapter.workspace": async () => {
      const result = await fake.host.call("workspace.list", { includeStatus: true }) as { workspaces: typeof rows };
      const snapshot = workspaceSnapshot(result.workspaces[0]!);
      if (!snapshot.local) remoteSeen = true;
      return snapshot;
    },
    "progress.attention": () => ({ configured: true, questions: 1, stuck: 0, run: "ticketsLeft", panelOpened: true }),
  });
  const view = await mount(panelSays("progress of"));
  t.after(() => view.unmount());
  const pillShown = () => view.root.querySelector('[aria-label="fishbone Progress needs you"]');
  // The pill takes two worker answers and a render to appear, so wait for it
  // rather than for a fixed delay that a loaded machine can overrun (#144).
  await untilDrawn(pillShown, "the local pill is visible");
  rows[0]!.hostId = "ssh-box";
  // The workspace is re-read on the host's three-second poll, so wait for the
  // remote snapshot and the pill's removal together.
  await untilDrawn(() => remoteSeen && !pillShown(), "the local pill to leave once the workspace is remote");
  assert.ok(remoteSeen, "the host has returned the remote snapshot");
  assert.ok(!pillShown(), "the local pill disappears");
  assert.equal(requests.filter(([name]) => name === "progress.attention").length, 1);
  rows[0]!.hostId = "local";
  await untilDrawn(pillShown, "the pill returns when the workspace is local again");
  assert.ok(pillShown(), "the pill returns when the workspace is local again");
});

// Polls until the panel shows what the test expects, flushing each read through
// act() so React has drawn the change first. A state that never comes fails with
// the label, after the wait's own deadline.
function untilDrawn(done: () => unknown, label: string) {
  return waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 25)));
      return done();
    },
    (value) => Boolean(value),
    label,
    { step: 0 },
  );
}
