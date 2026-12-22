import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { progressTools } from "./mcp-tools.ts";
import { runCli, type CliOptions } from "./cli.ts";

/** Starts the isolated stdio MCP server. All CLI output is captured so stdout remains JSON-RPC only. */
export async function runMcp(options: CliOptions): Promise<void> {
  const server = new McpServer({ name: "fishbone-progress", version: "1.0.7" });
  for (const tool of progressTools) {
    server.tool(tool.name, tool.description, tool.inputSchema.shape, async (input) => {
      const args = tool.toArgs(input as unknown);
      const output: string[] = [];
      const errors: string[] = [];
      const code = await runCli(args, { ...options, out: (line) => output.push(line), err: (line) => errors.push(line) });
      const text = [...output, ...errors].join("\n") || (code ? `Command failed (${code})` : "Done.");
      return { content: [{ type: "text", text }], isError: code !== 0 };
    });
  }
  await server.connect(new StdioServerTransport());
}
