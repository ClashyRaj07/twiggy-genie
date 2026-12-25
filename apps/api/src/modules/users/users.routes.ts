import { profileUpdateSchema } from "@twiggy/shared";
import { Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import { currentUser, requireUser } from "../../middleware/auth.js";
import { toProfile, updateProfile } from "./users.service.js";

export function usersRoutes({ db, jwtSecret }: AppDependencies): Router {
  const router = Router();
  const signedIn = requireUser(db, jwtSecret);

  router.get("/users/me", signedIn, (_req, res) => {
    res.json(toProfile(currentUser(res)));
  });

  router.patch("/users/me", signedIn, async (req, res) => {
    const update = profileUpdateSchema.parse(req.body);
    res.json(toProfile(await updateProfile(db, currentUser(res), update)));
  });

  return router;
}
