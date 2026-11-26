import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { copyText, Icon, Markdown, Modal, ToastHost, useToast } from "@getpaseo/plugin/client/ui";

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

test("a Markdown link to an HTML page opens the panel's preview instead of a tab", async () => {
  const calls = stubOrca();
  const { setPageOpener } = await import("@getpaseo/plugin/client/ui");
  const pages: string[] = [];
  setPageOpener((path) => pages.push(path));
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
