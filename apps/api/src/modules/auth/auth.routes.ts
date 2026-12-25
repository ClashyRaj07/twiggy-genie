import {
  type EvalTokenResponse,
  evalTokenRequestSchema,
  loginRequestSchema,
  type SessionResponse,
  signupRequestSchema,
} from "@twiggy/shared";
import { type Response, Router } from "express";
import type { AppDependencies } from "../../create-app.js";
import type { User } from "../../db/schema.js";
import { currentUser, SESSION_COOKIE } from "../../middleware/require-user.js";
import { toProfile } from "../users/users.service.js";
import { createEvalUser, login, revokeTokens, signup } from "./auth.service.js";
import { BEARER_TTL_SECONDS, SESSION_TTL_SECONDS, signToken } from "./tokens.js";

// The only endpoints open without a token: they are how a token is obtained.
export function authRoutes({ db, jwtSecret }: AppDependencies): Router {
  const router = Router();

  const startSession = async (res: Response, user: User) => {
    res.cookie(SESSION_COOKIE, await signToken(jwtSecret, user, SESSION_TTL_SECONDS), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS * 1000,
    });
  };

  router.post("/auth/signup", async (req, res) => {
    const user = await signup(db, signupRequestSchema.parse(req.body));
    await startSession(res, user);
    res.status(201).json(toProfile(user));
  });

  router.post("/auth/login", async (req, res) => {
    const user = await login(db, loginRequestSchema.parse(req.body));
    await startSession(res, user);
    res.json(toProfile(user));
  });

  // Required contract: a fresh user with the given profile and a bearer token usable on /mcp.
  router.post("/eval/token", async (req, res) => {
    const user = await createEvalUser(db, evalTokenRequestSchema.parse(req.body));
    const body: EvalTokenResponse = { token: await signToken(jwtSecret, user, BEARER_TTL_SECONDS) };
    res.json(body);
  });

  return router;
}

// Endpoints about the caller's own token; mounted behind requireUser.
export function sessionRoutes({ db }: AppDependencies): Router {
  const router = Router();

  router.post("/auth/logout", async (_req, res) => {
    await revokeTokens(db, currentUser(res).id);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.status(204).end();
  });

  // The MCP server calls this to check a bearer token before it serves a request.
  router.get("/auth/session", (_req, res) => {
    const body: SessionResponse = { user_id: currentUser(res).id };
    res.json(body);
  });

  return router;
}
