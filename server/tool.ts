// Orca does not provide agent tools; the panel retains this RPC for setup.
export async function handleToolsStatus(): Promise<{ state: "unsupported" }> {
  return { state: "unsupported" };
}
