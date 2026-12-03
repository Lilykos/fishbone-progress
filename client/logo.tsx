// The Tidemark mark: an orca whose black/white edge is the waterline, running on past
// its head as the tick; keylines on both halves hold it on any theme. Drawn as an inline SVG, like the
// agent marks: the panel needs no network and no file beside it, and an image from a
// data URI never painted inside Orca's panel.
import React from "react";
import { LOGO_SVG } from "./logo-svg";

export function Logo({ size }: { size: number }) {
  const svg = LOGO_SVG.replace('width="512" height="512"', `width="${size}" height="${size}"`);
  return <div role="img" aria-label="Progress logo" style={{ width: size, height: size, flex: "none", display: "block" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
