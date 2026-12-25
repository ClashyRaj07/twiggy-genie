import { jwtVerify, SignJWT } from "jose";

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
// MCP clients keep a bearer token in their config, so it outlives a browser session.
export const BEARER_TTL_SECONDS = 30 * 24 * 60 * 60;

type TokenSubject = { id: string; tokenVersion: number };
type TokenClaims = { userId: string; version: number };

export function signToken(secret: string, user: TokenSubject, ttlSeconds: number): Promise<string> {
  return new SignJWT({ ver: user.tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

// Null for any token that is malformed, expired or signed with another key.
export async function verifyToken(secret: string, token: string): Promise<TokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.ver !== "number") return null;
    return { userId: payload.sub, version: payload.ver };
  } catch {
    return null;
  }
}
