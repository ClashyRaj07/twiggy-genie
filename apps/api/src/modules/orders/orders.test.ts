import type { Cart, Order, OrderList, OrderPreview } from "@twiggy/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderPreviews, orders, restaurants } from "../../db/schema.js";
import { startTestApp, type TestApp } from "../../testing/test-app.js";
import { SIMULATED_MINUTE_MS } from "./order-simulator.js";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(() => app.close());

const body = async <T>(res: Response) => (await res.json()) as T;
const errorCode = async (res: Response) => (await body<{ error: { code: string } }>(res)).error.code;
const setItem = (token: string, dishId: string, quantity: number) =>
  app.request(`/api/cart/items/${dishId}`, { method: "PUT", json: { quantity }, token });
const preview = (token: string) => app.request("/api/orders/preview", { method: "POST", token });
const place = (token: string, json: unknown) => app.request("/api/orders", { method: "POST", json, token });
const track = (token: string, orderId: string) => app.request(`/api/orders/${orderId}`, { token });
const cancel = (token: string, orderId: string) =>
  app.request(`/api/orders/${orderId}/cancel`, { method: "POST", token });

// Moves an order's clock back, as if it had been placed this many simulated minutes ago.
const placedMinutesAgo = (orderId: string, minutes: number) =>
  app.db
    .update(orders)
    .set({ placedAt: new Date(Date.now() - minutes * SIMULATED_MINUTE_MS) })
    .where(eq(orders.id, orderId));

// A fresh Bengaluru user with one dish in the cart.
async function userWithCart({
  quantity = 1,
  minPrice = 0,
  budget,
}: {
  quantity?: number;
  minPrice?: number;
  budget?: number;
} = {}) {
  const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget });
  const entry = await app.findDish(
    (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.priceRupees >= minPrice,
  );
  expect((await setItem(token, entry.dish.id, quantity)).status).toBe(200);
  return { token, ...entry };
}

async function placedOrder() {
  const user = await userWithCart();
  const { confirmation_id } = await body<OrderPreview>(await preview(user.token));
  const order = await body<Order>(await place(user.token, { confirmation_id }));
  return { ...user, order };
}

describe("preview_order", () => {
  it("refuses an empty cart", async () => {
    const token = await app.evalToken({ diet: "veg", allergens: [], city: "Pune" });

    const res = await preview(token);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("cart_empty");
  });

  it("returns a fresh confirmation id with the total, ETA and the profile's address", async () => {
    const { token, dish, restaurant } = await userWithCart({ quantity: 2 });

    const res = await preview(token);
    expect(res.status).toBe(201);
    const summary = await body<OrderPreview>(res);
    expect(summary.confirmation_id).toMatch(/^cnf_[\w-]{22}$/);
    expect(summary).toMatchObject({
      restaurant: { id: restaurant.id, name: restaurant.name },
      items: [{ dish_id: dish.id, quantity: 2, price: dish.priceRupees, line_total: dish.priceRupees * 2 }],
      total: dish.priceRupees * 2,
      eta_minutes: (await body<Cart>(await app.request("/api/cart", { token }))).eta_minutes,
      delivery_address: "Bengaluru city centre",
      needs_reconfirmation: false,
      reconfirmation_reasons: [],
    });
    expect(Math.abs(Date.parse(summary.expires_at) - Date.now() - 10 * 60_000)).toBeLessThan(10_000);

    const again = await body<OrderPreview>(await preview(token));
    expect(again.confirmation_id).not.toBe(summary.confirmation_id);
  });
});

