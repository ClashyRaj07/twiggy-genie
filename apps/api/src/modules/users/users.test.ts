import type { SearchResult } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../testing/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

describe("profile", () => {
  it("returns the signed-in user's profile", async () => {
    const token = await app.evalToken({ diet: "jain", allergens: ["dairy"], city: "Chennai", budget: 400 });
    const res = await app.request("/api/users/me", { token });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ diet: "jain", allergens: ["dairy"], city: "Chennai", budget: 400 });
  });

  it("updates diet, allergens, budget, address and city, and moves the user to the new city", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const update = { diet: "eggetarian", allergens: ["gluten"], budget: 800, city: "Pune", address_line: "FC Road" };
    const res = await app.request("/api/users/me", { method: "PATCH", token, json: update });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject(update);

    // Search now runs from Pune: every result is a short ride away, not a flight from Bengaluru.
    const search = (await (await app.request("/api/restaurants", { token })).json()) as SearchResult;
    expect(search.restaurants.length).toBeGreaterThan(0);
    for (const restaurant of search.restaurants) {
      expect(restaurant.city).toBe("Pune");
      expect(restaurant.distance_km).toBeLessThan(20);
    }
  });

  it("rejects an empty update and a negative budget", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: [], city: "Delhi" });

    expect((await app.request("/api/users/me", { method: "PATCH", token, json: {} })).status).toBe(400);
    expect((await app.request("/api/users/me", { method: "PATCH", token, json: { budget: -5 } })).status).toBe(400);
  });
});
