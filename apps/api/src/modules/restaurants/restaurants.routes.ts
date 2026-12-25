import { restaurantSearchSchema } from "@twiggy/shared";
import { Router } from "express";
import { z } from "zod";
import type { AppDependencies } from "../../create-app.js";
import { currentUser, requireUser } from "../../middleware/auth.js";
import { getMenu, searchRestaurants } from "./restaurants.service.js";

const restaurantId = z
  .string()
  .regex(/^r\d{3}$/i, "Restaurant ids look like R001")
  .transform((id) => id.toUpperCase());

export function restaurantsRoutes({ db, jwtSecret }: AppDependencies): Router {
  const router = Router();
  const signedIn = requireUser(db, jwtSecret);

  router.get("/restaurants", signedIn, async (req, res) => {
    res.json(await searchRestaurants(db, currentUser(res), restaurantSearchSchema.parse(req.query)));
  });

  router.get("/restaurants/:id/menu", signedIn, async (req, res) => {
    res.json(await getMenu(db, currentUser(res), restaurantId.parse(req.params.id)));
  });

  return router;
}
