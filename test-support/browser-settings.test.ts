// Compact Settings: the Settings screen in a real browser. jsdom has no layout, so what
// "compact" means — chips in two or three rows instead of six stacked cards, rows
// whose control sits beside the label, nothing clipped at 320px, marks that still
// read on the surface they are painted on in both themes — is measured here.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { luminance } from "../client/surfaces.ts";
import { OVERALL_TIMEOUT_MS, sleep, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-settings-fixture.tsx", import.meta.url));

function contrast(ink: string, background: string): number {
  const [one, two] = [luminance(ink), luminance(background)];
  assert.notEqual(one, null, `${ink} is a colour`);
  assert.notEqual(two, null, `${background} is a colour`);
  const [high, low] = (one as number) > (two as number) ? [one as number, two as number] : [two as number, one as number];
  return (high + 0.05) / (low + 0.05);
}

type Box = { top: number; right: number; bottom: number; left: number; width: number; height: number };

type Reading = {
  open: boolean;
  height: number;
  width: number;
  overflowX: number;
  groups: string[];
  purposes: string[];
  savesNote: string | null;
  chipRows: number;
  chips: Array<{ label: string; checked: boolean; box: Box; height: number; clipped: boolean; ink: string | null; background: string | null }>;
  previewInk: string[];
  previewBackground: string | null;
  rows: Array<{ label: string; checked: boolean; box: Box; dot: Box | null; label_box: Box | null; clipped: boolean }>;
  headings: Array<{ text: string; level: string | null; top: number; panelTop: number; tag: string }>;
  dialogTitleHeading: boolean;
  headingInk: string | null;
  dialogBackground: string | null;
  noteInk: string | null;
  shownHint: string | null;
  checkbox: Box | null;
  panel: Box | null;
};

function reading(page: BrowserPage): Promise<Reading> {
  return page.evaluate<Reading>(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return { open: false };
    const box = (node) => {
      const r = node.getBoundingClientRect();
      return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height };
    };
    const groups = [...dialog.querySelectorAll('[data-testid^="settings-group-"]')];
    const chips = [...dialog.querySelectorAll('[data-orca-radio-chip]')];
    const chipGroup = dialog.querySelector('[data-orca-radio-variant="chips"]');
    const rows = [...dialog.querySelectorAll('[data-orca-radio-row]')];
    // The group's title is a real heading element (react-native-web draws
    // accessibilityRole="header" as h2 with aria-level), which is also what the
    // screen reader reads; its ink is checked against the dialog like the rest.
    const headingLeaf = groups[0] && groups[0].querySelector('[role="heading"]');
    const purpose = groups[1] && [...groups[1].querySelectorAll('div')].find((n) => n.children.length === 0 && /How a ticket/.test(n.textContent || ''));
    const note = dialog.querySelector('[data-testid="settings-saves"]');
    const shown = dialog.querySelector('[data-testid="settings-indicator-hint"]');
    const clipped = (node) => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
    const chipPreview = chips[0] && chips[0].querySelector('[data-testid]');
    const fullInk = (node) => node ? [...new Set([...node.querySelectorAll('*')].flatMap((child) => [getComputedStyle(child).color, getComputedStyle(child).backgroundColor]).filter((value) => value && value !== 'rgba(0, 0, 0, 0)'))] : [];
    return {
      open: true,
      height: Math.round(dialog.scrollHeight),
      width: Math.round(dialog.getBoundingClientRect().width),
      overflowX: dialog.scrollWidth - dialog.clientWidth,
      groups: groups.map((node) => node.getAttribute('data-testid').replace('settings-group-', '')),
      purposes: groups.map((node) => node.textContent || ''),
      savesNote: note ? note.textContent : null,
      chipRows: chipGroup ? new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size : 0,
      chips: chips.map((chip) => ({
        label: chip.getAttribute('aria-label'),
        checked: chip.getAttribute('aria-checked') === 'true',
        box: box(chip),
        height: Math.round(chip.getBoundingClientRect().height),
        clipped: clipped(chip),
        ink: getComputedStyle(chip.querySelector('span:last-of-type')).color,
        background: getComputedStyle(chip).backgroundColor,
      })),
      previewInk: fullInk(chipPreview),
      previewBackground: chipPreview ? getComputedStyle(chipPreview.closest('[data-orca-radio-chip]')).backgroundColor : null,
      rows: rows.map((row) => {
        const dot = row.querySelector('[data-orca-radio-dot]');
        const label = [...row.querySelectorAll('span')].find((n) => n.children.length === 0 && (n.textContent || '').trim());
        return {
          label: row.getAttribute('aria-label'),
          checked: row.getAttribute('aria-checked') === 'true',
          box: box(row),
          dot: dot ? box(dot) : null,
          label_box: label ? box(label) : null,
          clipped: clipped(row),
        };
      }),
      // Luna's review of cb78b48: the group titles must be headings a screen
      // reader can jump between, not plain text.
      headings: groups.map((node) => {
        const found = node.querySelector('[role="heading"]');
        const panel = node.querySelector('[data-testid="settings-panel"]');
        return {
          text: found ? found.textContent || "" : "",
          level: found ? found.getAttribute("aria-level") : null,
          tag: found ? found.tagName : "",
          top: found ? found.getBoundingClientRect().top : 0,
          panelTop: panel ? panel.getBoundingClientRect().top : 0,
        };
      }),
      dialogTitleHeading: Boolean([...dialog.querySelectorAll('[role="heading"]')].find((node) => (node.textContent || "").trim() === "Settings")),
      headingInk: headingLeaf ? getComputedStyle(headingLeaf).color : null,
      dialogBackground: getComputedStyle(dialog).backgroundColor,
      noteInk: note ? getComputedStyle(note).color : null,
      shownHint: shown ? shown.textContent : null,
      checkbox: dialog.querySelector('[role="switch"]') ? box(dialog.querySelector('[role="switch"]')) : null,
      panel: dialog.querySelector('[data-testid="settings-group-questions"] [data-testid="settings-panel"]')
        ? box(dialog.querySelector('[data-testid="settings-group-questions"] [data-testid="settings-panel"]'))
        : null,
    };
  })()`);
}

const opened = (page: BrowserPage) => page.waitFor(() => reading(page), (state) => state.open && state.groups.length > 0, "the Settings screen to draw", 8_000);

async function shot(page: BrowserPage, name: string) {
  const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
  const directory = process.env.ORCA_SETTINGS_SHOTS;
  if (!directory) return;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${directory}/${name}.png`, Buffer.from(String(data), "base64"));
}

