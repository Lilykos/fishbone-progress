// The one dropdown the panel uses: the gear menu (a menu of actions) and the
// working indicator (a listbox of styles). A button opens a list under itself;
// arrows move, Enter and Space choose, Escape and an outside press close it and
// hand focus back to the button.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Dropdown, type DropdownItem } from "./dropdown.tsx";

const colors = {
  foreground: "#111111",
  foregroundMuted: "#666666",
  border: "#dddddd",
  surface0: "#ffffff",
  surface1: "#f5f5f5",
  surface2: "#eeeeee",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};

async function mount(element: React.ReactElement) {
  // A failed check must not leave its list behind for the next one to find.
  document.body.innerHTML = "";
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => void root.render(element));
  return { container, stop: () => act(async () => root.unmount()) };
}

type GearValue = "copy" | "runs" | "save" | "settings";
const gearItems: DropdownItem<GearValue>[] = [
  { value: "copy", label: "Copy recap", hint: "Paste a handoff recap of this run into another agent", icon: "Copy" },
  { value: "runs", label: "Browse runs", hint: "Every run this worktree recorded", icon: "History" },
  { value: "save", label: "Save to repo…", hint: "Run history stays on this computer until you save it", icon: "FolderOpen" },
  { value: "settings", label: "Settings", icon: "Settings", separatorBefore: true },
];

function gearMenu(chosen: string[] = []) {
  return h(Dropdown<GearValue>, {
    colors,
    role: "menu",
    items: gearItems,
    onSelect: (value) => chosen.push(value),
    trigger: () => null,
    triggerLabel: "fishbone Progress menu",
  });
}

const trigger = () => document.querySelector<HTMLElement>("[aria-haspopup]")!;
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="option"]')];
// The jsdom window's own event classes: Node's globals are not the ones the DOM accepts.
const key = (target: Element, name: string) => act(async () => void target.dispatchEvent(new window.KeyboardEvent("keydown", { key: name, bubbles: true })));

test("the trigger opens a menu under itself that lists every item with its hint", async () => {
  const view = await mount(gearMenu());
  assert.equal(trigger().getAttribute("aria-expanded"), "false", "closed at first");
  assert.equal(document.querySelector('[role="menu"]'), null, "no list until it is opened");
  await act(async () => void trigger().click());
  assert.equal(trigger().getAttribute("aria-expanded"), "true", "a press opens it");
  const list = document.querySelector<HTMLElement>('[role="menu"]');
  assert.ok(list, "the list is a menu");
  assert.deepEqual(
    items().map((item) => item.textContent?.match(/^[^]*?(Copy recap|Browse runs|Save to repo…|Settings)/)?.[1]),
    ["Copy recap", "Browse runs", "Save to repo…", "Settings"],
    "four items, in order",
  );
  for (const hint of ["Paste a handoff recap of this run into another agent", "Every run this worktree recorded", "Run history stays on this computer until you save it"]) {
    assert.ok(list.textContent?.includes(hint), `${hint} is shown under its item`);
  }
  await view.stop();
});

test("a press on an item runs its action, closes the menu and returns focus to the trigger", async () => {
  const chosen: string[] = [];
  const view = await mount(gearMenu(chosen));
  await act(async () => void trigger().click());
  const save = items().find((item) => item.textContent?.includes("Save to repo"))!;
  await act(async () => void save.click());
  assert.deepEqual(chosen, ["save"], "the item's action ran once");
  assert.equal(trigger().getAttribute("aria-expanded"), "false", "the menu closed");
  assert.equal(document.activeElement, trigger(), "focus is back on the gear");
  await view.stop();
});

test("Escape closes the menu and returns focus to the trigger", async () => {
  const view = await mount(gearMenu());
  await act(async () => void trigger().click());
  const first = items()[0];
  assert.equal(document.activeElement, first, "opening moves focus into the menu");
  await key(first, "Escape");
  assert.equal(trigger().getAttribute("aria-expanded"), "false", "Escape closes it");
  assert.equal(document.activeElement, trigger(), "and focus returns to the gear");
  await view.stop();
});

