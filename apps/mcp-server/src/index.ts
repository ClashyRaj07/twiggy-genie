import { env } from "./config/env.js";
import { createApp } from "./create-app.js";

const app = createApp({ apiUrl: env.API_URL });

export default app;

// Vercel imports the app; running this file directly (pnpm dev) starts a local server.
if (import.meta.main) {
  app.listen(env.PORT, () => {
    console.log(`MCP server listening on http://localhost:${env.PORT}/mcp`);
  });
}
