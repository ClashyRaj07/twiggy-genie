import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { evalTokenResponseSchema } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import { createApp } from "../create-app.js";
import { dishes, restaurants } from "../db/schema.js";
import { readCatalogFiles, seedCatalog } from "../modules/catalog/catalog.seed.js";
import { createTestDatabase } from "./test-database.js";

const TEST_JWT_SECRET = "a-test-only-secret-at-least-32-chars";
const datasetDir = fileURLToPath(new URL("../../../../data/twiggy_genie_v1", import.meta.url));

type RequestOptions = { method?: string; json?: unknown; token?: string; cookie?: string };
type CatalogueEntry = { dish: typeof dishes.$inferSelect; restaurant: typeof restaurants.$inferSelect };

// The real Commerce API on a random local port, backed by an in-memory Postgres holding the full catalogue.
export async function startTestApp() {
  const db = await createTestDatabase();
  await seedCatalog(db, await readCatalogFiles(datasetDir));
  const server = createApp({ db, jwtSecret: TEST_JWT_SECRET }).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const request = (path: string, { method = "GET", json, token, cookie }: RequestOptions = {}) => {
    const headers: Record<string, string> = {};
    if (json !== undefined) headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    if (cookie) headers.cookie = cookie;
    return fetch(`${baseUrl}${path}`, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
  };

  // A fresh eval user, created the same way the automated tests create one.
  const evalToken = async (profile: Record<string, unknown>) => {
    const res = await request("/api/eval/token", { method: "POST", json: profile });
    return evalTokenResponseSchema.parse(await res.json()).token;
  };

  // The first catalogue dish that meets a test's conditions, such as "contains peanut, at an open Bengaluru restaurant".
  let catalogue: CatalogueEntry[] | undefined;
  const findDish = async (matches: (entry: CatalogueEntry) => boolean) => {
    catalogue ??= await db
      .select({ dish: dishes, restaurant: restaurants })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .orderBy(dishes.id);
    const entry = catalogue.find(matches);
    if (!entry) throw new Error("No catalogue dish meets the test's conditions");
    return entry;
  };

  const close = () =>
    new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

  return { db, baseUrl, request, evalToken, findDish, close };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
