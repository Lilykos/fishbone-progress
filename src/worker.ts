// The Orca plugin worker: runs upstream's index.server.ts through the adapter.
import { createServerContext, type OrcaServerApi, type PluginCleanup } from "@getpaseo/plugin/server";
import contribute from "../index.server.ts";

let stop: PluginCleanup | void;

export default function activate(orca: OrcaServerApi): void {
  stop = contribute(createServerContext(orca));
}

export async function deactivate(): Promise<void> {
  await stop?.();
}
