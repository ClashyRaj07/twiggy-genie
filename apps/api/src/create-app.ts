import express from "express";
import type { Database } from "./db/client.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { cartRoutes } from "./modules/cart/cart.routes.js";
import { ordersRoutes } from "./modules/orders/orders.routes.js";
import { restaurantsRoutes } from "./modules/restaurants/restaurants.routes.js";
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
  app.use(
    "/api",
    authRoutes(dependencies),
    usersRoutes(dependencies),
    restaurantsRoutes(dependencies),
    cartRoutes(dependencies),
    ordersRoutes(dependencies),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