test("setup repairs keep their place beside the row they repair", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress settings repair checks", signal: t.signal }, async (page) => {
    // The fragment says which setup to draw; a real reload is what re-runs the
    // fixture, because a fragment-only navigation keeps the same document.
    const origin = await page.evaluate<string>("location.origin");
    await page.cdp.send("Page.navigate", { url: `${origin}/#setup=missing` });
    await sleep(200);
    await page.cdp.send("Page.reload", { ignoreCache: true });
    await page.waitFor(() => page.evaluate<boolean>('Boolean(document.querySelector("[role=dialog]"))'), Boolean, "the Settings screen to open again", 10_000);
    const repair = await page.waitFor(
      () =>
        page.evaluate<{ label: string; button: string; box: { left: number; right: number; height: number }; rowRight: number; labelRight: number; panelTop: number; rowTop: number }>(`(() => {
          // Only the Setup card's rows: the panel behind the dialog has its own
          // banner with the same repair button.
          const card = document.querySelector('[data-testid="settings-group-setup"]');
          const button = card && [...card.querySelectorAll('[role="button"]')].find((node) => /^(Install|Update) (command|skill)$/.test(node.textContent || ''));
          if (!button) return null;
          const row = button.parentElement;
          const label = [...row.querySelectorAll('div')].find((node) => node.children.length === 0 && (node.textContent || '').trim());
          const box = button.getBoundingClientRect();
          const panel = document.querySelector('[data-testid="settings-group-setup"] [data-testid="settings-panel"]').getBoundingClientRect();
          return {
            label: label ? label.textContent : '',
            button: button.textContent || '',
            box: { left: box.left, right: box.right, height: box.height },
            rowRight: row.getBoundingClientRect().right,
            labelRight: label ? label.getBoundingClientRect().right : 0,
            panelTop: panel.top,
            rowTop: row.getBoundingClientRect().top,
          };
        })()`),
      (state) => Boolean(state),
      "the repair button to draw",
      8_000,
    );
    assert.match(repair.button, /^(Install|Update) (command|skill)$/, "the repair action is still offered");
    assert.ok(repair.box.height <= 30, `it is a small button, not a filled block (${repair.box.height}px)`);
    assert.ok(repair.box.left > repair.labelRight, "it sits beside the row's label, not under it");
    assert.ok(repair.box.right <= repair.rowRight + 1 && repair.box.right >= repair.rowRight - 16, "at the row's right end");
    assert.ok(repair.rowTop >= repair.panelTop, "and inside the Setup card");
  });
  if (!ran) return t.skip("no Chrome installed");
});
