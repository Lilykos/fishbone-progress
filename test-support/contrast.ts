// WCAG 2.x contrast, for the panel's small labels (#208). Written from the WCAG
// definitions rather than the panel's own luminance helper, so a check of the
// panel does not depend on the code it checks.

// The relative luminance of a #rgb or #rrggbb colour (WCAG 2.x, section 1.4.3).
export function relativeLuminance(hex: string): number {
  const match = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) throw new Error(`Not a #rgb or #rrggbb colour: ${hex}`);
  const digits = match[1]!.length === 3 ? [...match[1]!].map((digit) => digit + digit).join("") : match[1]!;
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((offset) => {
    const channel = parseInt(digits.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// The contrast ratio of two colours, from 1 (none) to 21 (black on white).
export function contrastRatio(a: string, b: string): number {
  const [light = 0, dark = 0] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// Two #rrggbb colours mixed in sRGB, `share` of the first: what CSS color-mix(in srgb, a share%, b)
// paints, and what a colour at `share` opacity over an opaque surface composites to (#245).
export function mixHex(a: string, b: string, share: number): string {
  const rgb = (hex: string) => {
    const match = hex.trim().match(/^#([0-9a-f]{6})$/i);
    if (!match) throw new Error(`Not a #rrggbb colour: ${hex}`);
    return [0, 2, 4].map((offset) => parseInt(match[1]!.slice(offset, offset + 2), 16));
  };
  const [one, two] = [rgb(a), rgb(b)];
  return `#${one.map((channel, index) => Math.round(channel * share + two[index]! * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}
