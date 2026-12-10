// The header lockup (owner-approved fishbone wordmark): the logo at 37px and, 10px to its
// right, the wordmark (branding/fishbone/wordmark.svg), "fishbone" thin and faded above
// "Progress" bold, outlined Antonio. The wordmark's viewBox is in logo heights x 100, with
// room below 100 for descenders, so it is drawn at 37 x (viewBox height / 100) px with its
// top on the logo's top: the name's baseline then meets the logo's bottom. Drawn inline like
// the logo (an image from a data URI never painted in Orca's panel). The gear sits at the
// right of the row; the run's title and the workspace's name go on the line below
// (RunIdentity, client/run-identity.tsx).
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import React from "react";
import { View } from "react-native";
import { messages as m } from "./i18n";
import { Logo } from "./logo";
import { WORDMARK_SVG } from "./wordmark-svg";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// 15% smaller than the 48px logo it replaces beside the old title.
// Exported for tests.
export const LOGO_SIZE = 37;
// Exported for tests.
export const LOCKUP_GAP = 10;

// Fail-soft (#302): a formatting change in the generated SVG defaults the size below
// instead of crashing the panel on a non-null match. The fallbacks are the current
// viewBox (225.6 x 109.23), so a miss draws the wordmark at exactly today's size.
const VIEWBOX_FALLBACK = { width: 225.6, height: 109.23 };
const viewBoxMatch = WORDMARK_SVG.match(/viewBox\s*=\s*["']0\s+0\s+([\d.]+)\s+([\d.]+)["']/);
const viewWidth = Number(viewBoxMatch?.[1]) || VIEWBOX_FALLBACK.width;
const viewHeight = Number(viewBoxMatch?.[2]) || VIEWBOX_FALLBACK.height;

// The wordmark's box for a logo of `logoHeight` px.
// Exported for tests.
export function wordmarkSize(logoHeight: number = LOGO_SIZE): { width: number; height: number } {
  const round = (value: number) => Math.round(value * 100) / 100;
  return { width: round((logoHeight * viewWidth) / 100), height: round((logoHeight * viewHeight) / 100) };
}

// One image named fishbone Progress: the svg inside is hidden from assistive tech and keeps
// no <title> (a title would also show as a tooltip), and the image takes no tab stop. The name
// takes the theme's foreground (currentColor) and "fishbone" its muted one (--fb-wm-faded).
// Exported for tests.
export function Wordmark({ colors, logoHeight = LOGO_SIZE }: { colors: Colors; logoHeight?: number }) {
  const { width, height } = wordmarkSize(logoHeight);
  // Strip the svg's own image name attribute by attribute (order-insensitive, #302), then
  // hide the svg itself: the wrapper div is the one image a screen reader hears.
  const svg = WORDMARK_SVG.replace(/<title>[^<]*<\/title>/, "")
    .replace(/\srole="img"/, "")
    .replace(/\saria-label="[^"]*"/, "")
    .replace(/<svg\b/, `<svg width="${width}" height="${height}" aria-hidden="true" focusable="false" style="display:block"`);
  const style = { width, height, flex: "none", display: "block", color: colors.foreground, "--fb-wm-faded": colors.foregroundMuted } as React.CSSProperties;
  return <div role="img" aria-label={m.productName} style={style} dangerouslySetInnerHTML={{ __html: svg }} />;
}

// The header's first row: the logo, the wordmark beside it with their tops aligned, and the
// gear at the right, centred on the logo. With no run drawn the wordmark is the panel's
// heading (`heading`); with a run, the run's title below is. The logo is decorative here
// (#302): the wordmark alone announces the brand, once.
export function BrandLockup({ colors, gear, heading = false }: { colors: Colors; gear?: React.ReactNode; heading?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: LOCKUP_GAP }}>
      <Logo size={LOGO_SIZE} decorative />
      {heading ? (
        <View accessibilityRole="header" style={{ flexShrink: 0 }}>
          <Wordmark colors={colors} />
        </View>
      ) : (
        <Wordmark colors={colors} />
      )}
      {gear ? <View style={{ marginLeft: "auto", height: LOGO_SIZE, justifyContent: "center" }}>{gear}</View> : null}
    </View>
  );
}
