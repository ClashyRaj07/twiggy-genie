import { ORDER_STATUSES, type Order, type OrderList, type OrderStatus } from "@twiggy/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { orderEvents, orderItems, orders, restaurants, type User } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import { expectedDeliveryAt, reachedMilestones } from "./simulator.js";

type OrderRow = typeof orders.$inferSelect;
type ItemSnapshot = { dishId: string; name: string; unitPriceRupees: number; quantity: number };

const RECENT_ORDERS = 10;
// Cancelling closes when the kitchen starts preparing: 3 simulated minutes, 30 real seconds after placing.
const CANCELLABLE: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

export async function getOrder(db: Database, user: User, orderId: string): Promise<Order> {
  const order = await db.transaction(async (tx) => advance(tx, await lockOrder(tx, user, orderId)));
  return (await orderDetails(db, [order]))(order);
}

// The user's most recent orders, newest first: the basis for tracking and for "your usual".
export async function listOrders(db: Database, user: User): Promise<OrderList> {
  const recent = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(orders)
      .where(eq(orders.userId, user.id))
      .orderBy(desc(orders.placedAt))
      .limit(RECENT_ORDERS)
      .for("update");
    const advanced: OrderRow[] = [];
    for (const row of rows) advanced.push(await advance(tx, row));
    return advanced;
  });
  const describe = await orderDetails(db, recent);
  return { orders: recent.map(describe) };
}

export async function cancelOrder(db: Database, user: User, orderId: string): Promise<Order> {
  const order = await db.transaction(async (tx) => {
    const current = await advance(tx, await lockOrder(tx, user, orderId));
    // Cancelling twice changes nothing, so a retried request gets the same answer.
    if (current.status === "CANCELLED") return current;
    if (!CANCELLABLE.includes(current.status)) {
      throw new AppError(
        409,
        "order_not_cancellable",
        `The order is already ${current.status}. Orders can be cancelled only while PLACED or ACCEPTED.`,
      );
    }
    await tx.insert(orderEvents).values({ orderId: current.id, status: "CANCELLED", occurredAt: new Date() });
    await tx.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, current.id));
    return { ...current, status: "CANCELLED" as const };
  });
  return (await orderDetails(db, [order]))(order);
}

export function toOrderItem(item: ItemSnapshot) {
  return {
    dish_id: item.dishId,
    name: item.name,
    price: item.unitPriceRupees,
    quantity: item.quantity,
    line_total: item.unitPriceRupees * item.quantity,
  };
}

// Locking the row stops tracking and cancelling the same order from interleaving. Another user's order is not found.
async function lockOrder(tx: Database, user: User, orderId: string): Promise<OrderRow> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .for("update");
  if (!order) throw new AppError(404, "order_not_found", `No order with id ${orderId}.`);
  return order;
}

// Records every status the order has reached since it was last read. Cancelled and delivered orders never move again.
async function advance(tx: Database, order: OrderRow): Promise<OrderRow> {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return order;
  const reached = reachedMilestones(order, new Date());
  const latest = reached.at(-1);
  if (!latest || latest.status === order.status) return order;

  await tx
    .insert(orderEvents)
    .values(reached.map(({ status, at }) => ({ orderId: order.id, status, occurredAt: at })))
    .onConflictDoNothing();
  await tx.update(orders).set({ status: latest.status }).where(eq(orders.id, order.id));
  return { ...order, status: latest.status };
}

// Loads the items, timelines and restaurant names for a set of orders in three queries, then formats each order.
async function orderDetails(db: Database, rows: OrderRow[]): Promise<(order: OrderRow) => Order> {
  const orderIds = rows.map((row) => row.id);
  const [items, events, names] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)).orderBy(orderItems.dishId),
    db.select().from(orderEvents).where(inArray(orderEvents.orderId, orderIds)),
    db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(inArray(restaurants.id, [...new Set(rows.map((row) => row.restaurantId))])),
  ]);
  const restaurantNames = new Map(names.map((restaurant) => [restaurant.id, restaurant.name]));

  return (order) => ({
    id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: restaurantNames.get(order.restaurantId) ?? order.restaurantId },
    items: items.filter((item) => item.orderId === order.id).map(toOrderItem),
    total: order.totalRupees,
    eta_minutes: order.etaMinutes,
    delivery_address: order.addressLine,
    placed_at: order.placedAt.toISOString(),
    expected_delivery_at: order.status === "CANCELLED" ? null : expectedDeliveryAt(order).toISOString(),
    can_cancel: CANCELLABLE.includes(order.status),
    // Lifecycle order rather than clock order: each status happens once, and CANCELLED always comes last.
    timeline: events
      .filter((event) => event.orderId === order.id)
      .sort((a, b) => ORDER_STATUSES.indexOf(a.status) - ORDER_STATUSES.indexOf(b.status))
      .map((event) => ({ status: event.status, at: event.occurredAt.toISOString() })),
  });
}
