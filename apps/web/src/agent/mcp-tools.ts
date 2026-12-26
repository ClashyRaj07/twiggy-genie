import { MultiServerMCPClient } from "@langchain/mcp-adapters";

// The 8 Twiggy tools over MCP, authenticated as the signed-in user. Genie reaches carts and orders only this way,
// exactly like an external assistant, so every rule the MCP server enforces applies to Genie too.
export async function connectTwiggyTools(mcpServerUrl: string, token: string) {
  const client = new MultiServerMCPClient({
    prefixToolNameWithServerName: false,
    mcpServers: {
      twiggy: { transport: "http", url: `${mcpServerUrl}/mcp`, headers: { Authorization: `Bearer ${token}` } },
    },
  });
  return { tools: await client.getTools(), close: () => client.close() };
}
