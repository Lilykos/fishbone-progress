import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { PLUGIN_ID } from "../shared/plugin-id.ts";
import { progressTools } from "./mcp-tools.ts";

// The SDK handles framing, protocol negotiation and schema validation. Keep
// stdout exclusive to MCP, including when a CLI command reports a usage error.
export function runMcp(version: string, run: (args: string[], write: (line: string) => void) => Promise<number>) {
  serveStdio(() => {
    const server = new McpServer({ name: PLUGIN_ID, version }, { capabilities: { tools: {} } });
    for (const { name, description, inputSchema, toArgs } of progressTools) {
      server.registerTool(name, { description, inputSchema }, async (input: unknown) => {
        const lines: string[] = [];
        const code = await run(toArgs(input), (line) => lines.push(line));
        return { content: [{ type: "text" as const, text: lines.join("\n") }], isError: code !== 0 };
      });
    }
    return server;
  });
}
