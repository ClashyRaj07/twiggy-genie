import type { NextConfig } from "next";
import { z } from "zod";

const baseUrl = z.url().transform((url) => url.replace(/\/+$/, ""));
const env = z.object({ API_URL: baseUrl, MCP_SERVER_URL: baseUrl }).parse(process.env);

const nextConfig: NextConfig = {
  // LangChain's tracing client loads optional Node-only modules (ws) on demand; loading it from node_modules at
  // runtime, instead of bundling it, keeps those lookups working.
  serverExternalPackages: ["langsmith"],
  // The live link serves Genie, the Commerce API and the MCP server from one origin. Fallback rewrites run only
  // when no Genie route matched, so /api/genie/* never leaves this app.
  async rewrites() {
    return {
      fallback: [
        { source: "/api/:path*", destination: `${env.API_URL}/api/:path*` },
        { source: "/mcp", destination: `${env.MCP_SERVER_URL}/mcp` },
      ],
    };
  },
};

export default nextConfig;
