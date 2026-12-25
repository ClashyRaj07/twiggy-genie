import { eq } from "drizzle-orm";
import type { Request, RequestHandler, Response } from "express";
import type { Database } from "../db/client.js";
import { type User, users } from "../db/schema.js";
import { AppError } from "../errors.js";
import { verifyToken } from "../modules/auth/tokens.js";

export const SESSION_COOKIE = "twiggy_session";

// Accepts a bearer token (MCP clients, eval users) or the web session cookie, and loads the user it names.
export function requireUser(db: Database, jwtSecret: string): RequestHandler {
  return async (req, res, next) => {
    const token = bearerToken(req) ?? cookieValue(req, SESSION_COOKIE);
    if (!token) throw new AppError(401, "unauthorized", "Sign in, or send a bearer token.");

    const claims = await verifyToken(jwtSecret, token);
    const [user] = claims ? await db.select().from(users).where(eq(users.id, claims.userId)) : [];
    // Logging out bumps the user's token version, so every token issued before it stops working.
    if (!claims || !user || user.tokenVersion !== claims.version) {
      throw new AppError(401, "unauthorized", "The token is invalid, expired or revoked.");
    }

    res.locals.user = user;
    next();
  };
}

export function currentUser(res: Response): User {
  const user = res.locals.user as User | undefined;
  if (!user) throw new AppError(401, "unauthorized", "Sign in, or send a bearer token.");
  return user;
}

function bearerToken(req: Request): string | undefined {
  return req.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
}

function cookieValue(req: Request, name: string): string | undefined {
  for (const part of req.get("cookie")?.split(";") ?? []) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return undefined;
}
