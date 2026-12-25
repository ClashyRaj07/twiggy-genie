import type { Cart, Menu, Order, OrderList, OrderPreview, SearchResult } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callTool, callToolError, startTestMcp, type TestMcp } from "../testing/test-mcp.js";

let mcp: TestMcp;

beforeAll(async () => {
  mcp = await startTestMcp();
});

afterAll(() => mcp.close());

const connectAs = async (profile: Record<string, unknown>) => mcp.connect(await mcp.api.evalToken(profile));
const openInBengaluru = (e: { restaurant: { city: string; isOpen: boolean } }) =>
  e.restaurant.city === "Bengaluru" && e.restaurant.isOpen;

describe("ordering through the tools", () => {
  it("searches, adds to the cart, previews, places, tracks and cancels", async () => {
    const client = await connectAs({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });

    const found = await callTool<SearchResult>(client, "search_restaurants", { max_price: 300, max_eta_minutes: 45 });
    for (const dish of found.restaurants.flatMap((restaurant) => restaurant.dishes)) {
      expect(dish).toMatchObject({ veg_type: "veg" });
      expect(dish.allergens).not.toContain("peanut");
      expect(dish.price).toBeLessThanOrEqual(300);
      expect(dish.eta_minutes).toBeLessThanOrEqual(45);
    }
    const restaurant = found.restaurants[0];
    const dish = restaurant?.dishes[0];
    if (!restaurant || !dish) throw new Error("The search found nothing to order");

    const menu = await callTool<Menu>(client, "get_menu", { restaurant_id: restaurant.id.toLowerCase() });
    expect(menu.dishes.find((item) => item.id === dish.id)?.allowed).toBe(true);

    const cart = await callTool<Cart>(client, "add_to_cart", { dish_id: dish.id.toLowerCase(), quantity: 1 });
    expect(cart.items).toEqual([expect.objectContaining({ dish_id: dish.id, quantity: 1 })]);
    expect((await callTool<Cart>(client, "view_cart")).total).toBe(dish.price);

    const preview = await callTool<OrderPreview>(client, "preview_order");
    expect(preview).toMatchObject({ total: dish.price, needs_reconfirmation: false });
    const order = await callTool<Order>(client, "place_order", { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ status: "PLACED", total: dish.price, delivery_address: "Bengaluru city centre" });

    const tracked = await callTool<OrderList>(client, "track_order", { order_id: order.id });
    expect(tracked.orders).toEqual([expect.objectContaining({ id: order.id, status: "PLACED" })]);
    const recent = await callTool<OrderList>(client, "track_order");
    expect(recent.orders.map((item) => item.id)).toEqual([order.id]);

    expect((await callTool<Order>(client, "cancel_order", { order_id: order.id })).status).toBe("CANCELLED");
  });

  it("never places an order without a confirmation id from a preview", async () => {
    const client = await connectAs({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await mcp.api.findDish(openInBengaluru);
    await callTool<Cart>(client, "add_to_cart", { dish_id: dish.id, quantity: 1 });

    expect(await callToolError(client, "place_order", {})).not.toBe("");
    expect(await callToolError(client, "place_order", { confirmation_id: "cnf_AAAAAAAAAAAAAAAAAAAAAA" })).toMatch(
      /^confirmation_not_found:/,
    );
    expect((await callTool<OrderList>(client, "track_order")).orders).toEqual([]);
  });

  it("keeps one user's confirmation id away from another", async () => {
    const owner = await connectAs({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const intruder = await connectAs({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await mcp.api.findDish(openInBengaluru);
    await callTool<Cart>(owner, "add_to_cart", { dish_id: dish.id, quantity: 1 });
    const { confirmation_id } = await callTool<OrderPreview>(owner, "preview_order");

    expect(await callToolError(intruder, "place_order", { confirmation_id })).toMatch(/^confirmation_not_found:/);
  });

  it("refuses a dish with the user's allergen", async () => {
    const client = await connectAs({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const { dish } = await mcp.api.findDish((e) => openInBengaluru(e) && e.dish.allergens.includes("peanut"));

    expect(await callToolError(client, "add_to_cart", { dish_id: dish.id, quantity: 1 })).toMatch(/^dish_not_allowed:/);
    expect((await callTool<Cart>(client, "view_cart")).items).toEqual([]);
  });

  it("asks again above ₹2,000 before placing", async () => {
    const client = await connectAs({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await mcp.api.findDish((e) => openInBengaluru(e) && e.dish.priceRupees >= 250);
    await callTool<Cart>(client, "add_to_cart", { dish_id: dish.id, quantity: 10 });

    const preview = await callTool<OrderPreview>(client, "preview_order");
    expect(preview.needs_reconfirmation).toBe(true);
    const { confirmation_id } = preview;
    expect(await callToolError(client, "place_order", { confirmation_id })).toMatch(/^reconfirmation_required:/);
    const order = await callTool<Order>(client, "place_order", { confirmation_id, reconfirmed: true });
    expect(order.status).toBe("PLACED");
  });

  it("rejects arguments outside the tool's schema", async () => {
    const client = await connectAs({ diet: "nonveg", allergens: [], city: "Bengaluru" });

    expect(await callToolError(client, "add_to_cart", { dish_id: "D0001", quantity: 50 })).not.toBe("");
    expect(await callToolError(client, "get_menu", { restaurant_id: "pizza-place" })).not.toBe("");
  });
});
