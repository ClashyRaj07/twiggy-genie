import { ORDER_STATUSES, type Order } from "@twiggy/shared";
import type { orderEvents, orders } from "../../db/schema.js";
import { canCancel, expectedDeliveryAt } from "./order-simulator.js";

type OrderRow = typeof orders.$inferSelect;
type EventRow = typeof orderEvents.$inferSelect;
// An item as both a preview snapshot and an order_items row describe it.
type ItemSnapshot = { dishId: string; name: string; unitPriceRupees: number; quantity: number };

export function toOrderItem(item: ItemSnapshot) {
  return {
    dish_id: item.dishId,
    name: item.name,
    price: item.unitPriceRupees,
    quantity: item.quantity,
    line_total: item.unitPriceRupees * item.quantity,
  };
}

export function toOrder(
  order: OrderRow,
  details: { restaurantName: string; items: ItemSnapshot[]; events: EventRow[] },
): Order {
  return {
    id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: details.restaurantName },
    items: details.items.map(toOrderItem),
    total: order.totalRupees,
    eta_minutes: order.etaMinutes,
    delivery_address: order.addressLine,
    placed_at: order.placedAt.toISOString(),
    expected_delivery_at: order.status === "CANCELLED" ? null : expectedDeliveryAt(order).toISOString(),
    can_cancel: canCancel(order.status),
    // Lifecycle order rather than clock order: each status happens once, and CANCELLED always comes last.
    timeline: details.events
      .toSorted((a, b) => ORDER_STATUSES.indexOf(a.status) - ORDER_STATUSES.indexOf(b.status))
      .map((event) => ({ status: event.status, at: event.occurredAt.toISOString() })),
  };
}
