import { sessionResponseSchema } from "@twiggy/shared";
import { cookies } from "next/headers";
import { appEnv } from "@/config/env";

export type Session = { token: string; userId: string };

// Set by the Commerce API at login, on Genie's own origin because Genie forwards /api/* to it.
const SESSION_COOKIE = "twiggy_session";

// The signed-in user, checked with the Commerce API, or null when there is no valid session.
export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const res = await fetch(`${appEnv().API_URL}/api/auth/session`, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Checking the session failed with HTTP ${res.status}`);
  return { token, userId: sessionResponseSchema.parse(await res.json()).user_id };
}
