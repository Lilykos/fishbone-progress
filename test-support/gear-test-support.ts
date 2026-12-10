// Test helpers for the panel's dropdowns, driven the way a person drives them: press
// the button, then the item. The gear is a menu; the working indicator is a listbox.
import { act } from "react";

// Opens the panel's gear menu and chooses Settings.
export async function openSettingsFromGear(scope: ParentNode) {
  const gear = scope.querySelector<HTMLElement>('[aria-label="fishbone Progress menu"]');
  if (!gear) throw new Error("the panel has its gear menu");
  await act(async () => void gear.click());
  const settings = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent?.trim() === "Settings");
  if (!settings) throw new Error("the gear menu offers Settings");
  await act(async () => void settings.click());
}

// Opens a listbox dropdown by its label and returns its option elements.
export async function openListbox(scope: ParentNode, label: string): Promise<HTMLElement[]> {
  const button = [...scope.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]')].find((node) => node.getAttribute("aria-label") === label);
  if (!button) throw new Error(`no ${label} dropdown`);
  if (button.getAttribute("aria-expanded") !== "true") await act(async () => void button.click());
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

// An option's label: its text without the live preview's glyphs, which come first.
export const optionLabel = (option: HTMLElement) => (option.textContent ?? "").trim().replace(/^[^A-Za-z]+/, "");

// The label of each option, in order, with the selected one's label on its own.
export function optionTexts(options: HTMLElement[]) {
  return {
    all: options.map(optionLabel),
    selected: options.find((option) => option.getAttribute("aria-selected") === "true") ? optionLabel(options.find((option) => option.getAttribute("aria-selected") === "true")!) : null,
  };
}

// Chooses the option whose text is `label`, the way a press on it does.
export async function chooseOption(options: HTMLElement[], label: string) {
  const option = options.find((node) => optionLabel(node) === label);
  if (!option) throw new Error(`no option ${label}`);
  await act(async () => void option.click());
}
