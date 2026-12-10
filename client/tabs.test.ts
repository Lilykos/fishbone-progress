import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));

// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
type Element = { type: unknown; props: Record<string, any> };
type Id = "write-up" | "timeline" | "activity" | "questions" | "deliverables";

const ids: Id[] = ["write-up", "timeline", "activity", "questions", "deliverables"];
// Where each tab lands on a 390pt phone: about 420pt of tabs in a 340pt sheet.
const spans: Record<Id, { x: number; width: number }> = {
  "write-up": { x: 0, width: 62 },
  timeline: { x: 78, width: 78 },
  activity: { x: 172, width: 70 },
  questions: { x: 258, width: 86 },
  deliverables: { x: 360, width: 96 },
};

function strip(overflow: "wrap" | "fit" | "scroll" | undefined, selected: Id) {
  let slots: unknown[] = [];
  let cursor = 0;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useEffect() {},
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? initial() : initial;
        return [
          slots[slot],
          (value: unknown) => {
            slots[slot] = value;
          },
        ];
      },
      useRef(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: initial };
        return slots[slot];
      },
    },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView" },
    "@getpaseo/plugin/client/ui": { Icon: "Icon" },
  });
  const { TabStrip } = h.load("client/tabs.tsx");
  const chosen: Id[] = [];
  const scrolledTo: number[] = [];
  const animated: boolean[] = [];
  const render = (shown: Id[] = ids, mode = overflow) => {
    cursor = 0;
    const outer: Element = TabStrip({
      colors: { border: "#333", accent: "#55f", foreground: "#fff", foregroundMuted: "#999", surface0: "#000000", surface2: "#222" },
      tabs: shown.map((id) => ({ id, label: id, icon: "Dot", count: 2 })),
      selected,
      onSelect: (id: Id) => chosen.push(id),
      overflow: mode,
      idBase: "history",
    });
    // A scrolling row is its scroll view plus the edge fades laid over it.
    const [root, before, after]: Array<Element | null> = outer.props.children?.[0]?.type === "ScrollView" ? outer.props.children : [outer, null, null];
    if (root!.props.ref)
      root!.props.ref.current = {
        scrollTo: ({ x, animated: moving }: { x: number; animated: boolean }) => {
          scrolledTo.push(Math.round(x));
          animated.push(moving);
        },
      };
    const tabs: Element[] = root!.props.children;
    const tab = (id: Id) => tabs.find((element) => element.props.entry.id === id)!;
    return {
      root: root!,
      fades: { before: Boolean(before), after: Boolean(after) },
      more: () => after!.props.onPress(),
      back: () => before!.props.onPress(),
      tab,
      layOut: (id: Id, layout = spans[id]) => tab(id).props.onLayout({ nativeEvent: { layout } }),
    };
  };
  return { render, chosen, scrolledTo, animated };
}

test("on a phone the ticket tabs stay in one row that scrolls sideways", () => {
  const { root, tab } = strip("scroll", "write-up").render();
  assert.equal(root.type, "ScrollView");
  assert.equal(root.props.horizontal, true);
  assert.equal(root.props.contentContainerStyle.flexDirection, "row");
  assert.equal(root.props.contentContainerStyle.flexWrap, undefined, "never wraps onto a second line");
  assert.equal(tab("deliverables").props.entry.icon, null, "no icons, so less of the row is hidden");
});

test("pressing a tab past the edge scrolls it into view", () => {
  const s = strip("scroll", "write-up");
  const view = s.render();
  ids.forEach((id) => view.layOut(id));
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  assert.deepEqual(s.scrolledTo, [0], "the first tab is already in view");
  view.tab("deliverables").props.onPress();
  assert.deepEqual(s.chosen, ["deliverables"]);
  assert.equal(s.scrolledTo.at(-1), 238, "centered as far as the row goes");
  assert.ok(s.scrolledTo.at(-1)! + 340 >= spans.deliverables.x + spans.deliverables.width, "Deliverables fully visible");
});

test("a tab chosen earlier is scrolled into view when the dialog opens", () => {
  const s = strip("scroll", "deliverables");
  const view = s.render();
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  ids.forEach((id) => view.layOut(id));
  assert.equal(s.scrolledTo.at(-1), 238);
});

test("the edges fade where tabs are scrolled out of sight", () => {
  const s = strip("scroll", "write-up");
  let view = s.render();
  assert.deepEqual(view.fades, { before: false, after: false }, "nothing measured yet");
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  view.root.props.onContentSizeChange(456, 34);
  view = s.render();
  assert.deepEqual(view.fades, { before: false, after: true }, "Deliverables waits past the right edge");
  view.root.props.onScroll({ nativeEvent: { contentOffset: { x: 116 } } });
  assert.deepEqual(s.render().fades, { before: true, after: false }, "scrolled to the end");
  view.root.props.onScroll({ nativeEvent: { contentOffset: { x: 50 } } });
  view = s.render();
  assert.deepEqual(view.fades, { before: true, after: true });
  view.more();
  assert.equal(s.scrolledTo.at(-1), 116, "the right chevron pages to the end");
  view.back();
  assert.equal(s.scrolledTo.at(-1), 0, "the left chevron pages back to the start");
});

