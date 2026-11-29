// Owner request: the footer's three lines (Save to repo, Browse runs, Copy recap) sit
// in one "More options" section that starts collapsed, opens like the Activity drawer,
// and keeps its rows mounted so Copy recap is one press away once it is open.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { MoreOptions } from "./more-options.tsx";
import { messages } from "./i18n.ts";


const colors = {
  foreground: "#111111",
  foregroundMuted: "#666666",
  border: "#dddddd",
  surface1: "#f5f5f5",
};

async function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  return { container, stop: () => act(async () => root.unmount()) };
}

test("More options starts collapsed, and expanding it shows the footer's rows", async () => {
  const view = await mount(
    h(MoreOptions, { colors, children: [h("div", { key: "save", "data-testid": "row-save" }, "Save to repo"), h("div", { key: "browse", "data-testid": "row-browse" }, "Browse runs"), h("div", { key: "recap", "data-testid": "row-recap" }, "Copy recap")] }),
  );
  const header = view.container.querySelector<HTMLElement>('[role="button"][aria-expanded]');
  assert.ok(header, "the section has one header button");
  assert.equal(header.textContent?.includes(messages.moreOptions), true, "titled More options");
  assert.equal(header.getAttribute("aria-expanded"), "false", "collapsed by default");
  const drawer = header.parentElement?.querySelector<HTMLElement>("[inert]") ?? null;
  assert.ok(drawer, "the rows sit in a closed drawer, which is inert");

  await act(async () => void header.click());
  assert.equal(header.getAttribute("aria-expanded"), "true", "a press opens it");
  assert.equal(header.parentElement?.querySelector("[inert]"), null, "and the drawer is open");
  for (const id of ["row-save", "row-browse", "row-recap"]) {
    assert.ok(view.container.querySelector(`[data-testid="${id}"]`), `${id} is in the section`);
  }

  await act(async () => void header.click());
  assert.equal(header.getAttribute("aria-expanded"), "false", "and a second press closes it again");
  await view.stop();
});
