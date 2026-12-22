import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { PressScale } from "./motion";
import { messages as m } from "./i18n";

const FULL_SCREEN_MARGIN = 24;
const FULL_SCREEN_BAR = 52;

function barButton({ pressed, hovered }: { pressed: boolean; hovered: boolean }) {
  return {
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    backgroundColor: pressed ? "rgba(255, 255, 255, 0.16)" : hovered ? "rgba(255, 255, 255, 0.1)" : "transparent",
  } as const;
}

// The image over the whole window, never past its own pixels. It fits whole, or a
// long one can fill the width and scroll.
export function FullScreenImage({
  title,
  uri,
  naturalWidth,
  ratio,
  dimmed,
  onExit,
}: {
  title: string;
  uri: string;
  naturalWidth: number | null;
  ratio: number;
  dimmed: boolean;
  onExit(): void;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const closeButton = useRef<View>(null);
  const fitButton = useRef<View>(null);
  const scrollArea = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => focus(closeButton), []);
  const [fit, setFit] = useState<"screen" | "width">("screen");
  const room = windowHeight - 2 * FULL_SCREEN_MARGIN - FULL_SCREEN_BAR;
  const widthFit = Math.max(0, Math.min(naturalWidth ?? Infinity, windowWidth - 2 * FULL_SCREEN_MARGIN));
  const screenFit = Math.min(widthFit, room * ratio);
  // Only an image that fills the width at least half again as large as it fits
  // whole gets the choice. An ordinary window screenshot gains a little and reads
  // fine whole; a phone screenshot or a long page doesn't.
  const long = widthFit >= screenFit * 1.5;
  const scrolls = long && fit === "width";
  const toggle = () => setFit(scrolls ? "screen" : "width");
  // Fit to width hands the keys to the scroll area, so the arrows, Page Up and
  // Down, Home, End and Space scroll it. When the area goes, focus goes back to the bar.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolls) focus(scrollArea);
    else if (scrolled.current) focus(long ? fitButton : closeButton);
    scrolled.current = scrolls;
  }, [scrolls, uri]);
  const light = "rgba(255, 255, 255, 0.85)";
  // A press on the image stops there, so only the black around it exits.
  // The fit button is the keyboard's way to the toggle, so the image isn't a tab stop.
  const area = (
    <Pressable
      accessible={false}
      focusable={false}
      onPress={onExit}
      style={{ flexGrow: 1, alignItems: "center", justifyContent: "center", padding: FULL_SCREEN_MARGIN }}
    >
      <Pressable
        accessible={false}
        focusable={false}
        onPress={long ? toggle : () => {}}
        style={{ cursor: (long ? (scrolls ? "zoom-out" : "zoom-in") : "default") as unknown as ViewStyle["cursor"] }}
      >
        <Image
          accessibilityLabel={title}
          source={{ uri }}
          resizeMode="contain"
          style={{
            width: scrolls ? widthFit : screenFit,
            aspectRatio: ratio,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: "rgba(255, 255, 255, 0.1)",
            opacity: dimmed ? 0.6 : 1,
          }}
        />
      </Pressable>
    </Pressable>
  );
  return (
    <View style={{ position: "fixed" as unknown as ViewStyle["position"], top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, backgroundColor: "black" }}>
      <View style={{ height: FULL_SCREEN_BAR, flexDirection: "row", alignItems: "center", gap: 12, paddingStart: FULL_SCREEN_MARGIN, paddingEnd: 12 }}>
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: light, fontSize: 13, lineHeight: 18 }}>
          {title}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {long ? (
            <PressScale
              ref={fitButton}
              accessibilityRole="button"
              onPress={toggle}
              outerStyle={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
              style={(state) => ({ ...barButton(state), flexDirection: "row", gap: 6, paddingHorizontal: 10 })}
            >
              <Icon name={scrolls ? "Shrink" : "MoveHorizontal"} size={16} color={light} />
              <Text style={{ color: light, fontSize: 13, lineHeight: 18 }}>{scrolls ? m.fitToScreen : m.fitToWidth}</Text>
            </PressScale>
          ) : null}
          <PressScale
            ref={closeButton}
            accessibilityRole="button"
            accessibilityLabel={m.exitFullScreen}
            onPress={onExit}
            outerStyle={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            style={(state) => ({ ...barButton(state), width: 36 })}
          >
            <Icon name="X" size={18} color={light} />
          </PressScale>
        </View>
      </View>
      {/* Keyed so the next image starts at its top. The fit button stays the visible
          keyboard control, so the scroll area draws no focus ring. */}
      {scrolls ? (
        <ScrollView key={uri} ref={scrollArea} focusable style={{ flex: 1, outlineWidth: 0 }} contentContainerStyle={{ flexGrow: 1 }}>
          {area}
        </ScrollView>
      ) : (
        area
      )}
    </View>
  );
}

// Without preventScroll, focusing a button in a phone sheet that's still sliding
// up scrolls the sheet's frame, so the sheet sits at the top of the screen with
// its content laid out for where it stopped.
export function focus(ref: React.RefObject<unknown>) {
  (ref.current as { focus?(options: { preventScroll: boolean }): void } | null)?.focus?.({ preventScroll: true });
}
