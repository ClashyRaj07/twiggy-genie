import express from "express";
import type { Database } from "./db/client.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requireUser } from "./middleware/require-user.js";
import { authRoutes, sessionRoutes } from "./modules/auth/auth.routes.js";
import { cartRoutes } from "./modules/cart/cart.routes.js";
import { catalogRoutes } from "./modules/catalog/catalog.routes.js";
import { ordersRoutes } from "./modules/orders/orders.routes.js";
import { usersRoutes } from "./modules/users/users.routes.js";

export type AppDependencies = { db: Database; jwtSecret: string };

// Builds the Commerce API around the given database, so tests can run it on an in-memory Postgres.
export function createApp(dependencies: AppDependencies) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "commerce-api" });
  });

  // Public: sign-up, login and the eval token. Everything else under /api needs a token, including any route added
  // later, so a new endpoint cannot be left open by mistake.
  app.use("/api", authRoutes(dependencies));
  app.use(
    "/api",
    requireUser(dependencies.db, dependencies.jwtSecret),
    sessionRoutes(dependencies),
    usersRoutes(dependencies),
    catalogRoutes(dependencies),
    cartRoutes(dependencies),
    ordersRoutes(dependencies),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
