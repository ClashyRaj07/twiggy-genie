import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createApp } from "./create-app.js";
import { readCatalogFiles, seedCatalog } from "./db/seed.js";
import { createTestDatabase } from "./db/test-database.js";

const TEST_JWT_SECRET = "a-test-only-secret-at-least-32-chars";
const datasetDir = fileURLToPath(new URL("../../../data/twiggy_genie_v1", import.meta.url));

type RequestOptions = { method?: string; json?: unknown; token?: string; cookie?: string };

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
    return ((await res.json()) as { token: string }).token;
  };

  const close = () =>
    new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

  return { db, baseUrl, request, evalToken, close };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