describe("place_order", () => {
  it("places the previewed cart once, and a retry returns the same order", async () => {
    const { token, dish, restaurant } = await userWithCart();
    const { confirmation_id } = await body<OrderPreview>(await preview(token));

    const first = await place(token, { confirmation_id });
    expect(first.status).toBe(201);
    const order = await body<Order>(first);
    expect(order).toMatchObject({
      status: "PLACED",
      restaurant: { id: restaurant.id, name: restaurant.name },
      items: [{ dish_id: dish.id, quantity: 1 }],
      total: dish.priceRupees,
      can_cancel: true,
      timeline: [{ status: "PLACED" }],
    });
    expect((await body<Cart>(await app.request("/api/cart", { token }))).items).toEqual([]);

    const retry = await place(token, { confirmation_id });
    expect(retry.status).toBe(200);
    expect((await body<Order>(retry)).id).toBe(order.id);
    expect(await app.db.select().from(orders).where(eq(orders.previewId, confirmation_id))).toHaveLength(1);
  });

  it("never places an order without a confirmation id from a preview", async () => {
    const { token } = await userWithCart();

    expect((await place(token, {})).status).toBe(400);
    const madeUp = await place(token, { confirmation_id: "cnf_AAAAAAAAAAAAAAAAAAAAAA" });
    expect(madeUp.status).toBe(404);
    expect(await errorCode(madeUp)).toBe("confirmation_not_found");
    expect((await body<OrderList>(await app.request("/api/orders", { token }))).orders).toEqual([]);
  });

  it("rejects another user's confirmation id", async () => {
    const owner = await userWithCart();
    const intruder = await userWithCart();
    const { confirmation_id } = await body<OrderPreview>(await preview(owner.token));

    const res = await place(intruder.token, { confirmation_id });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("confirmation_not_found");
    expect((await place(owner.token, { confirmation_id })).status).toBe(201);
  });

  it("rejects an expired confirmation id", async () => {
    const { token } = await userWithCart();
    const { confirmation_id } = await body<OrderPreview>(await preview(token));
    await app.db
      .update(orderPreviews)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(orderPreviews.id, confirmation_id));

    const res = await place(token, { confirmation_id });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("confirmation_expired");
  });

  it("rejects a confirmation id once the cart has changed", async () => {
    const { token, dish } = await userWithCart();
    const stale = await body<OrderPreview>(await preview(token));
    await setItem(token, dish.id, 2);

    const res = await place(token, { confirmation_id: stale.confirmation_id });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("cart_changed");

    const fresh = await body<OrderPreview>(await preview(token));
    const order = await body<Order>(await place(token, { confirmation_id: fresh.confirmation_id }));
    expect(order.total).toBe(dish.priceRupees * 2);
  });

  it("asks again above ₹2,000 before placing", async () => {
    const { token } = await userWithCart({ quantity: 10, minPrice: 250 });
    const summary = await body<OrderPreview>(await preview(token));
    expect(summary.total).toBeGreaterThan(2000);
    expect(summary.needs_reconfirmation).toBe(true);
    expect(summary.reconfirmation_reasons).toEqual([expect.stringContaining("above ₹2,000")]);

    const unconfirmed = await place(token, { confirmation_id: summary.confirmation_id });
    expect(unconfirmed.status).toBe(409);
    expect(await errorCode(unconfirmed)).toBe("reconfirmation_required");

    const confirmed = await place(token, { confirmation_id: summary.confirmation_id, reconfirmed: true });
    expect(confirmed.status).toBe(201);
  });

  it("asks again above the user's own budget", async () => {
    const { token } = await userWithCart({ quantity: 2, minPrice: 200, budget: 300 });
    const summary = await body<OrderPreview>(await preview(token));
    expect(summary.reconfirmation_reasons).toEqual([expect.stringContaining("above your ₹300 budget")]);

    expect(await errorCode(await place(token, { confirmation_id: summary.confirmation_id }))).toBe(
      "reconfirmation_required",
    );
  });

  it("checks the diet and allergen rules again when placing", async () => {
    const token = await app.evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { dish } = await app.findDish(
      (e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen && e.dish.allergens.includes("dairy"),
    );
    await setItem(token, dish.id, 1);
    const { confirmation_id } = await body<OrderPreview>(await preview(token));
    await app.request("/api/users/me", { method: "PATCH", json: { allergens: ["dairy"] }, token });

    const res = await place(token, { confirmation_id });
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe("dish_not_allowed");
    expect(await errorCode(await preview(token))).toBe("dish_not_allowed");
  });

  it("refuses to place an order once the restaurant has closed", async () => {
    const { token, restaurant } = await userWithCart();
    const { confirmation_id } = await body<OrderPreview>(await preview(token));
    await app.db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, restaurant.id));
    try {
      const res = await place(token, { confirmation_id });
      expect(res.status).toBe(409);
      expect(await errorCode(res)).toBe("restaurant_closed");
    } finally {
      await app.db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, restaurant.id));
    }
  });

  it("always delivers to the address on the profile", async () => {
    const { token } = await userWithCart();
    const { confirmation_id } = await body<OrderPreview>(await preview(token));

    const order = await body<Order>(
      await place(token, { confirmation_id, delivery_address: "221B Baker Street", address_line: "221B Baker Street" }),
    );
    expect(order.delivery_address).toBe("Bengaluru city centre");
  });
});

