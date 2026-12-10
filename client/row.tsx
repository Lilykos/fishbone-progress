import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React, { createContext, useContext, useState } from "react";
import { Pressable, type PressableProps, type ViewStyle } from "react-native";
import type { PanelSurface } from "./ticket-colors";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The theme token a pressable row is painted with in this state, or null when it
// rests transparent and the surface behind it shows through. Each step moves one
// surface up; `onSurface1` rows (dialogs, the popover, the working ticket) start a
// step higher, and a press steps onto the border colour.
//
// A mark inside the row reads this, so its ink follows the background the pointer
// moves it onto (#111 review: a white working ring on a hovered #eeeeee card was
// 1.16:1, and on a pressed #ffffff border colour 1:1).
// Exported for tests.
export function rowTintSurface(state: { hovered: boolean; pressed: boolean }, onSurface1 = false): PanelSurface | null {
  if (onSurface1) return state.pressed ? "border" : state.hovered ? "surface2" : "surface1";
  return state.pressed ? "surface2" : state.hovered ? "surface1" : null;
}

// One instant tint for every pressable row, so rows that look alike respond alike.
export function rowTint(colors: Colors, state: { hovered: boolean; pressed: boolean }, onSurface1 = false): string {
  const surface = rowTintSurface(state, onSurface1);
  return surface ? colors[surface] : "transparent";
}

// What a row paints behind its content right now, or null when it rests
// transparent. Anything inside a row that draws a colour of its own — a working
// mark, most of all — asks this rather than guessing the row's surface. Exported
// so a test can stand a mark on a row's surface without a pointer.
// Exported for tests.
export const RowSurfaceContext = createContext<PanelSurface | null>(null);

export function useRowSurface(): PanelSurface | null {
  return useContext(RowSurfaceContext);
}

// A full-width row that opens something. `resting` is its background at rest.
export function PressableRow({
  colors,
  onSurface1 = false,
  transparentAtRest = true,
  style,
  onPressIn,
  onPressOut,
  children,
  ref,
  ...props
}: Omit<PressableProps, "style" | "children"> & {
  colors: Colors;
  onSurface1?: boolean;
  // Rows on a surface1 background rest transparent; the working ticket rests on surface1.
  transparentAtRest?: boolean;
  style?: ViewStyle;
  children: React.ReactNode;
  // Forwarded so a group of rows can move focus between themselves, as the
  // question options do with their arrows (#150 review).
  ref?: React.Ref<unknown>;
  // react-native's types have no key handler; on the web build, Pressable passes
  // DOM props through, which is how the question options take their arrows.
  onKeyDown?: (event: { key?: string; preventDefault?(): void }) => void;
}) {
  const [hovered, setHovered] = useState(false);
  // Read here rather than from `style`'s render prop, so the tint that is painted
  // and the surface the children read are the same value in the same render.
  const [pressed, setPressed] = useState(false);
  const tint = rowTint(colors, { hovered, pressed }, onSurface1);
  return (
    <Pressable
      {...props}
      ref={ref as never}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[style, { backgroundColor: !hovered && !pressed && transparentAtRest ? "transparent" : tint }]}
    >
      <RowSurfaceContext.Provider value={rowTintSurface({ hovered, pressed }, onSurface1)}>{children}</RowSurfaceContext.Provider>
    </Pressable>
  );
}