test("a press outside the dropdown closes it", async () => {
  const view = await mount(gearMenu());
  await act(async () => void trigger().click());
  await act(async () => void document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true })));
  assert.equal(trigger().getAttribute("aria-expanded"), "false", "an outside press closes it");
  await view.stop();
});

test("arrows move through the items and wrap, Home and End jump, and Space chooses", async () => {
  const chosen: string[] = [];
  const view = await mount(gearMenu(chosen));
  await act(async () => void trigger().click());
  const all = items();
  await key(all[0], "ArrowDown");
  assert.equal(document.activeElement, all[1], "ArrowDown moves to the next item");
  await key(all[1], "ArrowUp");
  await key(all[0], "ArrowUp");
  assert.equal(document.activeElement, all[all.length - 1], "ArrowUp from the first wraps to the last");
  await key(all[all.length - 1], "Home");
  assert.equal(document.activeElement, all[0], "Home goes to the first");
  await key(all[0], "End");
  assert.equal(document.activeElement, all[all.length - 1], "End goes to the last");
  await key(all[all.length - 1], " ");
  assert.deepEqual(chosen, ["settings"], "Space chooses the focused item");
  await view.stop();
});

test("a listbox marks its selected option and Space chooses one at once", async () => {
  const chosen: string[] = [];
  const view = await mount(
    h(Dropdown<string>, {
      colors,
      role: "listbox",
      items: [
        { value: "spinner", label: "Spinner" },
        { value: "bars", label: "Bars", hint: "Three bars" },
      ],
      selected: "spinner",
      onSelect: (value) => chosen.push(value),
      trigger: () => h("span", null, "Spinner"),
      triggerLabel: "Working indicator",
    }),
  );
  await act(async () => void trigger().click());
  assert.ok(document.querySelector('[role="listbox"]'), "the options are a listbox");
  const [spinner, bars] = items();
  assert.equal(spinner.getAttribute("aria-selected"), "true", "the stored style is marked");
  assert.equal(bars.getAttribute("aria-selected"), "false");
  await key(spinner, "ArrowDown");
  assert.equal(document.activeElement, bars, "arrows move between options");
  await key(bars, " ");
  assert.deepEqual(chosen, ["bars"], "Space chooses the option");
  assert.equal(trigger().getAttribute("aria-expanded"), "false", "and the list closes");
  await view.stop();
});

test("More options is gone from the panel, its module and its messages", () => {
  const root = new URL("../", import.meta.url);
  assert.equal(existsSync(new URL("client/more-options.tsx", root)), false, "the section's module is deleted");
  assert.equal(existsSync(new URL("client/more-options.test.ts", root)), false, "and its test");
  const panel = readFileSync(new URL("client/panel.tsx", root), "utf8");
  assert.doesNotMatch(panel, /MoreOptions|more-options|moreOptions/, "the panel no longer draws the section");
  const catalog = readFileSync(new URL("client/locales/en.ts", root), "utf8");
  assert.doesNotMatch(catalog, /moreOptions/, "its catalog key is gone");
});

// Owner review of #174: an item can be busy (a save in flight). It shows as disabled and a
// press on it does nothing, while the others still work.
test("a disabled item does not run its action and reads as busy", async () => {
  const chosen: string[] = [];
  const view = await mount(
    h(Dropdown<GearValue>, {
      colors,
      role: "menu",
      items: gearItems.map((item) => (item.value === "save" ? { ...item, label: "Saving…", disabled: true } : item)),
      onSelect: (value) => chosen.push(value),
      trigger: () => null,
      triggerLabel: "fishbone Progress menu",
    }),
  );
  await act(async () => void trigger().click());
  const save = items().find((item) => item.textContent?.includes("Saving…"))!;
  assert.equal(save.getAttribute("aria-disabled"), "true", "the busy item is disabled");
  await act(async () => void save.click());
  assert.deepEqual(chosen, [], "a press on it does nothing");
  await act(async () => void items().find((item) => item.textContent?.includes("Copy recap"))!.click());
  assert.deepEqual(chosen, ["copy"], "the others still work");
  await view.stop();
});
