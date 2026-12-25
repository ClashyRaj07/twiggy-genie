import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./testing/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

describe("Commerce API", () => {
  it("reports its health", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "commerce-api" });
  });

  it("answers unknown routes with a JSON 404", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: [], city: "Pune" });
    const res = await app.request("/api/nowhere", { token });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "No route for GET /api/nowhere" } });
  });

  it("keeps everything except sign-up, login and the eval token behind a token", async () => {
    for (const path of ["/api/auth/session", "/api/users/me", "/api/restaurants", "/api/cart", "/api/orders"]) {
      expect((await app.request(path)).status, path).toBe(401);
    }
    // Secure by default: a path that does not exist is refused before it is looked up.
    expect((await app.request("/api/nowhere")).status).toBe(401);
  });

  it("rejects a malformed JSON body with a 400", async () => {
    const res = await fetch(`${app.baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "invalid_request" } });
  });
});