// Owner report: the Tasks filter tabs lost their icons for good. One early, narrow
// layout wrapped the row, and the dropped icons never came back once there was room.
test("tabs that dropped their icons try them again when the row gets wider", () => {
  const s = strip("fit", "write-up");
  let view = s.render();
  view.root.props.onLayout({ nativeEvent: { layout: { height: 64, width: 300 } } });
  view = s.render();
  assert.equal(view.tab("deliverables").props.entry.icon, null, "wrapped at 300: icons dropped");
  view.root.props.onLayout({ nativeEvent: { layout: { height: 32, width: 300 } } });
  view = s.render();
  assert.equal(view.tab("deliverables").props.entry.icon, null, "the same width keeps them off, so it cannot flap");
  view.root.props.onLayout({ nativeEvent: { layout: { height: 32, width: 640 } } });
  view = s.render();
  assert.equal(view.tab("deliverables").props.entry.icon, "Dot", "a wider row tries the icons again");
});

test("on desktop the tabs keep wrapping, dropping their icons first", () => {
  const s = strip("fit", "write-up");
  let view = s.render();
  assert.equal(view.root.type, "View");
  assert.equal(view.root.props.style[0].flexWrap, "wrap");
  assert.equal(view.tab("deliverables").props.entry.icon, "Dot");
  view.root.props.onLayout({ nativeEvent: { layout: { height: 64 } } });
  view = s.render();
  assert.equal(view.tab("deliverables").props.entry.icon, null);
  view.tab("timeline").props.onPress();
  assert.deepEqual(s.scrolledTo, [], "nothing to scroll");
});

test("a tab that shows up mid-run before the chosen one doesn't throw off where tabs scroll to", () => {
  const s = strip("scroll", "write-up");
  const early = ids.filter((id) => id !== "activity");
  let view = s.render(early);
  // Before Activity shows up, Questions and Deliverables sit 86pt further left.
  early.forEach((id) => view.layOut(id, id === "questions" || id === "deliverables" ? { ...spans[id], x: spans[id].x - 86 } : spans[id]));
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  // Activity lays out; its neighbours keep their size, so they never report the move.
  view = s.render();
  view.layOut("activity");
  view.tab("deliverables").props.onPress();
  assert.equal(s.scrolledTo.at(-1), 238, "centred on where Deliverables is now");
});

test("a reopened ticket jumps to its saved tab, and later updates leave the row where the user scrolled it", () => {
  const s = strip("scroll", "deliverables");
  let view = s.render();
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  ids.forEach((id) => view.layOut(id));
  assert.deepEqual(s.scrolledTo, [238]);
  assert.deepEqual(s.animated, [false], "the first scroll jumps, even before reduce motion is known");
  view.root.props.onScroll({ nativeEvent: { contentOffset: { x: 0 } } });
  view = s.render();
  view.layOut("deliverables", { ...spans.deliverables, width: 104 });
  view.root.props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  assert.deepEqual(s.scrolledTo, [238], "a new count or a resize doesn't snap the row back");
  view.tab("timeline").props.onPress();
  assert.deepEqual(s.animated, [false, true], "a tapped tab glides into place");
});

test("a row that stops and starts scrolling again starts from the left edge", () => {
  const s = strip("scroll", "write-up");
  let view = s.render();
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  view.root.props.onContentSizeChange(456, 34);
  view.root.props.onScroll({ nativeEvent: { contentOffset: { x: 116 } } });
  assert.deepEqual(s.render().fades, { before: true, after: false });
  s.render(ids, "fit");
  view = s.render();
  assert.deepEqual(view.fades, { before: false, after: false }, "no fades left over from the old row");
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  view.root.props.onContentSizeChange(456, 34);
  assert.deepEqual(s.render().fades, { before: false, after: true }, "the new row starts at the left");
});

test("the left chevron never pages past the start of a row that shrank", () => {
  const s = strip("scroll", "write-up");
  let view = s.render();
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  view.root.props.onContentSizeChange(456, 34);
  view.root.props.onScroll({ nativeEvent: { contentOffset: { x: 116 } } });
  view = s.render();
  view.root.props.onContentSizeChange(300, 34);
  view.back();
  assert.equal(s.scrolledTo.at(-1), 0);
});

