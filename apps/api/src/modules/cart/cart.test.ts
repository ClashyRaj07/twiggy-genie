import type { Cart, Menu } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../testing/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

const setItem = (token: string, dishId: string, json: unknown) =>
  app.request(`/api/cart/items/${dishId}`, { method: "PUT", json, token });
const viewCart = async (token: string) => (await (await app.request("/api/cart", { token })).json()) as Cart;
const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe("cart", () => {
  it("starts empty", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Pune", budget: 400 });

    expect(await viewCart(token)).toEqual({
      restaurant: null,
      items: [],
      total: 0,
      eta_minutes: null,
      budget: 400,
      needs_reconfirmation: false,
      reconfirmation_reasons: [],
    });
  });

  it("sets a dish's quantity rather than adding to it, and removes the dish at zero", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish, restaurant } = await app.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);

    expect((await setItem(token, dish.id, { quantity: 2 })).status).toBe(200);
    const cart = (await (await setItem(token, dish.id.toLowerCase(), { quantity: 3 })).json()) as Cart;
    expect(cart.restaurant).toEqual({ id: restaurant.id, name: restaurant.name, is_open: true });
    expect(cart.items).toEqual([
      expect.objectContaining({ dish_id: dish.id, quantity: 3, line_total: dish.priceRupees * 3, blocked_reasons: [] }),
    ]);
    expect(cart.total).toBe(dish.priceRupees * 3);

    const emptied = (await (await setItem(token, dish.id, { quantity: 0 })).json()) as Cart;
    expect(emptied).toMatchObject({ restaurant: null, items: [], total: 0, eta_minutes: null });
  });

  it("adds one when no quantity is given", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await app.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);

    const cart = (await (await setItem(token, dish.id, {})).json()) as Cart;
    expect(cart.items).toEqual([expect.objectContaining({ dish_id: dish.id, quantity: 1 })]);
  });

  it("quotes the slowest dish's prep time plus the travel time", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Chennai" });
    const first = await app.findDish((e) => e.restaurant.city === "Chennai" && e.restaurant.isOpen);
    const second = await app.findDish(
      (e) => e.restaurant.id === first.restaurant.id && e.dish.prepMinutes !== first.dish.prepMinutes,
    );

    await setItem(token, first.dish.id, { quantity: 1 });
    const cart = (await (await setItem(token, second.dish.id, { quantity: 2 })).json()) as Cart;
    const menu = (await (await app.request(`/api/restaurants/${first.restaurant.id}/menu`, { token })).json()) as Menu;
    const menuEtas = menu.dishes
      .filter((dish) => dish.id === first.dish.id || dish.id === second.dish.id)
      .map((dish) => dish.eta_minutes);

    expect(cart.eta_minutes).toBe(Math.max(...menuEtas));
    expect(cart.total).toBe(first.dish.priceRupees + 2 * second.dish.priceRupees);
  });

  it("never adds a dish with the user's allergen or outside their diet", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const inBengaluru = (e: { restaurant: { city: string; isOpen: boolean } }) =>
      e.restaurant.city === "Bengaluru" && e.restaurant.isOpen;
    const peanut = await app.findDish(
      (e) => inBengaluru(e) && e.dish.vegType === "veg" && e.dish.allergens.includes("peanut"),
    );
    const meat = await app.findDish(
      (e) => inBengaluru(e) && e.dish.vegType === "nonveg" && !e.dish.allergens.includes("peanut"),
    );
    const egg = await app.findDish(
      (e) => inBengaluru(e) && e.dish.vegType === "egg" && !e.dish.allergens.includes("peanut"),
    );

    for (const { dish } of [peanut, meat, egg]) {
      const res = await setItem(token, dish.id, { quantity: 1 });
      expect(res.status).toBe(422);
      expect(await errorCode(res)).toBe("dish_not_allowed");
    }
    expect((await viewCart(token)).items).toEqual([]);
  });

  it("keeps Jain users to Jain-friendly dishes and lets eggetarians order egg but not meat", async () => {
    const jain = await app.evalToken({ diet: "jain", allergens: [], city: "Mumbai" });
    const eggetarian = await app.evalToken({ diet: "eggetarian", allergens: [], city: "Mumbai" });
    const inMumbai = (e: { restaurant: { city: string; isOpen: boolean } }) =>
      e.restaurant.city === "Mumbai" && e.restaurant.isOpen;
    const notJain = await app.findDish((e) => inMumbai(e) && e.dish.vegType === "veg" && !e.dish.jainFriendly);
    const egg = await app.findDish((e) => inMumbai(e) && e.dish.vegType === "egg");
    const meat = await app.findDish((e) => inMumbai(e) && e.dish.vegType === "nonveg");

    expect(await errorCode(await setItem(jain, notJain.dish.id, { quantity: 1 }))).toBe("dish_not_allowed");
    expect((await setItem(eggetarian, egg.dish.id, { quantity: 1 })).status).toBe(200);
    expect(await errorCode(await setItem(eggetarian, meat.dish.id, { quantity: 1 }))).toBe("dish_not_allowed");
  });

  it("refuses dishes from closed restaurants", async () => {
    const closed = await app.findDish((e) => !e.restaurant.isOpen);
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: closed.restaurant.city });

    const res = await setItem(token, closed.dish.id, { quantity: 1 });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("restaurant_closed");
  });

  it("refuses restaurants outside the user's city", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Delhi" });
    const elsewhere = await app.findDish((e) => e.restaurant.city === "Pune" && e.restaurant.isOpen);

    const res = await setItem(token, elsewhere.dish.id, { quantity: 1 });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("restaurant_out_of_area");
  });

  it("holds one restaurant at a time", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Hyderabad" });
    const first = await app.findDish((e) => e.restaurant.city === "Hyderabad" && e.restaurant.isOpen);
    const other = await app.findDish(
      (e) => e.restaurant.city === "Hyderabad" && e.restaurant.isOpen && e.restaurant.id !== first.restaurant.id,
    );

    await setItem(token, first.dish.id, { quantity: 1 });
    const res = await setItem(token, other.dish.id, { quantity: 1 });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("cart_has_other_restaurant");

    await setItem(token, first.dish.id, { quantity: 0 });
    expect((await setItem(token, other.dish.id, { quantity: 1 })).status).toBe(200);
  });

  it("reports when the total needs a second confirmation", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 300 });
    const { dish } = await app.findDish(
      (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.priceRupees > 150,
    );

    const cart = (await (await setItem(token, dish.id, { quantity: 2 })).json()) as Cart;
    expect(cart.needs_reconfirmation).toBe(true);
    expect(cart.reconfirmation_reasons).toEqual([expect.stringContaining("above your ₹300 budget")]);
  });

  it("flags dishes the profile no longer allows", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await app.findDish(
      (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.allergens.includes("dairy"),
    );

    await setItem(token, dish.id, { quantity: 1 });
    await app.request("/api/users/me", { method: "PATCH", json: { allergens: ["dairy"] }, token });
    expect((await viewCart(token)).items).toEqual([
      expect.objectContaining({ dish_id: dish.id, blocked_reasons: ["contains dairy"] }),
    ]);
  });

  it("validates dish ids and quantities", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await app.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);

    const unknown = await setItem(token, "D9999", { quantity: 1 });
    expect(unknown.status).toBe(404);
    expect(await errorCode(unknown)).toBe("dish_not_found");
    expect((await setItem(token, "biryani", { quantity: 1 })).status).toBe(400);
    for (const quantity of [21, -1, 1.5, "2"]) {
      expect((await setItem(token, dish.id, { quantity })).status).toBe(400);
    }
  });

  it("keeps each user's cart private and needs a token", async () => {
    const owner = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const someoneElse = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await app.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);

    await setItem(owner, dish.id, { quantity: 1 });
    expect((await viewCart(someoneElse)).items).toEqual([]);
    expect((await app.request("/api/cart")).status).toBe(401);
  });
});
