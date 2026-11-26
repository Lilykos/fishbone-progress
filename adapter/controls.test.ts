// #83: the reusable settings controls behind the polished Settings screen — a
// sliding on/off switch and a radio-card group for the question mode.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { RadioCards, Switch } from "@getpaseo/plugin/client/ui";

async function render(element: ReturnType<typeof h>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    rerender: (next: ReturnType<typeof h>) => act(async () => root.render(next)),
    unmount: () => act(async () => root.unmount()),
  };
}

function press(element: HTMLElement, key: string) {
  return act(async () => void element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
}

// jsdom has no prefers-reduced-motion; the panel's hook reads matchMedia, so
// point it at the setting under test and restore it afterwards.
function reducedMotion(matches: boolean) {
  const original = (globalThis as Record<string, unknown>).matchMedia;
  const originalWindow = (globalThis as unknown as { window: { matchMedia: unknown } }).window.matchMedia;
  const stub = (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
  (globalThis as Record<string, unknown>).matchMedia = stub;
  (globalThis as unknown as { window: { matchMedia: unknown } }).window.matchMedia = stub;
  return () => {
    (globalThis as Record<string, unknown>).matchMedia = original;
    (globalThis as unknown as { window: { matchMedia: unknown } }).window.matchMedia = originalWindow;
  };
}

test("the switch is a role=switch with aria-checked and no On/Off text", async () => {
  const changes: boolean[] = [];
  const label = "Notify me when an agent asks a question";
  const view = await render(h(Switch, { checked: false, label, onCheckedChange: (next: boolean) => void changes.push(next) }));
  const control = () => view.container.querySelector<HTMLElement>('[role="switch"]');
  const switchButton = control();
  assert.ok(switchButton, "the switch draws as a switch");
  assert.equal(switchButton.getAttribute("aria-label"), label);
  assert.equal(switchButton.getAttribute("aria-checked"), "false");
  assert.equal(switchButton.tabIndex, 0, "the switch is in the tab order");
  assert.equal(switchButton.textContent, "", "the state is the knob's position, not On/Off text");
  assert.ok(view.container.querySelector("[data-orca-switch-knob]"), "the switch has a sliding knob");

  await act(async () => void switchButton.click());
  assert.deepEqual(changes, [true], "one press asks for the opposite value");

  await view.rerender(h(Switch, { checked: true, label, onCheckedChange: (next: boolean) => void changes.push(next) }));
  assert.equal(control()?.getAttribute("aria-checked"), "true", "the switch shows the saved value");
  const knob = control()?.querySelector<HTMLElement>("[data-orca-switch-knob]");
  assert.match(knob?.style.transform ?? "", /translateX\(\d+px\)/, "the knob slides to the on position");
  await view.unmount();
});

test("Space and Enter toggle the switch, and a disabled one does not", async () => {
  const changes: boolean[] = [];
  const label = "Notify me when an agent asks a question";
  const view = await render(h(Switch, { checked: false, label, onCheckedChange: (next: boolean) => void changes.push(next) }));
  const switchButton = view.container.querySelector<HTMLElement>('[role="switch"]')!;
  await press(switchButton, " ");
  await press(switchButton, "Enter");
  assert.deepEqual(changes, [true, true], "Space and Enter each activate the switch");
  await press(switchButton, "Tab");
  assert.deepEqual(changes, [true, true], "other keys do nothing");

  const disabled: boolean[] = [];
  await view.rerender(h(Switch, { checked: false, label, disabled: true, onCheckedChange: (next: boolean) => void disabled.push(next) }));
  const off = view.container.querySelector<HTMLElement>('[role="switch"]')!;
  assert.equal(off.getAttribute("aria-disabled"), "true");
  await act(async () => void off.click());
  await press(off, " ");
  assert.deepEqual(disabled, [], "a disabled switch ignores presses");
  await view.unmount();
});

test("the switch shows a visible focus ring and stops sliding under reduced motion", async () => {
  const view = await render(h(Switch, { checked: false, label: "Notifications", onCheckedChange: () => {} }));
  const switchButton = view.container.querySelector<HTMLElement>('[role="switch"]')!;
  assert.equal(switchButton.style.outline, "none", "no ring before focus");
  await act(async () => void switchButton.focus());
  assert.match(switchButton.style.outline, /2px solid/, "keyboard focus is visible");
  const knob = switchButton.querySelector<HTMLElement>("[data-orca-switch-knob]")!;
  assert.match(knob.style.transition, /150ms/, "the knob animates by default");
  await act(async () => void switchButton.blur());
  assert.equal(switchButton.style.outline, "none", "the ring goes away with focus");
  await view.unmount();

  const restore = reducedMotion(true);
  try {
    const reduced = await render(h(Switch, { checked: true, label: "Notifications", onCheckedChange: () => {} }));
    const still = reduced.container.querySelector<HTMLElement>("[data-orca-switch-knob]")!;
    assert.equal(still.style.transition, "none", "reduced motion jumps instead of sliding");
    await reduced.unmount();
  } finally {
    restore();
  }
});

const MODES = [
  { value: "stop", label: "Stop", description: "Agents stop all work when they ask, until you answer." },
  { value: "work-around", label: "Work around", description: "Agents hold what your answer affects and keep working on the rest." },
  { value: "keep-building", label: "Keep building", description: "Agents build their recommended option while you decide." },
];

test("the question modes are a labelled radio group with every option and its description", async () => {
  const chosen: string[] = [];
  const view = await render(h(RadioCards, { value: "work-around", options: MODES, label: "When an agent asks you a question", onValueChange: (next: string) => void chosen.push(next) }));
  const group = view.container.querySelector<HTMLElement>('[role="radiogroup"]');
  assert.ok(group, "the modes draw as a radio group");
  assert.equal(group.getAttribute("aria-label"), "When an agent asks you a question");
  const cards = [...view.container.querySelectorAll<HTMLElement>('[role="radio"]')];
  assert.equal(cards.length, 3);
  assert.deepEqual(cards.map((card) => card.getAttribute("aria-checked")), ["false", "true", "false"]);
  for (const [index, mode] of MODES.entries()) {
    assert.match(cards[index].textContent ?? "", new RegExp(mode.label), `card ${index} names its mode`);
    assert.match(cards[index].textContent ?? "", new RegExp(mode.description.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `card ${index} explains what the agent does`);
  }
  // Radio-group semantics: only the checked card is a tab stop.
  assert.deepEqual(cards.map((card) => card.tabIndex), [-1, 0, -1]);

  await act(async () => void cards[2].click());
  assert.deepEqual(chosen, ["keep-building"], "a click picks that mode");
  await view.unmount();
});

test("arrow keys, Home and End move the mode selection and the focus", async () => {
  const chosen: string[] = [];
  const view = await render(h(RadioCards, { value: "work-around", options: MODES, label: "When an agent asks you a question", onValueChange: (next: string) => void chosen.push(next) }));
  const cards = [...view.container.querySelectorAll<HTMLElement>('[role="radio"]')];

  await act(async () => void cards[1].focus());
  await press(cards[1], "ArrowDown");
  assert.equal(chosen.at(-1), "keep-building", "ArrowDown moves to the next mode");
  assert.equal(document.activeElement, cards[2], "focus follows the selection");
  await press(cards[2], "ArrowDown");
  assert.equal(chosen.at(-1), "stop", "ArrowDown wraps around");
  assert.equal(document.activeElement, cards[0]);
  await press(cards[0], "ArrowUp");
  assert.equal(chosen.at(-1), "keep-building", "ArrowUp wraps the other way");
  assert.equal(document.activeElement, cards[2]);
  await press(cards[2], "Home");
  assert.equal(chosen.at(-1), "stop", "Home selects the first mode");
  assert.equal(document.activeElement, cards[0]);
  await press(cards[0], "End");
  assert.equal(chosen.at(-1), "keep-building", "End selects the last mode");
  assert.equal(document.activeElement, cards[2]);

  await press(cards[2], " ");
  assert.equal(chosen.at(-1), "keep-building", "Space picks the focused mode");
  await press(cards[2], "Enter");
  assert.equal(chosen.at(-1), "keep-building", "Enter picks the focused mode");
  assert.equal(chosen.length, 7, "no other key changed the mode");
  await view.unmount();
});

// #103: an option can carry a small live preview beside its label (the working
// indicator styles), without changing the card's accessible name.
test("a radio card can carry a preview beside its label, and its accessible name stays the label", async () => {
  const options = [
    { value: "spinner", label: "Spinner", description: "A small rotating ring.", preview: h("span", { "data-testid": "preview-spinner" }, "") },
    { value: "braille", label: "Braille", description: "The classic terminal spinner.", preview: h("span", { "data-testid": "preview-braille" }, "⠋") },
  ];
  const view = await render(h(RadioCards, { value: "spinner", options, label: "Working indicator", onValueChange: () => {} }));
  const cards = [...view.container.querySelectorAll<HTMLElement>('[role="radio"]')];
  assert.equal(cards.length, 2);
  assert.ok(cards[0].querySelector('[data-testid="preview-spinner"]'), "the first card draws its preview");
  assert.ok(cards[1].querySelector('[data-testid="preview-braille"]'), "the second too");
  assert.equal(cards[1].getAttribute("aria-label"), "Braille", "the preview never becomes the card's name");
  assert.equal(cards[1].getAttribute("aria-checked"), "false");
  await view.unmount();
});
