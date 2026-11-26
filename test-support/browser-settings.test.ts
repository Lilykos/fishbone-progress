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

const opened = (page: BrowserPage) => page.waitFor(() => reading(page), (state) => state.open && state.chips.length === 6, "the Settings screen to draw", 8_000);

async function shot(page: BrowserPage, name: string) {
  const { data } = (await page.cdp.send("Page.captureScreenshot", { format: "png" })) as { data: string };
  const directory = process.env.ORCA_SETTINGS_SHOTS;
  if (!directory) return;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${directory}/${name}.png`, Buffer.from(String(data), "base64"));
}

test("Settings is compact at 430 and 320, in both themes, with nothing clipped", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress settings checks", signal: t.signal }, async (page) => {
    const wide = await opened(page);
    await sleep(300);
    await shot(page, "settings-light-430");

    // One heading per group, each with its own line of purpose, and the one line
    // about saving at the top: the reference plugin's shape.
    assert.deepEqual(wide.groups, ["setup", "display", "questions", "agent"], "the four groups are on screen");
    assert.match(wide.savesNote ?? "", /Changes save on their own/, "saving says so once, in words");
    assert.match(wide.purposes[1] ?? "", /How a ticket's row shows its agent at work/, "Display states its purpose");

    // A screen reader can move between groups: each title is the group's one
    // heading, named for the reader, and it comes before the card it heads.
    assert.deepEqual(
      wide.headings.map((group) => group.text),
      ["Setup", "Display", "Questions", "Agent Skills"],
      "every group is announced as a heading",
    );
    for (const group of wide.headings) {
      assert.ok(group.top < group.panelTop, `${group.text}'s heading comes before its card in reading order`);
      assert.equal(group.tag, "H2", `${group.text} is a real second-level heading element`);
      assert.equal(group.level, "2", `${group.text} names its level for the reader`);
    }
    assert.equal(wide.dialogTitleHeading, false, "the dialog's own title stays the dialog's accessible name, not a heading");
    assert.match(wide.purposes[2] ?? "", /What agents do while a question waits/, "Questions states its purpose");

    // Compact: six styles in two rows of chips at 430, and six stacked full-width
    // cards (1,348px of the old design) were the thing this replaced.
    assert.equal(wide.chipRows, 2, "the six working indicators fit in two rows");
    assert.ok(wide.height <= 900, `the whole screen stays short at 430px (was 1348px of stacked cards, now ${wide.height}px)`);
    assert.equal(wide.overflowX, 0, "nothing scrolls sideways");

    // Every chip is a one-line label beside its own mark.
    assert.deepEqual(wide.chips.map((chip) => chip.label), ["Spinner", "Sparkle", "Braille", "Pulse", "Dots", "Agent's own"], "all six styles stay");
    assert.deepEqual(wide.chips.map((chip) => chip.checked), [true, false, false, false, false, false], "the stored spinner is the chosen one");
    for (const chip of wide.chips) {
      assert.ok(chip.height <= 36, `${chip.label} is a one-line chip (${chip.height}px)`);
      assert.ok(chip.box.width >= 80, `${chip.label} is still a comfortable target (${chip.box.width}px wide)`);
      assert.equal(chip.clipped, false, `${chip.label}'s label is not clipped`);
      assert.ok(contrast(chip.ink!, chip.background!) >= 4.5, `${chip.label} reads on its chip (${chip.ink} on ${chip.background})`);
    }
    // #111's fix, on the new chips: the mark is drawn in ink that reads on the
    // surface the chip actually paints, in both themes.
    assert.ok(wide.previewInk.length > 0, "a chip draws its mark");
    for (const ink of wide.previewInk) assert.ok(contrast(ink, wide.previewBackground!) >= 4.5, `the mark reads on its chip (${ink} on ${wide.previewBackground})`);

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

    // A one-line helper, not a paragraph, and headings that read.
    assert.match(wide.shownHint ?? "", /A small rotating ring\./, "the chosen style's line is shown under the chips");
    assert.ok(contrast(wide.headingInk!, wide.dialogBackground!) >= 4.5, "a group heading reads on the dialog");
    assert.ok(contrast(wide.noteInk!, wide.dialogBackground!) >= 4.5, "so does the saving line");

    // The narrow pane Orca hands the panel: still two chips per row, three rows,
    // and the same rows and controls, unsqueezed.
    await page.setViewport(320, 1400);
    await sleep(400);
    const narrow = await opened(page);
    await shot(page, "settings-light-320");
    assert.ok(narrow.width <= 300, `the dialog is the pane's width (${narrow.width}px)`);
    assert.equal(narrow.chipRows, 3, "at 320 the six chips take three rows");
    assert.ok(narrow.height <= 1100, `and the screen still fits the pane's scroll (${narrow.height}px)`);
    assert.equal(narrow.overflowX, 0, "nothing overflows sideways at 320");
    for (const chip of narrow.chips) {
      assert.equal(chip.clipped, false, `${chip.label} still is not clipped at 320`);
      assert.ok(chip.box.right <= narrow.width + 1, `${chip.label} stays inside the card at 320`);
    }
    for (const row of narrow.rows) {
      assert.ok(row.dot!.right <= row.box.right + 1, `${row.label}'s control stays inside its row at 320`);
      assert.equal(row.clipped, false, `${row.label} still is not clipped at 320`);
    }

    // Dark: the same screen, and the marks keep their contrast.
    await page.setViewport(430, 1400, 1);
    await page.evaluate('document.documentElement.dataset.theme = "dark"; true');
    await sleep(400);
    const dark = await opened(page);
    await shot(page, "settings-dark-430");
    assert.equal(dark.chipRows, 2, "the chips keep their two rows in the dark theme");
    assert.equal(dark.overflowX, 0, "and nothing overflows");
    for (const chip of dark.chips) {
      assert.ok(contrast(chip.ink!, chip.background!) >= 4.5, `${chip.label} reads in the dark theme (${chip.ink} on ${chip.background})`);
    }
    for (const ink of dark.previewInk) assert.ok(contrast(ink, dark.previewBackground!) >= 4.5, `the dark mark reads on its chip (${ink} on ${dark.previewBackground})`);
    assert.ok(contrast(dark.headingInk!, dark.dialogBackground!) >= 4.5, "and the headings read in the dark theme");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Compact Settings: the controls are the same radio groups they were, so the keyboard still