// W3C APG's tabs pattern (#59): one tab stop, arrow keys move focus and the
// selection together, and each tab names the panel it controls.
test("the tablist is one tab stop, and arrow, Home and End move focus with the choice", () => {
  const s = strip("fit", "write-up");
  const view = s.render();
  assert.equal(view.root.props.accessibilityRole, "tablist");
  const selected = view.tab("write-up");
  assert.equal(selected.props.tabIndex, 0, "the chosen tab is the only tab stop");
  assert.equal(selected.props.selected, true);
  assert.equal(selected.props.tabId, "history-tab-write-up");
  assert.equal(selected.props.panelId, "history-panel", "the tab names the panel it controls");
  assert.equal(view.tab("timeline").props.tabIndex, -1, "other tabs are reachable by arrow, not Tab");
  assert.equal(view.tab("timeline").props.selected, false);

  const focused: string[] = [];
  ids.forEach((id) => view.tab(id).props.tabRef({ focus: () => focused.push(id) }));
  const press = (id: Id, key: string) => {
    let prevented = false;
    view.tab(id).props.onKeyDown({ key, preventDefault: () => void (prevented = true) });
    return prevented;
  };

  assert.equal(press("write-up", "ArrowRight"), true);
  assert.deepEqual(s.chosen.at(-1), "timeline", "Right chooses the next tab");
  assert.equal(focused.at(-1), "timeline", "and moves focus to it");
  press("write-up", "End");
  assert.equal(s.chosen.at(-1), "deliverables", "End chooses the last tab");
  press("write-up", "ArrowLeft");
  assert.equal(s.chosen.at(-1), "deliverables", "Left from the first wraps to the last");
  press("write-up", "ArrowRight");
  press("write-up", "Home");
  assert.equal(s.chosen.at(-1), "write-up", "Home returns to the first tab");
  assert.equal(focused.at(-1), "write-up");
  assert.equal(press("write-up", "Enter"), false, "other keys are left to the press handler");
});

test("a scrolling tab row still moves focus with the arrow keys", () => {
  const s = strip("scroll", "write-up");
  const view = s.render();
  ids.forEach((id) => view.layOut(id));
  view.root.props.onLayout({ nativeEvent: { layout: { width: 340 } } });
  const focused: string[] = [];
  ids.forEach((id) => view.tab(id).props.tabRef({ focus: () => focused.push(id) }));
  // Left from the first tab wraps to Deliverables, which sits past the edge.
  view.tab("write-up").props.onKeyDown({ key: "ArrowLeft", preventDefault() {} });
  assert.deepEqual(s.chosen, ["deliverables"]);
  assert.deepEqual(focused, ["deliverables"]);
  assert.equal(s.scrolledTo.at(-1), 238, "the row scrolls its new tab into view");
});

test("a tab's selected underline can take its own state color while unselected tabs stay neutral", () => {
  const h = clientHarness(directory);
  const { tabRuleColor } = h.load("client/tabs.tsx");
  const colors = { border: "#333", accent: "#55f", foreground: "#fff", foregroundMuted: "#999", surface0: "#000", surface2: "#222" };
  const done = { id: "done", label: "Done", count: 2, accent: "#15803d" };
  const plainTab = { id: "working", label: "Working", count: 1 };
  assert.equal(tabRuleColor(colors, done, true), "#15803d", "the chosen tab's rule is its state color");
  assert.equal(tabRuleColor(colors, plainTab, true), "#55f", "without one it keeps the theme accent");
  assert.equal(tabRuleColor(colors, done, false), "transparent", "an unselected tab stays neutral");
  assert.equal(tabRuleColor(colors, done, false, true), "#333", "hover and press stay neutral too");
  // #93: the chosen tab's icon takes that same color, so the filter tabs' marks
  // read their state beside the underline.
  const { tabIconColor } = h.load("client/tabs.tsx");
  assert.equal(tabIconColor(colors, done, true), "#15803d", "the chosen tab's icon is its state color");
  assert.equal(tabIconColor(colors, plainTab, true), "#55f", "with none, the theme accent");
  assert.equal(tabIconColor(colors, done, false), "#999", "unselected icons stay muted, like their labels");

  // The strip passes an entry's color through to its underline.
  let slots: unknown[] = [];
  let cursor = 0;
  const stripHarness = clientHarness(directory, {
    react: {
      ...React,
      useEffect() {},
      useState(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === "function" ? initial() : initial;
        return [slots[slot], (value: unknown) => void (slots[slot] = value)];
      },
      useRef(initial: unknown) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = { current: initial };
        return slots[slot];
      },
    },
    "react-native": { Platform: { OS: "web" }, View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView" },
    "@getpaseo/plugin/client/ui": { Icon: "Icon" },
  });
  const { TabStrip } = stripHarness.load("client/tabs.tsx");
  cursor = 0;
  const tree: Element = TabStrip({ colors, tabs: [done, plainTab], selected: "done", onSelect: () => {}, overflow: "fit", idBase: "story" });
  const tabs: Element[] = tree.props.children;
  assert.equal(tabs[0]!.props.entry.accent, "#15803d", "the entry keeps the color the underline draws");
  assert.equal(tabs[1]!.props.entry.accent, undefined, "a neutral tab has none");
});

test("a tab panel is labelled by the chosen tab and carries the matching id", () => {
  const h = clientHarness(directory, {
    "react-native": { Platform: { OS: "web" }, View: "View" },
  });
  const { TabPanel } = h.load("client/tabs.tsx");
  const panel: Element = TabPanel({ idBase: "history", selected: "timeline", children: "Body" });
  assert.equal(panel.props.role, "tabpanel");
  assert.equal(panel.props.id, "history-panel");
  assert.equal(panel.props["aria-labelledby"], "history-tab-timeline", "the panel is named by its tab");
  assert.equal(panel.props.children, "Body");
});
