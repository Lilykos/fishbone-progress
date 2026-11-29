// Owner request: one dropdown for the panel. The gear opens a menu of actions and the
// working indicator opens a listbox of styles, both drawn the same way: a button, and
// a list under it. Arrows move between items (wrapping), Home and End jump, Enter
// and Space choose, Escape and an outside press close, and focus goes back to the
// button whenever the list closes.
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { PressScale } from "./motion";
import { raised } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

export type DropdownItem<Value extends string> = {
  value: Value;
  label: string;
  // One muted line under the label.
  hint?: string;
  // A Lucide icon by name, drawn before the label.
  icon?: string;
  // Drawn before the label instead of an icon, e.g. a live preview.
  preview?: ReactNode;
  // A hairline above this item.
  separatorBefore?: boolean;
  // Busy (an action in flight): shown muted and not pressable.
  disabled?: boolean;
};

export type DropdownProps<Value extends string> = {
  colors: Colors;
  // "menu" lists actions; "listbox" lists choices, one of which is `selected`.
  role: "menu" | "listbox";
  items: DropdownItem<Value>[];
  selected?: Value;
  onSelect(value: Value): void;
  // The button's content; `open` says whether the list is showing.
  trigger(open: boolean): ReactNode;
  triggerLabel: string;
  // Which edge of the button the list lines up with.
  align?: "left" | "right";
  // A dropdown that cannot be used right now (a save in flight) keeps its button and never opens.
  disabled?: boolean;
  testID?: string;
};

const ITEM_ROLE = { menu: "menuitem", listbox: "option" } as const;

export function Dropdown<Value extends string>({ colors, role, items, selected, onSelect, trigger, triggerLabel, align = "right", disabled = false, testID }: DropdownProps<Value>) {
  const [open, setOpen] = useState(false);
  const root = useRef<View>(null);
  const button = useRef<View>(null);
  const itemRole = ITEM_ROLE[role];
  const nodes = (): HTMLElement[] => {
    const node = root.current as unknown as HTMLElement | null;
    return node ? [...node.querySelectorAll<HTMLElement>(`[role="${itemRole}"]`)] : [];
  };
  const focusButton = () => (button.current as unknown as HTMLElement | null)?.focus();
  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) focusButton();
  };
  const choose = (value: Value) => {
    close(true);
    onSelect(value);
  };

  // Opening moves focus to the selected option, or the first item, as a menu does.
  useEffect(() => {
    if (!open) return;
    const all = nodes();
    const start = selected === undefined ? 0 : Math.max(0, items.findIndex((item) => item.value === selected));
    all[start]?.focus();
    // Only the open transition moves focus; a re-render must not steal it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // An outside press closes the list, and so does Escape from anywhere on the page.
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const node = root.current as unknown as HTMLElement | null;
      if (node && event.target instanceof Node && !node.contains(event.target)) close(true);
    };
    // Escape closes the list and nothing else: a dialog around the list also listens for
    // Escape on the document, so this one is taken first, on the window, and stops there.
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onListKey = (event: { key: string; preventDefault(): void; target: EventTarget | null }) => {
    const all = nodes();
    const at = all.findIndex((node) => node === document.activeElement);
    const move = (to: number) => {
      event.preventDefault();
      all[(to + all.length) % all.length]?.focus();
    };
    switch (event.key) {
      case "ArrowDown":
        return move(at + 1);
      case "ArrowUp":
        return move(at < 0 ? all.length - 1 : at - 1);
      case "Home":
        return move(0);
      case "End":
        return move(all.length - 1);
      case " ":
      case "Spacebar": {
        // Enter is handled by the item's own press; Space is not, for a menu item.
        const item = items[at];
        if (at < 0 || !item) return;
        event.preventDefault();
        choose(item.value);
        return;
      }
      case "Tab":
        // Tab leaves the list: it closes, and focus moves on from the button.
        return close(true);
      default:
        return;
    }
  };

  return (
          <View ref={root} testID={testID} style={{ position: "relative", alignSelf: "flex-start", zIndex: open ? 30 : 0 }}>
      <PressScale
        ref={button}
        accessibilityRole="button"
        accessibilityLabel={triggerLabel}
        {...({ "aria-haspopup": role, "aria-expanded": open } as object)}
        hitSlop={6}
        disabled={disabled}
        onPress={() => (open ? close(true) : setOpen(true))}
        style={({ pressed, hovered }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 4,
          paddingVertical: 4,
          borderRadius: 6,
          backgroundColor: pressed || open ? colors.border : hovered ? colors.surface2 : "transparent",
        })}
      >
        {trigger(open)}
      </PressScale>
      {open ? (
        <View
          {...({ role, "aria-label": triggerLabel, onKeyDown: onListKey } as object)}
          style={{
            position: "absolute",
            top: "100%",
            marginTop: 4,
            [align]: 0,
            zIndex: 20,
            minWidth: 232,
            maxWidth: 320,
            padding: 4,
            borderRadius: 8,
            backgroundColor: colors.surface1,
            ...raised(colors),
          }}
        >
          {items.map((item) => {
            const isSelected = role === "listbox" && item.value === selected;
            return (
              <React.Fragment key={item.value}>
                {item.separatorBefore ? <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} /> : null}
                <PressScale
                  {...({ accessibilityRole: itemRole, role: itemRole, "aria-selected": role === "listbox" ? isSelected : undefined } as object)}
                  disabled={item.disabled}
                  onPress={() => choose(item.value)}
                  style={({ pressed, hovered }) => ({
                    opacity: item.disabled ? 0.6 : 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    borderRadius: 6,
                    backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
                  })}
                >
                  <View style={{ minWidth: 20, alignItems: "center" }}>
                    {item.preview ?? (item.icon ? <Icon name={item.icon} size={14} color={colors.foregroundMuted} /> : null)}
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: isSelected ? "600" : "500" }}>{item.label}</Text>
                    {item.hint ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{item.hint}</Text> : null}
                  </View>
                  {isSelected ? <Icon name="Check" size={14} color={colors.foreground} /> : null}
                </PressScale>
              </React.Fragment>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
