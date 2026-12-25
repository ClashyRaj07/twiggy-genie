import { McpServer } from "@modelcontextprotocol/server";
import type { CommerceApi } from "../commerce-api.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";
import { registerCartTools } from "./tools/cart.tools.js";
import { registerCatalogTools } from "./tools/catalog.tools.js";
import { registerOrderTools } from "./tools/orders.tools.js";

// One fresh server per MCP request, bound to the caller's Commerce API client: the 8 tools, grouped by domain.
export function createMcpServer(api: CommerceApi): McpServer {
  const server = new McpServer({ name: "twiggy", version: "0.1.0" }, { instructions: SERVER_INSTRUCTIONS });
  registerCatalogTools(server, api);
  registerCartTools(server, api);
  registerOrderTools(server, api);
  return server;
}
