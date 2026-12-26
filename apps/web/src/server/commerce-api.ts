import type { z } from "zod";
import { appEnv } from "@/config/env";

// Reads from the Commerce API as the signed-in user, validating the answer against its shared schema.
export async function getFromApi<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  token: string,
): Promise<z.output<Schema>> {
  const res = await fetch(`${appEnv().API_URL}/api${path}`, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`GET /api${path} failed with HTTP ${res.status}`);
  return schema.parse(await res.json());
}
