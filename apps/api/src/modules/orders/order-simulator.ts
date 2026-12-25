import type { OrderStatus } from "@twiggy/shared";

// One simulated minute passes every 10 real seconds, so a 30-minute delivery can be watched in 5 minutes.
export const SIMULATED_MINUTE_MS = 10_000;

type OrderTiming = { placedAt: Date; prepMinutes: number; etaMinutes: number };
type Milestone = { status: OrderStatus; at: Date };

const simulatedTime = (placedAt: Date, minutes: number) => new Date(placedAt.getTime() + minutes * SIMULATED_MINUTE_MS);

// When an order reaches each status: the kitchen accepts after 1 minute and starts cooking at 3, the food leaves once
// the slowest dish is ready, and it arrives at the ETA quoted in the preview.
export function deliverySchedule({ placedAt, prepMinutes, etaMinutes }: OrderTiming): Milestone[] {
  const offsets: [OrderStatus, number][] = [
    ["PLACED", 0], // at once
    ["ACCEPTED", 1], // 10 s after placing
    ["PREPARING", 3], // 30 s after placing; from here the order can no longer be cancelled
    ["OUT_FOR_DELIVERY", prepMinutes], // e.g. 15 minutes of prep is 2 min 30 s
    ["DELIVERED", etaMinutes], // e.g. a 27-minute ETA is 4 min 30 s
  ];
  return offsets.map(([status, minutes]) => ({ status, at: simulatedTime(placedAt, minutes) }));
}

export function expectedDeliveryAt({ placedAt, etaMinutes }: OrderTiming): Date {
  return simulatedTime(placedAt, etaMinutes);
}

// Every status the order has reached by `now`, in lifecycle order. Status is computed on read, not driven by a timer.
export function reachedMilestones(order: OrderTiming, now: Date): Milestone[] {
  return deliverySchedule(order).filter((milestone) => milestone.at <= now);
}

// Cancelling closes when the kitchen starts preparing: 3 simulated minutes, 30 real seconds after placing.
export function canCancel(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
