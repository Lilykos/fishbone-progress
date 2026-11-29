// Settings: the Settings screen in a real browser. jsdom has no layout, so what the
// screen looks like — headings a reader can jump to, the one-line working indicator
// dropdown, question rows that fit at 320px, nothing clipped or overflowing, and
// readable contrast in both themes — is measured here.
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
  select: { box: Box; value: string; options: string[]; ink: string; background: string } | null;
  rows: Array<{ label: string; checked: boolean; box: Box; dot: Box | null; label_box: Box | null; clipped: boolean }>;
  headings: Array<{ text: string; level: string | null; top: number; panelTop: number; tag: string }>;
  dialogTitleHeading: boolean;
  headingInk: string | null;
  dialogBackground: string | null;
  noteInk: string | null;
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
    const rows = [...dialog.querySelectorAll('[data-orca-radio-row]')];
    // The group's title is a real heading element (react-native-web draws
    // accessibilityRole="header" as h2 with aria-level), which is also what the
    // screen reader reads; its ink is checked against the dialog like the rest.
    const headingLeaf = groups[0] && groups[0].querySelector('[role="heading"]');
    const purpose = groups[1] && [...groups[1].querySelectorAll('div')].find((n) => n.children.length === 0 && /How a ticket/.test(n.textContent || ''));
    const note = dialog.querySelector('[data-testid="settings-saves"]');
    const clipped = (node) => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
    return {
      open: true,
      height: Math.round(dialog.scrollHeight),
      width: Math.round(dialog.getBoundingClientRect().width),
      overflowX: dialog.scrollWidth - dialog.clientWidth,
      groups: groups.map((node) => node.getAttribute('data-testid').replace('settings-group-', '')),
      purposes: groups.map((node) => node.textContent || ''),
      savesNote: note ? note.textContent : null,
      select: (() => {
        const sel = dialog.querySelector('select[aria-label="Working indicator"]');
        return sel ? { box: box(sel), value: sel.value, options: [...sel.options].map((option) => option.textContent), ink: getComputedStyle(sel).color, background: getComputedStyle(sel).backgroundColor } : null;
      })(),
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
      checkbox: dialog.querySelector('[role="switch"]') ? box(dialog.querySelector('[role="switch"]')) : null,
      panel: dialog.querySelector('[data-testid="settings-group-questions"] [data-testid="settings-panel"]')
        ? box(dialog.querySelector('[data-testid="settings-group-questions"] [data-testid="settings-panel"]'))
        : null,
    };
  })()`);
}


const opened = (page: BrowserPage) => page.waitFor(() => reading(page), (state) => state.open && Boolean(state.select), "the Settings screen to draw", 8_000);

async function shot(page: BrowserPage, name: string) {
  const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
  const directory = process.env.ORCA_SETTINGS_SHOTS;
  if (!directory) return;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${directory}/${name}.png`, Buffer.from(String(data), "base64"));
}

