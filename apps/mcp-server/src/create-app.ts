import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import express from "express";
import { requireBearerToken } from "./auth.js";
import { commerceApi } from "./commerce-api.js";
import { createTwiggyServer } from "./tools.js";

export type AppDependencies = { apiUrl: string };

// Builds the MCP server around the Commerce API it forwards to, so tests can point it at a local API.
export function createApp({ apiUrl }: AppDependencies) {
  // Stateless: every request gets a fresh server bound to its caller, so any serverless instance can answer any
  // request. Current-protocol clients get plain JSON; 2025-era clients get a single-event SSE response.
  const mcpHandler = toNodeHandler(
    createMcpHandler(
      ({ authInfo }) => {
        if (!authInfo) throw new Error("An MCP request reached the handler without a verified token");
        return createTwiggyServer(commerceApi(apiUrl, authInfo.token));
      },
      { responseMode: "json" },
    ),
  );

  const app = express();
  app.disable("x-powered-by");

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "mcp-server" });
  });

  // The SDK reads and validates the request body itself, so there is no express.json() here.
  app.all("/mcp", requireBearerToken(apiUrl), (req, res) => mcpHandler(req, res));

  app.use((req, res) => {
    res.status(404).json({ error: { code: "not_found", message: `No route for ${req.method} ${req.path}` } });
  });

  return app;
}
