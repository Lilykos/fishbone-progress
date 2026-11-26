// #84: the activity card's chevron is a real button in the browser: it opens
// and closes the drawer, and choosing a tab while closed opens it too.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Text } from "react-native";
import { HistoryCard } from "./panel.tsx";
import { NarrowProvider } from "./narrow.tsx";
import { ProgressLanguageProvider } from "./language.tsx";

const colors = {
  surface0: "#ffffff",
  surface1: "#f6f6f6",
  surface2: "#e8e8e8",
  border: "#d4d4d4",
  foreground: "#18181b",
  foregroundMuted: "#666666",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusDanger: "#b91c1c",
  statusSuccess: "#15803d",
  statusWarning: "#a16207",
};

const tabs = [
  { id: "activity" as const, label: "Activity", icon: "Activity", count: 2, empty: "No activity", content: h(Text, null, "Activity body") },
  { id: "answered" as const, label: "Answered", icon: "CircleCheck", count: 1, empty: "No answers", content: h(Text, null, "Answered body") },
  { id: "deliverables" as const, label: "Deliverables", icon: "Package", count: 0, empty: "No deliverables", content: h(Text, null, "Deliverables body") },
];

async function mount(workspaceId: string) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(ProgressLanguageProvider, null, h(NarrowProvider, { value: false }, h(HistoryCard, { colors, workspaceId, run: "run-a", tabs }))));
  });
  return {
    container,
    unmount: () => act(async () => root.unmount()),
  };
}

const button = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`[role="button"][aria-label="${label}"]`);
const drawer = (container: HTMLElement) => container.querySelector<HTMLElement>("[inert]");

test("the activity drawer's chevron is a native button that opens and closes", async () => {
  const view = await mount("browser-w1");
  try {
    const closed = button(view.container, "Show Activity");
    assert.ok(closed, "the closed chevron names what it opens");
    assert.equal(closed.tagName, "BUTTON", "the chevron is a native button, so Enter and Space activate it");
    assert.equal(closed.getAttribute("type"), "button");
    assert.equal(closed.getAttribute("aria-expanded"), "false");
    assert.ok(drawer(view.container), "the drawer is inert while closed");

    await act(async () => void closed.click());
    const open = button(view.container, "Hide Activity");
    assert.ok(open, "activating the chevron opens the drawer and names closing");
    assert.equal(open.getAttribute("aria-expanded"), "true");
    assert.equal(drawer(view.container), null, "the open drawer is no longer inert");

    await act(async () => void open.click());
    assert.ok(button(view.container, "Show Activity"), "activating it again closes the drawer");
    assert.ok(drawer(view.container), "closing makes the drawer inert again");
  } finally {
    await view.unmount();
  }
});

test("choosing a tab while the card is closed opens the drawer", async () => {
  const view = await mount("browser-w2");
  try {
    assert.ok(button(view.container, "Show Activity"), "the card starts closed");
    const tab = view.container.querySelector<HTMLElement>('[role="tab"]');
    assert.ok(tab, "the tab strip is a real tablist");
    await act(async () => void tab.click());
    assert.ok(button(view.container, "Hide Activity"), "choosing a tab opens the drawer");
    assert.equal(drawer(view.container), null, "the opened drawer is not inert");
  } finally {
    await view.unmount();
  }
});