test("Settings keeps its headings, saving line and question rows at 430 and 320, in both themes", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress settings checks", signal: t.signal }, async (page) => {
    const wide = await opened(page);
    await sleep(300);
    await shot(page, "settings-light-430");

    // One heading per group, each with its own line of purpose, and the one line
    // about saving at the top: the reference plugin's shape.
    assert.deepEqual(wide.groups, ["setup", "display", "questions", "agent"], "the four groups are on screen");
    assert.match(wide.savesNote ?? "", /Changes save on their own/, "saving says so once, in words");
    assert.match(wide.purposes[2] ?? "", /What agents do while a question waits/, "Questions states its purpose");

    // A screen reader can move between groups: each title is the group's one
    // heading, named for the reader, and it comes before the card it heads.
    assert.deepEqual(
      wide.headings.map((heading) => heading.text),
      ["Setup", "Display", "Questions", "Agent Skills"],
      "each group's heading is on screen",
    );
    for (const group of wide.headings) {
      assert.ok(group.top < group.panelTop, `${group.text}'s heading comes before its card in reading order`);
      assert.equal(group.tag, "H2", `${group.text} is a real second-level heading element`);
      assert.equal(group.level, "2", `${group.text} names its level for the reader`);
    }
    assert.equal(wide.dialogTitleHeading, false, "the dialog's own title stays the dialog's accessible name, not a heading");

    // The working indicator is one line: a label and a dropdown listing the styles.
    assert.ok(wide.select, "the working indicator is a dropdown on the screen");
    assert.deepEqual(
      wide.select!.options,
      ["Spinner", "Sparkle", "Braille", "Pulse", "Dots", "Bars", "Orbit", "Pie", "Agent's own"],
      "every style is listed by name",
    );
    assert.equal(wide.select!.value, "spinner", "the stored spinner is selected");
    assert.ok(wide.select!.box.height <= 40, `the dropdown is one line (${wide.select!.box.height}px)`);
    assert.ok(wide.height <= 900, `the whole screen stays short at 430px (${wide.height}px)`);
    assert.equal(wide.overflowX, 0, "nothing scrolls sideways");

    // The question modes: label and one line of hint on the left, the control at
    // the right end of the row, and the notifications switch in the same card.
    assert.deepEqual(wide.rows.map((row) => row.label), ["Stop", "Work around", "Keep building"], "all three modes stay");
    assert.deepEqual(wide.rows.map((row) => row.checked), [false, true, false], "the stored mode is chosen");
    for (const row of wide.rows) {
      assert.ok(row.dot && row.label_box, `${row.label} has a control and a label`);
      assert.ok(row.dot!.left > row.label_box!.left + 40, `${row.label}'s control sits at the far end of its row, beside the label`);
      assert.ok(row.dot!.right <= row.box.right + 1 && row.dot!.right >= row.box.right - 16, `${row.label}'s control is at the row's right edge`);
      assert.ok(row.box.height <= 64, `${row.label} is a compact row (${row.box.height}px)`);
      assert.equal(row.clipped, false, `${row.label}'s hint is not clipped`);
    }
    assert.ok(wide.checkbox, "the notifications switch is on the screen");
    assert.ok(wide.panel && wide.checkbox!.top > wide.panel!.top && wide.checkbox!.bottom < wide.panel!.bottom + 1, "and inside the Questions card");

    assert.ok(contrast(wide.headingInk!, wide.dialogBackground!) >= 4.5, "a group heading reads on the dialog");
    assert.ok(contrast(wide.noteInk!, wide.dialogBackground!) >= 4.5, "so does the saving line");

    // The narrow pane Orca hands the panel: the same dropdown and rows, unsqueezed.
    await page.setViewport(320, 1400);
    await sleep(400);
    const narrow = await opened(page);
    await shot(page, "settings-light-320");
    assert.ok(narrow.width <= 300, `the dialog is the pane's width (${narrow.width}px)`);
    assert.ok(narrow.height <= 1100, `and the screen still fits the pane's scroll (${narrow.height}px)`);
    assert.equal(narrow.overflowX, 0, "nothing overflows sideways at 320");
    assert.ok(narrow.select!.box.right <= narrow.width + 1, "the dropdown stays inside the card at 320");
    for (const row of narrow.rows) {
      assert.ok(row.dot!.right <= row.box.right + 1, `${row.label}'s control stays inside its row at 320`);
      assert.equal(row.clipped, false, `${row.label} still is not clipped at 320`);
    }

    // Dark: the same screen, and the dropdown and headings keep their contrast.
    await page.setViewport(430, 1400, 1);
    await page.evaluate('document.documentElement.dataset.theme = "dark"; true');
    await sleep(400);
    const dark = await opened(page);
    await shot(page, "settings-dark-430");
    assert.equal(dark.overflowX, 0, "and nothing overflows");
    assert.ok(contrast(dark.select!.ink, dark.select!.background) >= 4.5, `the dropdown reads in the dark theme (${dark.select!.ink} on ${dark.select!.background})`);
    assert.ok(contrast(dark.headingInk!, dark.dialogBackground!) >= 4.5, "and the headings read in the dark theme");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Owner request (#103): the working indicator is a dropdown; picking a style saves it
// at once, to Orca's own setting, and the choice stays on the screen.
test("the working indicator dropdown saves on change and keeps the choice", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress settings dropdown checks", signal: t.signal }, async (page) => {
    await opened(page);
    await page.evaluate(`(() => {
      const select = document.querySelector('select[aria-label="Working indicator"]');
      select.focus();
      select.value = "bars";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    const after = await page.waitFor(
      () => page.evaluate<{ value: string | null; saved: unknown }>(`(() => ({
        value: (document.querySelector('select[aria-label="Working indicator"]') || {}).value ?? null,
        saved: (globalThis.__settingsWrites || []).filter(([key]) => key === 'display.workingIndicator').at(-1),
      }))()`),
      (state) => state.saved !== undefined,
      "the dropdown to save its choice",
      8_000,
    );
    assert.equal(after.value, "bars", "the dropdown keeps the chosen style");
    assert.deepEqual(after.saved, ["display.workingIndicator", "bars"], "and it saves at once, to Orca's own setting");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Settings: a setup that needs repairing keeps its helpful action, now as a small
// button at the end of a labelled row instead of a filled block on its own.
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
