// The Progress mark: a black orca with a white keyline, so it holds on any theme,
// and its white belly marking drawn as the check. Drawn as an inline SVG, like the
// agent marks: the panel needs no network and no file beside it, and an image from a
// data URI never painted inside Orca's panel.
import React from "react";
import { LOGO_SVG } from "./logo-svg";

export function Logo({ size }: { size: number }) {
  const svg = LOGO_SVG.replace('width="512" height="512"', `width="${size}" height="${size}"`);
  return <div role="img" aria-label="Progress logo" style={{ width: size, height: size, flex: "none", display: "block" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
