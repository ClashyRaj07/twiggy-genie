import { restaurantIdSchema, restaurantSearchSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser } from "../../middleware/require-user.js";
import { getMenu, searchRestaurants } from "./catalog.service.js";

export function catalogRoutes({ db }: AppDependencies): Router {
  const router = Router();

  router.get("/restaurants", async (req, res) => {
    res.json(await searchRestaurants(db, currentUser(res), restaurantSearchSchema.parse(req.query)));
  });

  router.get("/restaurants/:id/menu", async (req, res) => {
    res.json(await getMenu(db, currentUser(res), restaurantIdSchema.parse(req.params.id)));
  });

  return router;
}
