import { env } from "./config/env.js";
import { createApp } from "./create-app.js";
import { createDatabase } from "./db/client.js";

const app = createApp({ db: createDatabase(env.DATABASE_URL), jwtSecret: env.JWT_SECRET });

export default app;

// Vercel imports the app; running this file directly (pnpm dev) starts a local server.
if (import.meta.main) {
  app.listen(env.PORT, () => {
    console.log(`Commerce API listening on http://localhost:${env.PORT}`);
  });
}
