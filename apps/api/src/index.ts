import express from "express";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "commerce-api" });
});

app.use(notFoundHandler);
app.use(errorHandler);

export default app;

// Vercel imports the app; running this file directly (pnpm dev) starts a local server.
if (import.meta.main) {
  app.listen(env.PORT, () => {
    console.log(`Commerce API listening on http://localhost:${env.PORT}`);
  });
}