// moves the choice, saves at once, and the shown helper line follows it.
test("the compact working indicator keeps its keyboard and its immediate save", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress settings keyboard checks", signal: t.signal }, async (page) => {
    await opened(page);
    await page.evaluate(`(() => {
      const chip = [...document.querySelectorAll('[data-orca-radio-chip]')].find((node) => node.getAttribute('aria-checked') === 'true');
      chip.focus();
      return true;
    })()`);
    const before = await page.evaluate<string | null>('document.activeElement && document.activeElement.getAttribute("aria-label")');
    assert.equal(before, "Spinner", "the chosen chip takes the focus");

    await page.press("ArrowRight");
    await page.waitFor(
      () => page.evaluate<string | null>('document.activeElement && document.activeElement.getAttribute("aria-label")'),
      (label) => label === "Sparkle",
      "the arrow key to move the focus to the next chip",
    );
    const after = await page.waitFor(
      () => page.evaluate<{ checked: string | null; hint: string | null; saved: unknown }>(`(() => {
        const checked = document.querySelector('[data-orca-radio-chip][aria-checked="true"]');
        return {
          checked: checked && checked.getAttribute('aria-label'),
          hint: (document.querySelector('[data-testid="settings-indicator-hint"]') || {}).textContent,
          saved: (globalThis.__settingsWrites || []).filter(([key]) => key === 'display.workingIndicator').at(-1),
        };
      })()`),
      (state) => state.checked === "Sparkle" && state.saved !== undefined,
      "the arrow key to pick and save the next chip",
      8_000,
    );
    assert.equal(after.checked, "Sparkle", "the keyboard picks the style it lands on");
    assert.match(after.hint ?? "", /One glyph cycling/, "the shown helper follows the keyboard choice");
    assert.deepEqual(after.saved, ["display.workingIndicator", "sparkle"], "and it saves at once, to Orca's own setting");
  });
  if (!ran) return t.skip("no Chrome installed");
});

// Compact Settings: a setup that needs repairing keeps its helpful action, now as a small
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
