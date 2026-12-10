// #301: the behavioural changes from splitting ui.tsx — the modal close
// target, the shared bordered button, the one style-injection helper, and
// the canonical reduced-motion hook. Everything else is pinned by
// ui.test.ts / controls.test.ts as the characterization net.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { BorderedButton, borderedButtonStyle, ensurePageStyle, Modal, useReducedMotion } from "@getpaseo/plugin/client/ui";

async function render(element: ReturnType<typeof h>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { container, unmount: () => act(async () => root.unmount()) };
}

test("the modal close button's hit area is at least 44px", async () => {
  const view = await render(h(Modal, { title: "Close target", open: true, onOpenChange: () => {}, children: "Body" }));
  try {
    const close = [...document.querySelectorAll<HTMLElement>('[aria-label="Close"]')].at(-1)!;
    assert.ok(close, "the close button draws");
    assert.equal(close.style.minWidth, "44px");
    assert.equal(close.style.minHeight, "44px");
  } finally {
    await view.unmount();
  }
});

test("borderedButtonStyle is the one bordered-button look, pill or compact", () => {
  const compact = borderedButtonStyle({ pressed: false });
  assert.equal(compact.borderWidth, 1);
  assert.equal(compact.borderRadius, 6);
  assert.equal(compact.paddingVertical, 4);
  const pill = borderedButtonStyle({ pressed: false, pill: true });
  assert.equal(pill.borderRadius, 999);
  // Pressed dims unless the caller swaps the surface (SettingsAction's old look).
  assert.equal(borderedButtonStyle({ pressed: true }).opacity, 0.8);
  assert.equal(borderedButtonStyle({ pressed: true, pressedBackgroundColor: "var(--orca-muted, var(--orca-card))" }).opacity, 1);
  assert.equal(borderedButtonStyle({ pressed: false, disabled: true }).opacity, 0.6);
});

test("BorderedButton renders its label and presses", async () => {
  const presses: string[] = [];
  const view = await render(h(BorderedButton, { label: "Copy path", onPress: () => void presses.push("press") }));
  const button = [...view.container.querySelectorAll<HTMLElement>('[role="button"]')][0];
  assert.match(button.textContent ?? "", /Copy path/);
  await act(async () => void button.click());
  assert.deepEqual(presses, ["press"]);
  await view.unmount();
});

test("ensurePageStyle injects an id once", () => {
  ensurePageStyle("orca-split-test-style", ".split-test{color:red}");
  ensurePageStyle("orca-split-test-style", ".split-test{color:blue}");
  const styles = [...document.querySelectorAll('style[id="orca-split-test-style"]')];
  assert.equal(styles.length, 1);
  assert.match(styles[0].textContent ?? "", /color:red/);
  styles[0].remove();
});

function withLegacyMedia(matches: boolean) {
  const previous = window.matchMedia;
  const previousGlobal = (globalThis as Record<string, unknown>).matchMedia;
  // Only the legacy addListener API, as the adapter copy supported before #301.
  const stub = (query: string) => ({ matches, media: query, onchange: null, addListener() {}, removeListener() {}, dispatchEvent: () => false });
  window.matchMedia = stub as unknown as typeof window.matchMedia;
  (globalThis as Record<string, unknown>).matchMedia = stub;
  return () => {
    window.matchMedia = previous;
    (globalThis as Record<string, unknown>).matchMedia = previousGlobal;
  };
}

test("the canonical reduced-motion hook reads a legacy-only matchMedia", async () => {
  const restore = withLegacyMedia(true);
  try {
    function Probe() {
      return h("span", { "data-testid": "probe" }, useReducedMotion() ? "reduced" : "moving");
    }
    const view = await render(h(Probe));
    assert.equal(view.container.querySelector('[data-testid="probe"]')?.textContent, "reduced");
    await view.unmount();
  } finally {
    restore();
  }
});
