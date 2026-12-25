import { randomBytes, randomUUID } from "node:crypto";
import type { Order, OrderPreview, PlaceOrderRequest } from "@twiggy/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { cartItems, carts, orderEvents, orderItems, orderPreviews, orders, type User } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import { assertCanOrder } from "../../guardrails/order-eligibility.js";
import { reconfirmationReasons } from "../../guardrails/spending-limits.js";
import { loadCart } from "../cart/cart.service.js";
import { toOrderItem } from "./orders.mapper.js";
import { getOrder } from "./orders.service.js";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

// Records exactly what the user is about to approve and returns the confirmation id that placing the order requires.
export async function previewOrder(db: Database, user: User): Promise<OrderPreview> {
  return db.transaction(async (tx) => {
    // Locked, so the version recorded here belongs to the dishes read here.
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update");
    const contents = await loadCart(tx, user);
    if (!cart || !contents) {
      throw new AppError(409, "cart_empty", "The cart is empty. Add dishes before previewing the order.");
    }
    assertCanOrder(
      user,
      contents.restaurant,
      contents.lines.map(({ dish }) => dish),
    );

    const reasons = reconfirmationReasons(contents.totalRupees, user.budgetRupees);
    const preview = {
      // 128 random bits: a confirmation id cannot be guessed, only obtained from a preview.
      id: `cnf_${randomBytes(16).toString("base64url")}`,
      userId: user.id,
      restaurantId: contents.restaurant.id,
      cartVersion: cart.version,
      items: contents.lines.map(({ dish, quantity }) => ({
        dishId: dish.id,
        name: dish.name,
        unitPriceRupees: dish.priceRupees,
        quantity,
      })),
      totalRupees: contents.totalRupees,
      etaMinutes: contents.etaMinutes,
      needsReconfirmation: reasons.length > 0,
      reasons,
      expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS),
    };
    await tx.insert(orderPreviews).values(preview);

    return {
      confirmation_id: preview.id,
      expires_at: preview.expiresAt.toISOString(),
      restaurant: { id: contents.restaurant.id, name: contents.restaurant.name },
      items: preview.items.map(toOrderItem),
      total: preview.totalRupees,
      eta_minutes: preview.etaMinutes,
      delivery_address: user.addressLine,
      needs_reconfirmation: preview.needsReconfirmation,
      reconfirmation_reasons: reasons,
    };
  });
}

// Turns a previewed cart into an order in one transaction, so a confirmation id can create at most one order.
export async function placeOrder(
  db: Database,
  user: User,
  request: PlaceOrderRequest,
): Promise<{ order: Order; created: boolean }> {
  const placed = await db.transaction(async (tx) => {
    const [preview] = await tx
      .select()
      .from(orderPreviews)
      .where(and(eq(orderPreviews.id, request.confirmation_id), eq(orderPreviews.userId, user.id)))
      .for("update");
    // Another user's id gets the same answer as a made-up one.
    if (!preview) {
      throw new AppError(
        404,
        "confirmation_not_found",
        "No order preview has this confirmation id. Preview the order to get one.",
      );
    }

    // A retry with an id that was already used returns the order it created instead of ordering again.
    const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.previewId, preview.id));
    if (existing) return { orderId: existing.id, created: false };

    if (preview.expiresAt <= new Date()) {
      throw new AppError(
        409,
        "confirmation_expired",
        "This confirmation id has expired. Preview the order again and show the user the new summary.",
      );
    }

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update");
    const contents = await loadCart(tx, user);
    if (!contents || cart?.version !== preview.cartVersion) {
      throw new AppError(
        409,
        "cart_changed",
        "The cart changed after this preview. Preview the order again and show the user the new summary.",
      );
    }

    if (preview.needsReconfirmation && !request.reconfirmed) {
      throw new AppError(
        409,
        "reconfirmation_required",
        `${preview.reasons.join("; ")}. Ask the user to confirm this total again, ` +
          "then place the order with reconfirmed set to true.",
      );
    }

    // The profile or the restaurant may have changed since the preview.
    assertCanOrder(
      user,
      contents.restaurant,
      contents.lines.map(({ dish }) => dish),
    );

    const now = new Date();
    const orderId = randomUUID();
    await tx.insert(orders).values({
      id: orderId,
      userId: user.id,
      restaurantId: preview.restaurantId,
      previewId: preview.id,
      totalRupees: preview.totalRupees,
      prepMinutes: contents.prepMinutes,
      etaMinutes: preview.etaMinutes,
      // The address always comes from the profile: nothing in the request can change where the food goes.
      addressLine: user.addressLine,
      lat: user.lat,
      lng: user.lng,
      placedAt: now,
    });
    await tx.insert(orderItems).values(preview.items.map((item) => ({ orderId, ...item })));
    await tx.insert(orderEvents).values({ orderId, status: "PLACED", occurredAt: now });
    await tx.update(orderPreviews).set({ usedAt: now }).where(eq(orderPreviews.id, preview.id));
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, version: sql`${carts.version} + 1`, updatedAt: now })
      .where(eq(carts.userId, user.id));
    return { orderId, created: true };
  });

  return { order: await getOrder(db, user, placed.orderId), created: placed.created };
}
