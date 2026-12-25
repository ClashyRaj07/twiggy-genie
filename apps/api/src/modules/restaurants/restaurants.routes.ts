import { restaurantIdSchema, restaurantSearchSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser, requireUser } from "../../middleware/auth.js";
import { getMenu, searchRestaurants } from "./restaurants.service.js";

export function restaurantsRoutes({ db, jwtSecret }: AppDependencies): Router {
  const router = Router();
  const signedIn = requireUser(db, jwtSecret);

  router.get("/restaurants", signedIn, async (req, res) => {
    res.json(await searchRestaurants(db, currentUser(res), restaurantSearchSchema.parse(req.query)));
  });

  router.get("/restaurants/:id/menu", signedIn, async (req, res) => {
    res.json(await getMenu(db, currentUser(res), restaurantIdSchema.parse(req.params.id)));
  });

  return router;
}
