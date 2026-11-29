// The Progress mark: a black orca with a white keyline, so it holds on any theme,
// and its white belly marking drawn as the check. Drawn from an inline SVG, so the
// panel needs no network and no file beside it.
import React from "react";
import { Image } from "react-native";
import { LOGO_SVG } from "./logo-svg";

const uri = `data:image/svg+xml;utf8,${encodeURIComponent(LOGO_SVG)}`;

export function Logo({ size }: { size: number }) {
  return <Image accessibilityLabel="Progress logo" source={{ uri }} resizeMode="contain" style={{ width: size, height: size, flexShrink: 0 }} />;
}
