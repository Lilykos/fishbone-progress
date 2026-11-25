// Node module hooks for the Orca adapter's UI tests: transpile .tsx with
// esbuild and resolve react-native to react-native-web, as the panel build does.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

export async function resolve(specifier, context, next) {
  if (specifier === "react-native") return next("react-native-web", context);
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith("file:") && url.endsWith(".tsx") && !url.includes("/node_modules/")) {
    const file = fileURLToPath(url);
    const { code } = await transform(await readFile(file, "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: file, target: "node22" });
    return { format: "module", source: code, shortCircuit: true };
  }
  return next(url, context);
}
