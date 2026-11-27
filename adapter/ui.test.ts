import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { copyText, Icon, Loading, Markdown, Modal, type PageTarget, ToastHost, useToast } from "@getpaseo/plugin/client/ui";

async function render(element: ReturnType<typeof h>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { container, rerender: (next: ReturnType<typeof h>) => act(async () => root.render(next)), unmount: () => act(async () => root.unmount()) };
}

// The panel's global `orca`, recording what the UI asks of it.
function stubOrca() {
  const calls: unknown[][] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (...args: unknown[]) => void calls.push(["request", ...args]) },
    host: { call: async (...args: unknown[]) => void calls.push(["host", ...args]) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  return calls;
}

test("an icon upstream names draws, and an unknown one draws nothing", async () => {
  const known = await render(h(Icon, { name: "ListChecks", size: 14, color: "red" }));
  assert.ok(known.container.querySelector("svg"));
  const unknown = await render(h(Icon, { name: "NoSuchIcon", size: 14, color: "red" }));
  assert.equal(unknown.container.innerHTML, "");
});

test("a modal shows its title while open, and closes on Escape and on its backdrop", async () => {
  const changes: boolean[] = [];
  const view = await render(h(Modal, { title: "Ticket 01", open: true, onOpenChange: (open: boolean) => void changes.push(open), children: h(Modal.Content, { children: h("span", null, "Body") }) }));
  assert.match(document.body.textContent ?? "", /Ticket 01/);
  assert.match(document.body.textContent ?? "", /Body/);
  await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  const backdrop = document.querySelector("[data-modal-backdrop]") as HTMLElement;
  await act(async () => void backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.deepEqual(changes, [false, false]);
  await view.rerender(h(Modal, { title: "Ticket 01", open: false, onOpenChange: () => {}, children: "Body" }));
  assert.doesNotMatch(document.body.textContent ?? "", /Ticket 01/);
  await view.unmount();
});

test("a modal moves focus inside, marks the background inert, and restores its opener", async () => {
  const background = document.createElement("main");
  background.setAttribute("inert", "");
  background.setAttribute("aria-hidden", "false");
  document.body.append(background);
  const opener = document.createElement("button");
  opener.textContent = "Open";
  background.append(opener);
  opener.focus();

  const view = await render(h(Modal, {
    title: "Focus dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("button", null, "First control") }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    assert.ok(dialog.contains(document.activeElement));
    assert.equal((document.activeElement as HTMLElement).getAttribute("aria-label"), "Close");
    assert.notEqual(document.activeElement, opener);
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.style.outline, "none", "the dialog container draws no focus ring of its own");
    assert.equal(background.hasAttribute("inert"), true);
    assert.equal(background.getAttribute("aria-hidden"), "true");

    await view.rerender(h(Modal, { title: "Focus dialog", open: false, onOpenChange: () => {}, children: "Body" }));
    assert.equal(document.activeElement, opener);
    assert.equal(background.hasAttribute("inert"), true);
    assert.equal(background.getAttribute("aria-hidden"), "false");
  } finally {
    await view.unmount();
    background.remove();
  }
});

test("Tab wraps in both directions within the active modal", async () => {
  const view = await render(h(Modal, {
    title: "Keyboard dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null, h("button", null, "First"), h("button", null, "Last")) }),
  }));
  const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
  const candidates = [...dialog.querySelectorAll<HTMLElement>('button, [role="button"], [tabindex]:not([tabindex="-1"])')];
  const first = candidates[0];
  const last = candidates.at(-1)!;
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    last.focus();
    document.dispatchEvent(tab);
  });
  assert.equal(document.activeElement, first);
  assert.equal(tab.defaultPrevented, true);

  const reverseTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
  act(() => {
    first.focus();
    document.dispatchEvent(reverseTab);
  });
  assert.equal(document.activeElement, last);
  assert.equal(reverseTab.defaultPrevented, true);
  await view.unmount();
});

