import { profileUpdateSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser } from "../../middleware/require-user.js";
import { toProfile, updateProfile } from "./users.service.js";

export function usersRoutes({ db }: AppDependencies): Router {
  const router = Router();

  router.get("/users/me", (_req, res) => {
    res.json(toProfile(currentUser(res)));
  });

  router.patch("/users/me", async (req, res) => {
    const update = profileUpdateSchema.parse(req.body);
    res.json(toProfile(await updateProfile(db, currentUser(res), update)));
  });

  return router;
}
