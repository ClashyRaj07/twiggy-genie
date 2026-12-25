import { cartItemUpdateSchema, dishIdSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser, requireUser } from "../../middleware/auth.js";
import { getCart, setCartItem } from "./cart.service.js";

export function cartRoutes({ db, jwtSecret }: AppDependencies): Router {
  const router = Router();
  const signedIn = requireUser(db, jwtSecret);

  router.get("/cart", signedIn, async (_req, res) => {
    res.json(await getCart(db, currentUser(res)));
  });

  router.put("/cart/items/:dishId", signedIn, async (req, res) => {
    const dishId = dishIdSchema.parse(req.params.dishId);
    const { quantity } = cartItemUpdateSchema.parse(req.body);
    res.json(await setCartItem(db, currentUser(res), dishId, quantity));
  });

  return router;
}
