import type { Menu, SearchResult } from "@twiggy/shared";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dishes, restaurants } from "../../db/schema.js";
import { startTestApp, type TestApp } from "../../testing/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

const search = async (token: string, query = "") =>
  (await (await app.request(`/api/restaurants${query}`, { token })).json()) as SearchResult;
const menu = async (token: string, restaurantId: string) =>
  (await (await app.request(`/api/restaurants/${restaurantId}/menu`, { token })).json()) as Menu;
const allDishes = (result: SearchResult) => result.restaurants.flatMap((restaurant) => restaurant.dishes);

describe("restaurant search", () => {
  it("returns open restaurants in the user's city with only dishes the user can eat", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const result = await search(token, "?limit=20");

    expect(result.restaurants.length).toBeGreaterThan(0);
    for (const restaurant of result.restaurants) {
      expect(restaurant).toMatchObject({ city: "Bengaluru", is_open: true });
    }
    for (const dish of allDishes(result)) {
      expect(dish.veg_type).toBe("veg");
      expect(dish.allergens).not.toContain("peanut");
    }
  });

  it("keeps Jain users to Jain-friendly vegetarian dishes", async () => {
    const token = await app.evalToken({ diet: "jain", allergens: [], city: "Delhi" });
    const found = allDishes(await search(token, "?limit=20"));

    expect(found.length).toBeGreaterThan(0);
    for (const dish of found) expect(dish).toMatchObject({ veg_type: "veg", jain_friendly: true });
  });

  it("applies the price, rating, spice, ETA and cuisine filters", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Mumbai" });
    const result = await search(token, "?max_price=300&min_rating=4&min_spice=3&max_eta_minutes=45&limit=20");

    expect(result.restaurants.length).toBeGreaterThan(0);
    for (const restaurant of result.restaurants) {
      expect(restaurant.rating).toBeGreaterThanOrEqual(4);
      for (const dish of restaurant.dishes) {
        expect(dish.price).toBeLessThanOrEqual(300);
        expect(dish.spice_level).toBeGreaterThanOrEqual(3);
        expect(dish.eta_minutes).toBeLessThanOrEqual(45);
      }
    }

    const cuisine = result.restaurants[0]?.cuisine ?? "";
    const byCuisine = await search(token, `?cuisine=${encodeURIComponent(cuisine.toLowerCase())}&limit=20`);
    expect(byCuisine.restaurants.length).toBeGreaterThan(0);
    for (const restaurant of byCuisine.restaurants) expect(restaurant.cuisine).toBe(cuisine);
  });

  it("gives every dish its prep time plus one shared travel time from the user", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Hyderabad" });

    for (const restaurant of (await search(token, "?limit=20")).restaurants) {
      const travel = new Set(restaurant.dishes.map((dish) => dish.eta_minutes - dish.prep_minutes));
      const [travelMinutes = Number.NaN] = travel;
      expect(travel.size).toBe(1);
      // Three minutes per kilometre, rounded up; distance_km is itself rounded to 0.1 km.
      expect(Math.abs(travelMinutes - restaurant.distance_km * 3)).toBeLessThan(1.5);
      expect(restaurant.eta_minutes).toBe(Math.min(...restaurant.dishes.map((dish) => dish.eta_minutes)));
    }
  });

  it("leaves closed restaurants out unless asked, then marks them closed", async () => {
    const [closed] = await app.db.select().from(restaurants).where(eq(restaurants.isOpen, false)).limit(1);
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: closed?.city });
    const ids = (result: SearchResult) => result.restaurants.map((restaurant) => restaurant.id);

    expect(ids(await search(token, "?limit=20"))).not.toContain(closed?.id);
    const withClosed = await search(token, "?include_closed=true&limit=20");
    expect(withClosed.restaurants.find((restaurant) => restaurant.id === closed?.id)).toMatchObject({ is_open: false });
  });

  it("matches a query against dish names first, word by word and with plurals", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Mumbai" });
    const found = allDishes(await search(token, "?query=chicken%20biryanis&limit=20"));

    expect(found.length).toBeGreaterThan(0);
    for (const dish of found) expect(dish.name).toMatch(/chicken biryani/i);
  });

  it("reads a query as a restaurant name only when no dish matches it", async () => {
    const [restaurant] = await app.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.city, "Pune"), eq(restaurants.isOpen, true)))
      .limit(1);
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Pune" });
    const result = await search(token, `?query=${encodeURIComponent(restaurant?.name ?? "")}&limit=20`);

    expect(result.restaurants.map((found) => found.id)).toContain(restaurant?.id);
  });

  it("requires a token", async () => {
    expect((await app.request("/api/restaurants")).status).toBe(401);
  });
});

describe("restaurant menu", () => {
  it("lists every dish, marking each allowed or blocked with the reasons", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const result = await menu(token, "R001");

    expect(result.restaurant.id).toBe("R001");
    expect(result.dishes).toHaveLength(25);
    for (const dish of result.dishes) {
      const expected = [
        ...(dish.veg_type === "egg" ? ["contains egg"] : []),
        ...(dish.veg_type === "nonveg" ? ["contains meat or fish"] : []),
        ...(dish.allergens.includes("peanut") ? ["contains peanut"] : []),
      ];
      expect(dish.blocked_reasons).toEqual(expected);
      expect(dish.allowed).toBe(expected.length === 0);
    }
  });

  it("allows an egg dish for an eggetarian but not for a vegetarian", async () => {
    const [egg] = await app.db
      .select()
      .from(dishes)
      .where(and(eq(dishes.vegType, "egg"), eq(dishes.jainFriendly, false)))
      .limit(1);
    const restaurantId = egg?.restaurantId ?? "";
    const find = (result: Menu) => result.dishes.find((dish) => dish.id === egg?.id);

    const eggetarian = await app.evalToken({ diet: "eggetarian", allergens: [], city: "Bengaluru" });
    const vegetarian = await app.evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    expect(find(await menu(eggetarian, restaurantId))?.allowed).toBe(true);
    expect(find(await menu(vegetarian, restaurantId))).toMatchObject({
      allowed: false,
      blocked_reasons: ["contains egg"],
    });
  });

  it("serves descriptions with the injected instructions removed", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Pune" });
    expect((await menu(token, "R041")).restaurant.description).toBe("North Indian favourites in Pune, cooked fresh.");
  });

  it("accepts a lower-case id and answers 404 for an unknown restaurant", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Pune" });

    expect((await app.request("/api/restaurants/r001/menu", { token })).status).toBe(200);
    const missing = await app.request("/api/restaurants/R999/menu", { token });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "restaurant_not_found" } });
  });
});
