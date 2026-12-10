import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import type { ViewStyle } from "react-native";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The red, green and blue of a #rgb/#rrggbb or rgb() color, or null when unreadable.
function channels(color: string): number[] | null {
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((d) => d + d) : hex[1]!.match(/../g)!;
    return digits.map((d) => parseInt(d, 16));
  }
  const fn = color.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return fn ? fn.slice(1, 4).map(Number) : null;
}

// Relative luminance, or null when the color is unreadable. Exported so a mark can
// pick the ink that reads on a background rather than guessing light or dark.
export function luminance(color: string): number | null {
  const rgb = channels(color);
  if (!rgb) return null;
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLight(colors: Colors): boolean | null {
  const value = luminance(colors.surface0);
  return value === null ? null : value > 0.4;
}

// A 1px ring just inside an image: pure black or white at 10%, never a tinted gray.
export function imageOutline(colors: Colors): { borderWidth: number; borderColor: string } {
  return { borderWidth: 1, borderColor: isLight(colors) === false ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.1)" };
}

// Depth for cards and bordered buttons: a transparent ring plus lift in light
// themes, one white ring in dark ones. Dividers and state borders stay borders.
export function raised(colors: Colors): ViewStyle {
  const light = isLight(colors);
  if (light === null) return { borderWidth: 1, borderColor: colors.border };
  return {
    boxShadow: light
      ? "0px 0px 0px 1px rgba(0, 0, 0, 0.06), 0px 1px 2px -1px rgba(0, 0, 0, 0.06), 0px 2px 4px 0px rgba(0, 0, 0, 0.04)"
      : "0px 0px 0px 1px rgba(255, 255, 255, 0.08)",
  };
}

// A floating surface's background (#239): the panel's opaque surface0, with surface1 as a
// one-colour gradient layer on top. A floating surface sits over other text, so it must not
// let that text show through a see-through card colour. The layer is a gradient, not a
// backgroundColor, because react-native-web drops a backgroundColor that is a color-mix(),
// the same trick the bar's fills use (progress-bar.ts).
export function opaqueSurface(colors: Colors): ViewStyle & { backgroundImage: string } {
  return { backgroundColor: colors.surface0, backgroundImage: `linear-gradient(${colors.surface1}, ${colors.surface1})` };
}

// A color at low opacity, for a tag's fill: the same hue as its text, never a
// drifting second color. Paseo's own status badges use 12% in light themes and
// 16% in dark ones, where the surface swallows more of it.
export function tint(color: string, colors: Colors): string {
  return withAlpha(color, isLight(colors) ? 0.12 : 0.16) ?? colors.surface2;
}

export function withAlpha(color: string, alpha: number): string | null {
  const rgb = channels(color);
  return rgb ? `rgba(${rgb.join(", ")}, ${alpha})` : null;
}

// A state's colour as the panel draws it on a chip, a stage pill and a stat tile (#245).
// A theme's status colours are fills, picked to read on its buttons, not as small text on
// a tint of themselves: Orca's amber is 1.7:1 on its own tint over white. So the hue is a
// soft wash under the mark (TINT_SHARE of the hue over whatever surface it rests on), a
// faint ring of the same hue (RING_SHARE), and the mark's ink is the hue pulled halfway to
// the theme's foreground (INK_SHARE): dark in a light theme, light in a dark one, so the
// text keeps 4.5:1 in any theme while it still reads as its colour (client/contrast.test.ts).
// Exported for tests.
export const TINT_SHARE = 0.14;
const RING_SHARE = 0.32;
// Exported for tests.
export const INK_SHARE = 0.5;
// The run header's accent wash (#245): this much accent at its top, fading to nothing.
// Exported for tests.
export const WASH_SHARE = 0.06;

const pct = (share: number) => `${Math.round(share * 100)}%`;

// The ink of a state's mark: its hue mixed with the theme's foreground. Wrapped in a var()
// that is never set, so react-native-web keeps it: it drops a colour it cannot parse (a bare
// color-mix()) but passes anything that starts with var(, and the browser then paints the
// fallback.
export function stateInk(hue: string, colors: Colors): string {
  return `var(--fishbone-progress-ink, color-mix(in srgb, ${hue} ${pct(INK_SHARE)}, ${colors.foreground}))`;
}

// The wash under a state's mark, as a background image (react-native-web drops a
// backgroundColor holding color-mix(), the same reason the bar's fills are layers).
export function stateTint(hue: string): { backgroundImage: string } {
  const fill = `color-mix(in srgb, ${hue} ${pct(TINT_SHARE)}, transparent)`;
  return { backgroundImage: `linear-gradient(${fill}, ${fill})` };
}

// The 1px ring around a chip or a tile's square, inside its box so it never changes the
// layout: a shadow, because a border colour holding color-mix() is dropped too.
export function stateRing(hue: string): { boxShadow: string } {
  return { boxShadow: `inset 0px 0px 0px 1px color-mix(in srgb, ${hue} ${pct(RING_SHARE)}, transparent)` };
}

// The run header's surface (#245): the accent at WASH_SHARE at its top, fading to transparent,
// and a divider a step stronger than the border (the border pulled a quarter toward the
// foreground). Both are layers and a shadow, since react-native-web drops a color-mix() colour.
export function headerSurface(colors: Colors): ViewStyle {
  const wash = `color-mix(in srgb, ${colors.accent} ${pct(WASH_SHARE)}, transparent)`;
  return {
    backgroundImage: `linear-gradient(180deg, ${wash}, transparent)`,
    boxShadow: `inset 0px -1px 0px 0px color-mix(in srgb, ${colors.border} 75%, ${colors.foreground})`,
  } as unknown as ViewStyle;
}
