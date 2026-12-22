// Orca MCP is declared separately in orca-plugin.json; this legacy RPC remains
// for Paseo session injection and cannot detect an externally connected MCP.
// #309 decision: this handler stays registered in index.server.ts (the
// setup RPC contract upstream declares), but it is the only producer of
// progress.tools.status and it can only ever answer "unsupported" here.
// The Orca panel therefore no longer polls it or branches on the contract's
// "on"/"off" states. Tracing every producer: this handler is the only one,
// and the Orca worker is the only server host in this repo (there is no
// Paseo host runtime here), so no supported host can produce them. The
// registration stays, labelled, for the contract itself and the tests that
// pin it (index-server, e2e, worker) — no in-repo caller asks any more.
export async function handleToolsStatus(): Promise<{ state: "unsupported" }> {
  return { state: "unsupported" };
}
