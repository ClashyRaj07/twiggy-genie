import type { Cart } from "@twiggy/shared";
import { and, count, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { cartItems, carts, dishes, restaurants, type User } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import { dishBlockReasons } from "../../guardrails/dietary-rules.js";
import { assertCanOrder } from "../../guardrails/order-eligibility.js";
import { reconfirmationReasons } from "../../guardrails/spending-limits.js";
import { distanceKm, travelMinutes } from "../catalog/delivery-eta.js";

type DishRow = typeof dishes.$inferSelect;
type RestaurantRow = typeof restaurants.$inferSelect;

type CartContents = {
  restaurant: RestaurantRow;
  lines: { dish: DishRow; quantity: number }[];
  totalRupees: number;
  prepMinutes: number;
  etaMinutes: number;
};

export async function getCart(db: Database, user: User): Promise<Cart> {
  const contents = await loadCart(db, user);
  const totalRupees = contents?.totalRupees ?? 0;
  const reasons = reconfirmationReasons(totalRupees, user.budgetRupees);
  return {
    restaurant: contents
      ? { id: contents.restaurant.id, name: contents.restaurant.name, is_open: contents.restaurant.isOpen }
      : null,
    items: (contents?.lines ?? []).map(({ dish, quantity }) => ({
      dish_id: dish.id,
      name: dish.name,
      veg_type: dish.vegType,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens,
      price: dish.priceRupees,
      quantity,
      line_total: dish.priceRupees * quantity,
      blocked_reasons: dishBlockReasons(user, dish),
    })),
    total: totalRupees,
    eta_minutes: contents?.etaMinutes ?? null,
    budget: user.budgetRupees,
    needs_reconfirmation: reasons.length > 0,
    reconfirmation_reasons: reasons,
  };
}

// The cart's dishes with its total and delivery estimate, or null when it is empty. A cart holds one restaurant.
export async function loadCart(db: Database, user: User): Promise<CartContents | null> {
  const rows = await db
    .select({ dish: dishes, restaurant: restaurants, quantity: cartItems.quantity })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id))
    .orderBy(dishes.id);
  const [first] = rows;
  if (!first) return null;

  // The slowest dish sets the kitchen time; travel is measured from the user's location.
  const prepMinutes = Math.max(...rows.map(({ dish }) => dish.prepMinutes));
  return {
    restaurant: first.restaurant,
    lines: rows.map(({ dish, quantity }) => ({ dish, quantity })),
    totalRupees: rows.reduce((sum, { dish, quantity }) => sum + dish.priceRupees * quantity, 0),
    prepMinutes,
    etaMinutes: prepMinutes + travelMinutes(distanceKm(user, first.restaurant)),
  };
}

export async function setCartItem(db: Database, user: User, dishId: string, quantity: number): Promise<Cart> {
  const [found] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId));
  if (!found) throw new AppError(404, "dish_not_found", `No dish with id ${dishId}.`);
  // Removing a dish is always allowed; adding one must pass every ordering rule.
  if (quantity > 0) assertCanOrder(user, found.restaurant, [found.dish]);

  await db.transaction(async (tx) => {
    await tx.insert(carts).values({ userId: user.id }).onConflictDoNothing();
    // Locking the cart row makes concurrent edits by the same user take turns.
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).for("update");
    const [current] = await tx
      .select({ quantity: cartItems.quantity })
      .from(cartItems)
      .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)));
    // Nothing changes, so earlier previews of this cart stay valid.
    if ((current?.quantity ?? 0) === quantity) return;

    if (quantity > 0 && cart?.restaurantId && cart.restaurantId !== found.restaurant.id) {
      const [other] = await tx
        .select({ name: restaurants.name })
        .from(restaurants)
        .where(eq(restaurants.id, cart.restaurantId));
      throw new AppError(
        409,
        "cart_has_other_restaurant",
        `The cart holds dishes from ${other?.name ?? cart.restaurantId}. A cart takes one restaurant at a time: ` +
          `set those dishes to quantity 0 before adding dishes from ${found.restaurant.name}.`,
      );
    }

    if (quantity === 0) {
      await tx.delete(cartItems).where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)));
    } else {
      await tx
        .insert(cartItems)
        .values({ userId: user.id, dishId, quantity })
        .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity } });
    }

    const [remaining] = await tx.select({ items: count() }).from(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(carts)
      .set({
        restaurantId: remaining?.items ? found.restaurant.id : null,
        // Every change bumps the version, which invalidates every earlier preview of this cart.
        version: sql`${carts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(carts.userId, user.id));
  });

  return getCart(db, user);
}