test("only the top modal consumes Escape, restores focus, and survives callback rerenders", async () => {
  const changes: string[] = [];
  const onOuter = () => { changes.push("outer"); };
  const onInner = () => { changes.push("inner"); };
  const dialogs = (innerOpen: boolean, outerChanged = onOuter, innerChanged = onInner) => h("div", null,
    h(Modal, { title: "Outer", open: true, onOpenChange: outerChanged, children: h(Modal.Content, { children: h("button", null, "Outer action") }) }),
    h(Modal, { title: "Inner", open: innerOpen, onOpenChange: innerChanged, children: h(Modal.Content, { children: h("button", null, "Inner action") }) }),
  );
  const view = await render(dialogs(false));
  const outerAction = [...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent === "Outer action") as HTMLElement;
  act(() => outerAction.focus());
  await view.rerender(dialogs(true));
  const innerAction = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent === "Inner action");
  const innerDialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => dialog.getAttribute("aria-label") === "Inner")!;
  const outerDialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => dialog.getAttribute("aria-label") === "Outer")!;
  const innerClose = innerDialog.querySelector<HTMLElement>('[aria-label="Close"]')!;
  const innerTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    innerAction?.focus();
    innerAction?.dispatchEvent(innerTab);
  });
  assert.equal(document.activeElement, innerClose);
  assert.equal(innerTab.defaultPrevented, true);
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  let bubbled = false;
  document.body.addEventListener("keydown", () => { bubbled = true; }, { once: true });
  innerAction?.dispatchEvent(event);
  assert.deepEqual(changes, ["inner"]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(bubbled, false);

  await view.rerender(dialogs(false, () => { changes.push("outer-rerender"); }, () => { changes.push("inner-rerender"); }));
  assert.equal(document.activeElement, outerAction);
  assert.equal(outerDialog.parentElement?.hasAttribute("inert"), false);
  assert.equal(outerDialog.parentElement?.getAttribute("aria-hidden"), null);
  await view.rerender(dialogs(false, () => { changes.push("outer-new"); }, () => {}));
  assert.equal(document.activeElement, outerAction);
  await view.unmount();
});

test("closing a modal tolerates an opener removed from the document", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = await render(h(Modal, { title: "Removed opener", open: true, onOpenChange: () => {}, children: "Body" }));
  opener.remove();
  await view.rerender(h(Modal, { title: "Removed opener", open: false, onOpenChange: () => {}, children: "Body" }));
  assert.equal(document.querySelector('[role="dialog"]'), null);
  await view.unmount();
});

