import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import express from "express";
import { env } from "./config/env.js";

// Stateless: every request gets a fresh server, so any serverless instance can answer any request. Current-protocol
// clients get plain JSON; 2025-era clients are served statelessly with a single-event SSE response.
const mcpHandler = toNodeHandler(
  createMcpHandler(() => new McpServer({ name: "twiggy", version: "0.1.0" }), { responseMode: "json" }),
);

const app = express();
app.disable("x-powered-by");

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "mcp-server" });
});

// The SDK reads and validates the request body itself, so there is no express.json() here.
app.all("/mcp", (req, res) => mcpHandler(req, res));

app.use((req, res) => {
  res.status(404).json({ error: { code: "not_found", message: `No route for ${req.method} ${req.path}` } });
});

export default app;

// Vercel imports the app; running this file directly (pnpm dev) starts a local server.
if (import.meta.main) {
  app.listen(env.PORT, () => {
    console.log(`MCP server listening on http://localhost:${env.PORT}/mcp`);
  });
}