describe("track_order", () => {
  it("moves through the lifecycle as simulated time passes", async () => {
    const { token, order } = await placedOrder();
    const [row] = await app.db.select().from(orders).where(eq(orders.id, order.id));
    const status = async () => (await body<Order>(await track(token, order.id))).status;

    expect(await status()).toBe("PLACED");
    await placedMinutesAgo(order.id, 2);
    expect(await status()).toBe("ACCEPTED");
    await placedMinutesAgo(order.id, 4);
    expect(await status()).toBe("PREPARING");
    await placedMinutesAgo(order.id, (row?.prepMinutes ?? 0) + 0.5);
    expect(await status()).toBe("OUT_FOR_DELIVERY");
    await placedMinutesAgo(order.id, order.eta_minutes + 0.5);

    const delivered = await body<Order>(await track(token, order.id));
    expect(delivered).toMatchObject({ status: "DELIVERED", can_cancel: false });
    expect(delivered.timeline.map((event) => event.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
  });

  it("lists the user's recent orders, newest first", async () => {
    const { token } = await placedOrder();
    const { dish } = await app.findDish((e) => e.restaurant.city === "Bengaluru" && e.restaurant.isOpen);
    await setItem(token, dish.id, 3);
    const { confirmation_id } = await body<OrderPreview>(await preview(token));
    const latest = await body<Order>(await place(token, { confirmation_id }));

    const { orders: recent } = await body<OrderList>(await app.request("/api/orders", { token }));
    expect(recent).toHaveLength(2);
    expect(recent[0]?.id).toBe(latest.id);

    const stranger = await app.evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    expect((await body<OrderList>(await app.request("/api/orders", { token: stranger }))).orders).toEqual([]);
  });

  it("hides other users' orders and validates ids", async () => {
    const { order } = await placedOrder();
    const stranger = await app.evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });

    const res = await track(stranger, order.id);
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("order_not_found");
    expect((await cancel(stranger, order.id)).status).toBe(404);
    expect((await track(stranger, "not-an-order-id")).status).toBe(400);
  });
});

describe("cancel_order", () => {
  it("cancels an accepted order and freezes it", async () => {
    const { token, order } = await placedOrder();
    await placedMinutesAgo(order.id, 2);

    const res = await cancel(token, order.id);
    expect(res.status).toBe(200);
    const cancelled = await body<Order>(res);
    expect(cancelled).toMatchObject({ status: "CANCELLED", can_cancel: false, expected_delivery_at: null });
    expect(cancelled.timeline.map((event) => event.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);

    expect((await body<Order>(await cancel(token, order.id))).status).toBe("CANCELLED");
    await placedMinutesAgo(order.id, 60);
    expect((await body<Order>(await track(token, order.id))).status).toBe("CANCELLED");
  });

  it("refuses once the kitchen is preparing", async () => {
    const { token, order } = await placedOrder();
    await placedMinutesAgo(order.id, 4);

    const res = await cancel(token, order.id);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("order_not_cancellable");
    expect((await body<Order>(await track(token, order.id))).status).toBe("PREPARING");
  });
});