test("closing a remaining nested modal restores the opener after its outer layer was removed", async () => {
  const opener = document.createElement("button");
  opener.textContent = "Background opener";
  document.body.append(opener);
  opener.focus();
  const dialogs = (outerOpen: boolean, innerOpen: boolean) => h("div", null,
    h(Modal, { title: "Outer layer", open: outerOpen, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", null, "Outer action") }) }),
    h(Modal, { title: "Inner layer", open: innerOpen, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", null, "Inner action") }) }),
  );
  const view = await render(dialogs(true, false));
  try {
    const outerAction = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent === "Outer action")!;
    act(() => outerAction.focus());
    await view.rerender(dialogs(true, true));
    await view.rerender(dialogs(false, true));
    assert.equal(document.querySelector('[aria-label="Inner layer"]') !== null, true);
    await view.rerender(dialogs(false, false));
    assert.equal(document.activeElement, opener);
  } finally {
    await view.unmount();
    opener.remove();
  }
});

test("body children added during a modal are hidden and inert, then regain their prior attributes", async () => {
  const view = await render(h(Modal, { title: "Body observer", open: true, onOpenChange: () => {}, children: "Body" }));
  const removedWhileOpen = document.createElement("aside");
  removedWhileOpen.setAttribute("inert", "");
  removedWhileOpen.setAttribute("aria-hidden", "false");
  const keptUntilClose = document.createElement("aside");
  keptUntilClose.setAttribute("aria-hidden", "mixed");
  try {
    await act(async () => {
      document.body.append(removedWhileOpen);
      await Promise.resolve();
    });
    assert.equal(removedWhileOpen.getAttribute("aria-hidden"), "true");
    await act(async () => {
      removedWhileOpen.remove();
      await Promise.resolve();
    });
    assert.equal(removedWhileOpen.hasAttribute("inert"), true);
    assert.equal(removedWhileOpen.getAttribute("aria-hidden"), "false");

    await act(async () => {
      document.body.append(keptUntilClose);
      await Promise.resolve();
    });
    assert.equal(keptUntilClose.hasAttribute("inert"), true);
    assert.equal(keptUntilClose.getAttribute("aria-hidden"), "true");
    await view.rerender(h(Modal, { title: "Body observer", open: false, onOpenChange: () => {}, children: "Body" }));
    assert.equal(keptUntilClose.hasAttribute("inert"), false);
    assert.equal(keptUntilClose.getAttribute("aria-hidden"), "mixed");
  } finally {
    await view.unmount();
    removedWhileOpen.remove();
    keptUntilClose.remove();
  }
});

test("hidden controls and hidden ancestors are excluded from focus and Tab boundaries", async () => {
  const view = await render(h(Modal, {
    title: "Visibility dialog", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null,
      h("div", { style: { display: "none" } }, h("button", null, "Hidden first")),
      h("button", null, "Visible first"),
      h("button", null, "Visible last"),
      h("div", { style: { visibility: "hidden" } }, h("button", null, "Hidden last")),
    ) }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const hiddenFirst = [...dialog.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === "Hidden first")!;
    const visibleLast = [...dialog.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === "Visible last")!;
    assert.equal(dialog.contains(document.activeElement), true);
    assert.equal(document.activeElement !== hiddenFirst, true);

    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      visibleLast.focus();
      document.dispatchEvent(tab);
    });
    assert.equal(document.activeElement === dialog.querySelector('[aria-label="Close"]'), true);
    assert.equal(tab.defaultPrevented, true);

    const reverseTab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    act(() => {
      (dialog.querySelector('[aria-label="Close"]') as HTMLElement).focus();
      document.dispatchEvent(reverseTab);
    });
    assert.equal(document.activeElement === visibleLast, true);
    assert.equal(reverseTab.defaultPrevented, true);
  } finally {
    await view.unmount();
  }
});

test("autofocus skips a CSS-hidden target", async () => {
  const view = await render(h(Modal, {
    title: "Hidden autofocus", open: true, onOpenChange: () => {},
    children: h(Modal.Content, { children: h("div", null,
      h("div", { style: { display: "none" }, dangerouslySetInnerHTML: { __html: "<button autofocus>Hidden autofocus</button>" } }),
      h("button", null, "Visible action"),
    ) }),
  }));
  try {
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const hiddenAutofocus = dialog.querySelector<HTMLElement>("[autofocus]")!;
    const close = dialog.querySelector<HTMLElement>('[aria-label="Close"]')!;
    assert.equal(hiddenAutofocus.hasAttribute("autofocus"), true);
    assert.equal(document.activeElement === close, true);
  } finally {
    await view.unmount();
  }
});

test("Markdown renders formatting and drops scripts and event handlers", async () => {
  const view = await render(h(Markdown, null, "**bold** <script>window.hacked = 1</script> <img src=\"x.png\" onerror=\"window.hacked = 1\"> [web](https://example.com)"));
  assert.ok(view.container.querySelector("strong"));
  assert.equal(view.container.querySelector("script"), null);
  assert.equal(view.container.querySelector("img")?.getAttribute("onerror"), null);
  assert.equal((globalThis as Record<string, unknown>).hacked, undefined);
});

test("a Markdown link opens on the web through Orca, and a local file through the worker", async () => {
  const calls = stubOrca();
  const view = await render(h(Markdown, null, "[web](https://example.com/a) [file](/repo/shots/after.png)"));
  const [web, file] = [...view.container.querySelectorAll("a")];
  await act(async () => void web.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void file.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [
    ["host", "shell.openExternal", { url: "https://example.com/a" }],
    ["request", "adapter.open-file", { path: "/repo/shots/after.png" }],
  ]);
});

test("Markdown line and range fragments open only the file and explain that line jumps are unsupported", async () => {
  const calls = stubOrca();
  const view = await render(h("div", null, h(Markdown, null, "[line](notes.md#L12) [range](notes.md#L12-L18)"), h(ToastHost)));
  const [line, range] = [...view.container.querySelectorAll("a")];
  await act(async () => void line.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void range.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [
    ["request", "adapter.open-file", { path: "notes.md" }],
    ["request", "adapter.open-file", { path: "notes.md" }],
  ]);
  assert.match(view.container.textContent ?? "", /can't jump to a line/i);
  assert.match(view.container.textContent ?? "", /The file opened, but Orca can't jump to a line yet/i);
});

test("Markdown paths decode encoded hashes, spaces and Unicode after splitting fragments", async () => {
  const calls = stubOrca();
  const view = await render(h(Markdown, null, "[hash](hash%23name.md#L4) [space](a%20b.md) [unicode](caf%C3%A9.md) [query](notes.md?view=raw#L9)"));
  for (const link of view.container.querySelectorAll("a")) {
    await act(async () => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  }
  assert.deepEqual(calls, [
    ["request", "adapter.open-file", { path: "hash#name.md" }],
    ["request", "adapter.open-file", { path: "a b.md" }],
    ["request", "adapter.open-file", { path: "café.md" }],
    ["request", "adapter.open-file", { path: "notes.md" }],
  ]);
});

test("file URLs and HTML fragments identify their file without passing fragments", async () => {
  const calls = stubOrca();
  const { setPageOpener } = await import("@getpaseo/plugin/client/ui");
  const pages: PageTarget[] = [];
  setPageOpener((target) => pages.push(target));
  const view = await render(h(Markdown, null, "[file](file:///repo/notes%20%C3%A9.md#L7) [page](file:///repo/out/report.html#section)"));
  const [file, page] = [...view.container.querySelectorAll("a")];
  await act(async () => void file.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void page.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [["request", "adapter.open-file", { path: "/repo/notes é.md" }]]);
  assert.deepEqual(pages, ["/repo/out/report.html"]);
  setPageOpener(null);
});

test("web links keep their query and fragment, while same-document anchors stay in their Markdown container", async () => {
  const calls = stubOrca();
  const view = await render(h("div", null,
    h(Markdown, null, "[web](https://example.com/a?mode=1#part) [jump](#same-heading)\n\n## Same heading\n\n## Same heading"),
    h(Markdown, null, "[jump](#same-heading)\n\n## Same heading"),
    h(Markdown, null, "[jump](#plain)\n\n<h2>Plain</h2><h2>Plain</h2>"),
  ));
  const headings = [...view.container.querySelectorAll(".orca-md h2")];
  assert.equal(new Set(headings.slice(0, 2).map((heading) => heading.id)).size, 2);
  assert.deepEqual(headings.slice(3).map((heading) => heading.id), ["plain", "plain-1"]);
  const scrolled: Element[] = [];
  for (const heading of headings) (heading as HTMLElement).scrollIntoView = () => scrolled.push(heading);
  const [web, firstJump] = [...view.container.querySelectorAll(".orca-md a")].slice(0, 2);
  const secondJump = [...view.container.querySelectorAll(".orca-md a")][2];
  const thirdJump = [...view.container.querySelectorAll(".orca-md a")][3];
  await act(async () => void web.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void firstJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void secondJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => void thirdJump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(calls, [["host", "shell.openExternal", { url: "https://example.com/a?mode=1#part" }]]);
  assert.deepEqual(scrolled, [headings[0], headings[2], headings[3]]);
});

test("copyText uses the clipboard, falls back to a selected textarea, and rejects when both fail", async () => {
  const clipboard = { writeText: async () => Promise.reject(new Error("Document is not focused")) };
  Object.defineProperty(globalThis.navigator, "clipboard", { value: clipboard, configurable: true });
  let copied = true;
  (document as unknown as { execCommand: () => boolean }).execCommand = () => copied;
  await copyText("Q2 B");
  copied = false;
  await assert.rejects(copyText("Q2 B"));
});

test("a toast shows its message in the toast host", async () => {
  function Shows() {
    const toast = useToast();
    return h("button", { onClick: () => toast.show("Installed the command", { variant: "success" }) }, "go");
  }
  const view = await render(h("div", null, h(Shows), h(ToastHost)));
  await act(async () => void view.container.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.match(view.container.textContent ?? "", /Installed the command/);
});

// #59: a routine toast is announced politely, a failure assertively, and the
// visible bubble is hidden from the reader so a message is heard once.
test("toasts announce routine feedback politely and failures assertively, once", async () => {
  function Shows() {
    const toast = useToast();
    return h("div", null,
      h("button", { id: "routine", onClick: () => toast.show("Copied the run recap", { variant: "success" }) }, "copy"),
      h("button", { id: "failure", onClick: () => toast.error("Copying isn't available here") }, "fail"),
    );
  }
  const view = await render(h("div", null, h(Shows), h(ToastHost)));
  // The live regions sit in a body-level layer so #43's modal isolation cannot
  // hide them; query the document, not the panel root.
  const polite = () => document.querySelector('[aria-live="polite"]')!;
  const assertive = () => document.querySelector('[aria-live="assertive"]')!;
  assert.ok(polite(), "a polite live region is always mounted");
  assert.ok(assertive(), "an assertive live region is always mounted");
  assert.equal(polite().getAttribute("role"), "status");
  assert.equal(assertive().getAttribute("role"), "alert");

  await act(async () => void view.container.querySelector<HTMLElement>("#routine")!.click());
  assert.match(polite().textContent ?? "", /Copied the run recap/);
  assert.doesNotMatch(assertive().textContent ?? "", /Copied the run recap/);
  const bubble = [...view.container.querySelectorAll('[aria-hidden="true"]')].find((node) => /Copied the run recap/.test(node.textContent ?? ""));
  assert.ok(bubble, "the visible bubble is hidden so the live region is the only announcement");

  // A routine update must not slip into the assertive region, and a failure must.
  await act(async () => void view.container.querySelector<HTMLElement>("#failure")!.click());
  assert.match(assertive().textContent ?? "", /Copying isn't available here/);
  assert.doesNotMatch(polite().textContent ?? "", /Copying isn't available here/);
});

// A poll re-renders the host with no new feedback: its live regions stay put.
test("re-rendering the toast host announces nothing new", async () => {
  const view = await render(h("div", null, h(ToastHost)));
  const before = document.querySelector('[aria-live="polite"]')!.textContent;
  await view.rerender(h("div", null, h(ToastHost)));
  assert.equal(document.querySelector('[aria-live="polite"]')!.textContent, before);
  await view.unmount();
});

// #59 fix round 1: the toast host sits in the panel root, which #43 makes inert
// and aria-hidden while a dialog is open. Its live regions must live outside
// that hidden subtree, or feedback raised inside the dialog is never announced.
test("a toast raised with a dialog open announces from outside the hidden background", async () => {
  function Shows() {
    const toast = useToast();
    return h("div", null,
      h("button", { id: "under-dialog", onClick: () => toast.show("Copied from the dialog", { variant: "success" }) }, "copy"),
      h(Modal, { title: "Story", open: true, onOpenChange: () => {}, children: h(Modal.Content, { children: h("button", { id: "dialog-action" }, "Dialog action") }) }),
      h(ToastHost),
    );
  }
  const view = await render(h(Shows));
  try {
    assert.equal(view.container.getAttribute("aria-hidden"), "true", "the panel behind the dialog is hidden");
    await act(async () => void view.container.querySelector<HTMLElement>("#under-dialog")!.click());
    const live = [...document.querySelectorAll<HTMLElement>('[aria-live="polite"]')].find((node) => /Copied from the dialog/.test(node.textContent ?? ""));
    assert.ok(live, "the toast has a live region");
    assert.equal(live.closest('[aria-hidden="true"], [inert]'), null, "the announcement is outside the hidden subtree");
    assert.equal(document.getElementById("orca-progress-live-regions")?.hasAttribute("aria-hidden"), false);
  } finally {
    // Close the dialog before unmounting, so #43's background restoration runs
    // on the normal path even when an assertion above failed.
    await view.rerender(h("div", null, h(ToastHost)));
    await view.unmount();
  }
});

// The four raw loading spinners are gated too, and each keeps the same named
// progressbar whether it spins or holds still (#59 fix round 2).
test("the host loading view is a named progressbar with and without reduced motion", async () => {
  const spinning = await render(h(Loading));
  const spinningBar = spinning.container.querySelector('[role="progressbar"]');
  assert.ok(spinningBar, "the spinning indicator is a progressbar");
  assert.equal(spinningBar.getAttribute("aria-label"), "Loading");
  await spinning.unmount();

  const original = window.matchMedia;
  (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = (query: string) => ({
    matches: /prefers-reduced-motion/.test(query),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
  let view: Awaited<ReturnType<typeof render>> | undefined;
  try {
    view = await render(h(Loading));
    const still = view.container.querySelector('[role="progressbar"]');
    assert.ok(still, "the still dot is still a progressbar");
    assert.equal(still.getAttribute("aria-label"), "Loading");
    assert.equal(still.querySelector("svg"), null, "but it does not spin");
  } finally {
    (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = original;
    await view?.unmount();
  }
});

test("a Markdown link to an HTML page opens the panel's preview instead of a tab", async () => {
  const calls = stubOrca();
  const { setPageOpener } = await import("@getpaseo/plugin/client/ui");
  const pages: PageTarget[] = [];
  setPageOpener((target) => pages.push(target));
  const view = await render(h(Markdown, null, "[report](/repo/out/report.html)"));
  await act(async () => void view.container.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.deepEqual(pages, ["/repo/out/report.html"]);
  assert.deepEqual(calls, []);
  setPageOpener(null);
});

// #12: a link that can't open says so instead of failing without a word.
test("a malformed or refused Markdown link shows a toast", async () => {
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async () => ({ opened: false }) },
    host: { call: async () => undefined },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const view = await render(h("div", null, h(Markdown, null, "[bad](docs/100%.md) [gone](/elsewhere/x.md)"), h(ToastHost)));
  const [bad, gone] = [...view.container.querySelectorAll("a")];
  await act(async () => void bad.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.match(view.container.textContent ?? "", /Couldn't open docs\/100%\.md/);
  await act(async () => void gone.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  assert.match(view.container.textContent ?? "", /Couldn't open \/elsewhere\/x\.md/);
  await view.unmount();
});
