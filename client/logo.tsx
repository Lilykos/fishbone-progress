// The fishbone Progress logo (branding/fishbone/logo.svg): the tail tick over the spine
// on its sea-green tile. Drawn as an inline SVG, like the agent marks: the panel needs
// no network and no file beside it, and an image from a data URI never painted inside
// Orca's panel.
import React from "react";
import { LOGO_SVG } from "./logo-svg";

// `decorative` (#302): beside the wordmark in the lockup the logo is aria-hidden, so the
// brand is announced once (by the wordmark, which names the product) instead of twice.
// Standalone it keeps its own image name. Either way the svg inside is hidden from
// assistive tech and keeps no <title> (a title would show as a tooltip), like the
// wordmark's. The width/height replacement matches each attribute on its own, so an
// attribute re-order in the generated SVG cannot silently leave it drawn at 512px.
export function Logo({ size, decorative = false }: { size: number; decorative?: boolean }) {
  const svg = LOGO_SVG.replace(/<title>[^<]*<\/title>/, "")
    .replace(/\bwidth="512"/, `width="${size}"`)
    .replace(/\bheight="512"/, `height="${size}"`)
    .replace(/<svg\b/, `<svg aria-hidden="true" focusable="false"`);
  const style = { width: size, height: size, flex: "none", display: "block" } as React.CSSProperties;
  return decorative ? (
    <div aria-hidden="true" style={style} dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <div role="img" aria-label="fishbone Progress logo" style={style} dangerouslySetInnerHTML={{ __html: svg }} />
  );
}
